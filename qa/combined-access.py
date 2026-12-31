"""Synthetic 0.6.6 address combinations and safe settings changes."""
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
import sys

sys.path.insert(0, str(Path('app').resolve()))
import access
import center


class CombinedAccess(unittest.TestCase):
    def test_hidden_dns_does_not_override_visible_list(self):
        old = dict(mode='ip', domain='old.example.org')
        self.assertEqual(access.network(old)['domains'], ['old.example.org'])
        cleared = access.network(dict(old, domains=[]))
        self.assertEqual(cleared['domains'], [])
        self.assertNotIn(old['domain'], access.san(cleared))
        self.assertEqual(access.network(dict(old, mode='dns', domains=[]))['domains'], [old['domain']])

    def test_legacy_and_combination(self):
        self.assertTrue(access.network({'mode': 'mdns'})['mdns'])
        self.assertFalse(access.network({'mode': 'ip'})['mdns'])
        config = access.network(dict(mode='ip', mdns=True, label='pulse-qa',
                                     domain='', domains=['pulse.example.org', 'desk.example.org']))
        self.assertEqual(config['domains'], ['pulse.example.org', 'desk.example.org'])
        self.assertIn('pulse.example.org', access.san(config))
        pub = access.Publication(dict(config, bind='0.0.0.0', port=39443), ['192.0.2.8'])
        with patch.object(access.threading, 'Thread') as thread:
            pub.start(39443)
            self.assertTrue(thread.called)
        rows = pub.describe()['entries']
        self.assertEqual([row['kind'] for row in rows], ['ip', 'host', 'mdns', 'dns', 'dns'])
        self.assertIn('https://pulse-qa.local:39443', [row['url'] for row in rows])
        self.assertEqual(pub.describe()['url'], 'https://192.0.2.8:39443')
        host = access.Publication(dict(config, mode='host', bind='0.0.0.0', port=39443),
                                  ['192.0.2.8'])
        with patch.object(access.threading, 'Thread'):
            host.start(39443)
        self.assertEqual(host.describe()['url'], 'https://' + access.socket.gethostname() + ':39443')
        pub.cfg['mdns'] = False
        another = access.Publication(pub.cfg, ['192.0.2.8'])
        with patch.object(access.threading, 'Thread') as thread:
            another.start(39443)
            self.assertFalse(thread.called)
        local = access.Publication(dict(config, bind='127.0.0.1'), ['127.0.0.1'])
        with patch.object(access.threading, 'Thread') as thread:
            local.start(39443)
            self.assertFalse(thread.called)
        self.assertEqual(len(local.describe()['entries']), 1)

    def test_unchanged_network_surface(self):
        cfg = dict(bind='127.0.0.1', port=8443, mdns=False, label='first',
                   domains=['one.example.org', 'two.example.org'])
        new = dict(cfg, label='second', domains=list(reversed(cfg['domains'])))
        self.assertEqual(access.exposure(cfg), access.exposure(new))
        self.assertNotEqual(access.exposure(cfg), access.exposure(dict(new, mdns=True)))

    def test_validation(self):
        with self.assertRaises(ValueError):
            access.network(dict(mode='ip', mdns='yes'))
        with self.assertRaises(ValueError):
            access.network(dict(mode='ip', domains=['invalid']))
        with self.assertRaises(ValueError):
            access.network(dict(mode='dns', domain=''))
        self.assertEqual(access.network(dict(mode='ip', domain='invalid'))['domain'], '')
        self.assertEqual(access.network(dict(mode='dns', domain='x.example.org',
                                             domains=['x.example.org', 'x.example.org']))['domains'],
                         ['x.example.org'])

    def test_noop_and_backup_preserve_hall(self):
        with tempfile.TemporaryDirectory() as tmp:
            c = center.Center.__new__(center.Center)
            c.lock = threading.Condition()
            c.mutations = threading.RLock()
            c._addresses = ('127.0.0.1',)
            c._address_due = float('inf')
            c._refreshing = False
            c.cfg = dict(port=39443, bind='127.0.0.1', interval=60, retention=48,
                         **access.network(dict(mode='mdns')))
            c.config = Path(tmp) / 'service.json'
            c.publication = access.Publication(c.cfg, ['127.0.0.1'])
            c.publication.start(39443)
            c.certNames = {'127.0.0.1'}
            c.db = MagicMock()
            c.db.execute.return_value = []
            c.accounts = MagicMock()
            c.accounts.execute.return_value = MagicMock()
            c.accounts.execute.return_value.__iter__.return_value = iter([])
            c.accounts.execute.return_value.fetchall.return_value = []
            c.plans = MagicMock()
            c.plans.live = {'plan': {'title': 'synthetic', 'tasks': []}, 'rev': 0}
            c.plans.index.return_value = []
            c.boot = 'synthetic'
            c.pin = 'synthetic'
            c.port = 39443
            c.bind = '127.0.0.1'
            c.lastError = ''
            c.dest = Path(tmp)
            c.generation = 0
            c.hall = True
            c.alias = True
            c.audit = lambda _: None
            same = c.manage(dict(op='configure', **c.cfg))
            self.assertTrue(same['hall'])
            self.assertFalse(same['changed'])
            self.assertFalse(same['pending'])
            backup = c.manage(dict(op='configure', **dict(c.cfg, interval=40)))
            self.assertTrue(backup['hall'])
            self.assertTrue(backup['changed'])
            self.assertFalse(backup['pending'])
            switched = c.manage(dict(op='configure', **dict(c.cfg, mode='ip')))
            self.assertTrue(switched['hall'])
            self.assertFalse(switched['pending'])
            self.assertEqual(switched['endpoint']['mode'],'ip')
            changed=c.manage(dict(op='configure', **dict(c.cfg, port=39444)))
            self.assertFalse(changed['hall'])
            self.assertTrue(changed['pending'])
            self.assertTrue(switched['config']['mdns'])


if __name__ == '__main__':
    unittest.main()
