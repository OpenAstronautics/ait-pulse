"""Address selection, mDNS publication and the anonymous, allowlisted hall feed."""
import ipaddress
import os
import re
import socket
import sys
import threading
import time
from pathlib import Path

MODES = ('host', 'mdns', 'dns', 'router', 'ip')
ACCESS_MODES = ('ip', 'mdns', 'dns', 'router')
DEFAULTS = dict(mode='mdns', label='pulse-01', domain='')
LABEL = r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'


def valid_domain(value):
    return (len(value) <= 253 and '.' in value and
            all(re.fullmatch(LABEL, part) for part in value.split('.')) and
            not value.split('.')[-1].isdigit())


def _domains(raw):
    if isinstance(raw, str):
        raw = re.split(r'[\s,;]+', raw.strip()) if raw.strip() else []
    if not isinstance(raw, list) or len(raw) > 16 or any(not isinstance(v, str) for v in raw):
        raise ValueError('请检查 DNS 地址列表')
    values = [v.strip().lower() for v in raw if v.strip()]
    if len(values) > 16 or any(not valid_domain(v) for v in values):
        raise ValueError('请填写完整的 DNS 名称')
    return list(dict.fromkeys(values))


def network(data):
    """Normalize legacy settings and four independent advertised access modes."""
    result = {k: str(data.get(k, default)).strip().lower() for k, default in DEFAULTS.items()}
    if result['mode'] not in MODES:
        raise ValueError('请检查访问模式')
    source = data.get('accessModes')
    if source is None:
        mdns = data.get('mdns', result['mode'] == 'mdns')
        if type(mdns) is not bool:
            raise ValueError('请检查 mDNS 发布设置')
        label = result['label']
        if not re.fullmatch(LABEL, label):
            if mdns or result['mode'] == 'mdns':
                raise ValueError('请检查 mDNS 主机名')
            label = DEFAULTS['label']
        raw = _domains(data.get('domains', []))
        preferred = result['domain']
        if result['mode'] in ('dns', 'router'):
            if not valid_domain(preferred):
                raise ValueError('请填写首选的完整 DNS 名称')
        elif 'domains' not in data and valid_domain(preferred):
            raw.append(preferred)
        if result['mode'] == 'dns':
            raw = list(dict.fromkeys([preferred, *raw]))
        if result['mode'] == 'router':
            raw = [v for v in raw if v != preferred]
        dns_names = list(dict.fromkeys(raw))
        if len(dns_names) > 16:
            raise ValueError('DNS 地址不能超过 16 个')
        router_name = preferred if result['mode'] == 'router' else ''
        modes = {
            'ip': dict(enabled=True),
            'mdns': dict(enabled=mdns, label=label),
            'dns': dict(enabled=bool(dns_names), domains=dns_names),
            'router': dict(enabled=bool(router_name), domain=router_name),
        }
    else:
        if not isinstance(source, dict) or any(k not in ACCESS_MODES for k in source):
            raise ValueError('请检查接入方式配置')
        modes = {}
        for key in ACCESS_MODES:
            entry = source.get(key, {})
            if not isinstance(entry, dict) or type(entry.get('enabled', False)) is not bool:
                raise ValueError('请检查接入方式开关')
            modes[key] = dict(enabled=entry.get('enabled', False))
        modes['mdns']['label'] = str(source.get('mdns', {}).get('label', DEFAULTS['label'])).strip().lower()
        modes['dns']['domains'] = _domains(source.get('dns', {}).get('domains', []))
        modes['router']['domain'] = str(source.get('router', {}).get('domain', '')).strip().lower()
        dns_names = modes['dns']['domains']
        router_name = modes['router']['domain']
        if modes['router']['enabled'] and not valid_domain(router_name):
            raise ValueError('请填写路由器 DNS 完整名称')
        if modes['dns']['enabled'] and not dns_names:
            raise ValueError('请填写企业 DNS 完整名称')
        if result['mode'] in ACCESS_MODES and not modes[result['mode']]['enabled']:
            raise ValueError('首选地址必须使用已开启的接入方式')
        if not any(entry['enabled'] for entry in modes.values()):
            raise ValueError('请至少开启一种接入方式')
        active = (dns_names if modes['dns']['enabled'] else []) + ([router_name] if modes['router']['enabled'] else [])
        if len(set(active)) != len(active):
            raise ValueError('企业 DNS 与路由器 DNS 名称不能重复')
        if any(v.endswith('.local') for v in active):
            raise ValueError('DNS 名称不能使用 mDNS 保留的 .local 域')
    if not re.fullmatch(LABEL, modes['mdns']['label']):
        if modes['mdns']['enabled']:
            raise ValueError('请检查 mDNS 主机名')
        modes['mdns']['label'] = DEFAULTS['label']
    if modes['router']['domain'] and not valid_domain(modes['router']['domain']):
        raise ValueError('请填写路由器 DNS 完整名称')
    active_names = (modes['dns']['domains'] if modes['dns']['enabled'] else []) + (
        [modes['router']['domain']] if modes['router']['enabled'] else [])
    preferred = ''
    if result['mode'] == 'dns':
        preferred = modes['dns']['domains'][0] if modes['dns']['domains'] else ''
    elif result['mode'] == 'router':
        preferred = modes['router']['domain']
    result.update(label=modes['mdns']['label'], domain=preferred,
                  domains=list(dict.fromkeys(active_names)), mdns=modes['mdns']['enabled'],
                  accessModes=modes)
    return result


