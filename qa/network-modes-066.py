"""Synthetic 0.6.6 independent access mode regression; no LAN activity."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path('app').resolve()))
import access


def settings(mode='mdns', **overrides):
    modes = {
        'ip': {'enabled': True},
        'mdns': {'enabled': True, 'label': 'pulse-lab'},
        'dns': {'enabled': True, 'domains': ['pulse.example.org', 'backup.example.org']},
        'router': {'enabled': True, 'domain': 'pulse.home.arpa'},
    }
    modes.update(overrides)
    return access.network({'mode': mode, 'accessModes': modes})


class NetworkModes066(unittest.TestCase):
    def test_legacy_patch_after_migration(self):
        before = access.network(dict(mode='ip', mdns=False))
        after = access.merge_network(before, dict(mode='ip', mdns=True))
        self.assertTrue(after['accessModes']['mdns']['enabled'])
        self.assertFalse(before['accessModes']['mdns']['enabled'])
        updated = access.merge_network(settings(), dict(label='new-label', mdns=True))
        self.assertEqual(updated['accessModes']['router'], settings()['accessModes']['router'])
        self.assertEqual(updated['label'], 'new-label')
        with self.assertRaises(ValueError):
            access.merge_network(updated, dict(mode='mdns', mdns=False))

    def test_all_four_combined_and_certificate_names(self):
        cfg = settings()
        self.assertEqual(cfg['domains'], ['pulse.example.org', 'backup.example.org', 'pulse.home.arpa'])
        self.assertTrue({'pulse-lab.local', 'pulse.example.org', 'pulse.home.arpa'} <= set(access.san(cfg)))
        pub = access.Publication(dict(cfg, bind='0.0.0.0', port=39443), ['192.0.2.8'])
        with patch.object(access.threading, 'Thread') as worker:
            pub.start(39443)
            worker.assert_called_once()
        rows = pub.describe()['entries']
        self.assertEqual([row['kind'] for row in rows], ['ip', 'host', 'mdns', 'dns', 'dns', 'router'])

    def test_disabled_names_not_advertised_or_certified(self):
        cfg = settings(mode='router', mdns={'enabled': False, 'label': 'pulse-lab'},
                       dns={'enabled': False, 'domains': ['pulse.example.org']})
        pub = access.Publication(dict(cfg, bind='0.0.0.0', port=39443), ['192.0.2.8'])
        with patch.object(access.threading, 'Thread') as worker:
            pub.start(39443)
            worker.assert_not_called()
        self.assertEqual([row['kind'] for row in pub.describe()['entries']], ['ip', 'host', 'router'])
        self.assertNotIn('pulse-lab.local', access.san(cfg))
        self.assertNotIn('pulse.example.org', access.san(cfg))

    def test_preferred_switch_is_not_network_exposure(self):
        cfg = dict(settings(), bind='0.0.0.0', port=39443)
        changed = dict(cfg, mode='dns')
        self.assertEqual(access.exposure(cfg), access.exposure(changed))
        self.assertEqual(access.name(changed), 'pulse.example.org')
        disabled = dict(cfg, accessModes={**cfg['accessModes'], 'router': {'enabled': False, 'domain': 'pulse.home.arpa'}})
        self.assertNotEqual(access.exposure(cfg), access.exposure(disabled))

    def test_migration_keeps_legacy_aliases(self):
        cfg = access.network({'mode': 'router', 'mdns': True, 'label': 'pulse-old',
                              'domain': 'pulse.home.arpa', 'domains': ['pulse.example.org']})
        self.assertEqual(cfg['accessModes']['router'], {'enabled': True, 'domain': 'pulse.home.arpa'})
        self.assertEqual(cfg['accessModes']['dns'], {'enabled': True, 'domains': ['pulse.example.org']})
        self.assertTrue(cfg['accessModes']['ip']['enabled'])
        self.assertTrue(cfg['accessModes']['mdns']['enabled'])

    def test_validation_and_loopback_staging(self):
        base = settings()['accessModes']
        for bad in (
            {'mode': 'router', 'accessModes': {**base, 'router': {'enabled': False, 'domain': 'pulse.home.arpa'}}},
            {'mode': 'host', 'accessModes': {key: {**value, 'enabled': False} for key, value in base.items()}},
            {'mode': 'dns', 'accessModes': {**base, 'dns': {'enabled': True, 'domains': []}}},
            {'mode': 'dns', 'accessModes': {**base, 'router': {'enabled': True, 'domain': 'pulse.example.org'}}},
            {'mode': 'dns', 'accessModes': {**base, 'dns': {'enabled': True, 'domains': ['bad.local']}}},
        ):
            with self.subTest(bad=bad['mode'], modes=bad['accessModes']):
                with self.assertRaises(ValueError):
                    access.network(bad)
        cfg = settings()
        pub = access.Publication(dict(cfg, bind='127.0.0.1', port=39443), ['127.0.0.1'])
        with patch.object(access.threading, 'Thread') as worker:
            pub.start(39443)
            worker.assert_not_called()
        self.assertEqual([row['kind'] for row in pub.describe()['entries']], ['ip'])


if __name__ == '__main__':
    unittest.main()