def merge_network(current, incoming):
    """Honor 0.6.2–0.6.5 flat updates even after migration to accessModes."""
    if 'accessModes' in incoming:
        if not isinstance(incoming['accessModes'], dict):
            raise ValueError('请检查接入方式配置')
        return network({**current, **incoming})
    base = network(current)
    preferred = incoming.get('mode', base['mode'])
    modes = base['accessModes']
    if 'mdns' in incoming:
        modes['mdns']['enabled'] = incoming['mdns']
    if 'label' in incoming:
        modes['mdns']['label'] = incoming['label']
    if 'domains' in incoming:
        names = _domains(incoming['domains'])
        router = incoming.get('domain') if preferred == 'router' else modes['router']['domain']
        names = [v for v in names if v != router]
        modes['dns'].update(enabled=bool(names), domains=names)
    if preferred == 'router' and 'domain' in incoming:
        modes['router'].update(enabled=True, domain=incoming['domain'])
    if preferred == 'dns' and incoming.get('domain'):
        first = str(incoming['domain']).strip().lower()
        if not valid_domain(first):
            raise ValueError('请填写企业 DNS 完整名称')
        names = [first, *[v for v in modes['dns']['domains'] if v != first]]
        modes['dns'].update(enabled=True, domains=names)
    if preferred == 'ip':
        modes['ip']['enabled'] = True
    if preferred == 'mdns' and 'mdns' not in incoming:
        modes['mdns']['enabled'] = True
    return network(dict(mode=preferred, accessModes=modes))


def exposure(config):
    modes = config.get('accessModes') or network(config)['accessModes']
    return (config['bind'], config['port'], modes['ip']['enabled'],
            modes['mdns']['enabled'], modes['mdns']['label'] if modes['mdns']['enabled'] else None,
            frozenset(modes['dns']['domains']) if modes['dns']['enabled'] else frozenset(),
            modes['router']['domain'] if modes['router']['enabled'] else None)


def name(config):
    modes = config.get('accessModes') or network(config)['accessModes']
    return {'host': socket.gethostname(),
            'mdns': modes['mdns']['label'] + '.local' if modes['mdns']['enabled'] else '',
            'dns': modes['dns']['domains'][0] if modes['dns']['enabled'] and modes['dns']['domains'] else '',
            'router': modes['router']['domain'] if modes['router']['enabled'] else '',
            'ip': ''}[config['mode']]


def san(config):
    modes = config.get('accessModes') or network(config)['accessModes']
    names = ['localhost', socket.gethostname()]
    if modes['mdns']['enabled']:
        names.append(modes['mdns']['label'] + '.local')
    if modes['dns']['enabled']:
        names.extend(modes['dns']['domains'])
    if modes['router']['enabled']:
        names.append(modes['router']['domain'])
    return sorted(set(filter(None, names)))


class Publication:
    def __init__(self, cfg, addresses):
        self.cfg = dict(cfg)
        self.host = name(cfg)
        self.ips = addresses if cfg['bind'] == '0.0.0.0' else [cfg['bind']]
        self.state = 'manual'
        self.closed = False
        self.zc = None
        self.thread = None
        self.ready = threading.Event()

    def start(self, port):
        self.port = port
        if self.cfg['bind'] == '127.0.0.1':
            self.state = 'local'
        elif self.cfg['mdns']:
            self.state = 'starting'
            self.thread = threading.Thread(target=self.publish, name='Pulse mDNS', daemon=True)
            self.thread.start()

    def publish(self):
        try:
            sys.path.insert(0, str(Path(__file__).parent / 'server-extra'))
            from zeroconf import Zeroconf, ServiceInfo, IPVersion
            if not self.ips:
                raise ValueError('No LAN interface')
            zc = Zeroconf(interfaces=self.ips, ip_version=IPVersion.V4Only)
            self.zc = zc
            entry = ServiceInfo('_https._tcp.local.', self.cfg['label']+'._https._tcp.local.',
                                server=self.cfg['label']+'.local.', port=self.port, parsed_addresses=self.ips,
                                properties={'path':'/', 'product':'AIT Pulse'})
            if not self.closed:
                zc.register_service(entry, allow_name_change=False)
                self.state = 'published'
        except Exception as exc:
            self.state = 'error: ' + type(exc).__name__
        finally:
            self.ready.set()
            if self.closed and self.zc:
                self.zc.close()

    def describe(self):
        modes = self.cfg.get('accessModes') or network(self.cfg)['accessModes']
        host = self.host
        if self.state == 'local' or not host or (self.cfg['mode'] == 'mdns' and self.state != 'published'):
            host = self.ips[0] if self.ips else '127.0.0.1'
        names = []
        def add(kind, value, state):
            if value and value.lower() not in {entry['name'].lower() for entry in names}:
                names.append(dict(kind=kind, name=value, url='https://' + value + ':' + str(self.port),
                                  state=state))
        if self.state == 'local' or modes['ip']['enabled']:
            for addr in self.ips:
                add('ip', addr, 'local' if self.state == 'local' else 'listening')
        if self.state != 'local':
            add('host', socket.gethostname(), 'unverified')
            if modes['mdns']['enabled']:
                add('mdns', modes['mdns']['label'] + '.local', self.state)
            if modes['dns']['enabled']:
                for domain in modes['dns']['domains']:
                    add('dns', domain, 'unverified')
            if modes['router']['enabled']:
                add('router', modes['router']['domain'], 'unverified')
        return dict(url='https://' + host + ':' + str(self.port), mode=self.cfg['mode'],
                    state=self.state, name=self.host, ips=self.ips, entries=names)

    def close(self):
        self.closed = True
        if self.thread:
            self.thread.join(timeout=4)
        if self.zc and self.ready.is_set():
            self.zc.close()


def projection(live, run, alias, generation):
    # Construct a separate schema; never copy a full plan and delete selected private fields.
    src = live['plan']
    tasks = []
    for i, row in enumerate(src['tasks'], 1):
        key = 'P%02d' % i
        title = (row.get('short') or '').strip() if alias else ''
        tasks.append(dict(id=key, name=title or '项目 %02d' % i, source=i, group='', team='',
                          start=row['start'], minutes=row['minutes'], status=row['status'],
                          actual='', done='', sequenceState='idle', highlight='none', pinned=False,
                          risk=None, warning='', observedEnd=None))
    plan = dict(day=src['day'], title='大厅进度', stage='', model='', place='', sample=bool(src['sample']), tasks=tasks)
    if src['sample'] and 'demoMinute' in src:
        plan['demoMinute'] = src['demoMinute']
    return dict(plan=plan, run=run+'-'+str(generation), epoch=time.time(), rev=live['rev'], sid='public',
                kind='live', lifecycle={k:v for k,v in live.get('lifecycle',{'phase':'running'}).items() if k in ('phase','pausedAt','endedAt')}, updated=live['updated'], liveRev=live['rev'], order='source',
                screen=dict(rotate=True, period=15, focus='', page=0, seq=0, showPlace=False, layout='task', dense=False),
                sequence=[r['id'] for r in tasks], prefs=dict(boardTheme='system'), clocks=dict(device=None,elapsed=None))
