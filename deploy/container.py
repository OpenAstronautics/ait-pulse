"""Local-only administrative commands for the Linux image."""
import json
import os
import sys
import ssl
from pathlib import Path
import access
import center
from bridge import Bridge

root = Path('/data')
os.umask(0o077)
op, *args = sys.argv[1:]
if op == 'serve':
    lock = (root/'daemon.lock').open('a+')
    import fcntl
    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    os.set_inheritable(lock.fileno(), True)
    (root/'manager.json').unlink(missing_ok=True)
    if not (root/'service.json').exists():
        mode = os.getenv('PULSE_MODE', 'mdns')
        mdns = os.getenv('PULSE_MDNS')
        preferred_name = os.getenv('PULSE_DOMAIN', '')
        if mode == 'router':
            preferred_name = os.getenv('PULSE_ROUTER_DOMAIN', preferred_name)
        elif mode == 'dns' and os.getenv('PULSE_DNS_DOMAINS'):
            names = access._domains(os.environ['PULSE_DNS_DOMAINS'])
            preferred_name = names[0] if names else preferred_name
        settings = access.network(dict(mode=mode, label=os.getenv('PULSE_LABEL', 'pulse-01'),
                                       domain=preferred_name,
                                       domains=os.getenv('PULSE_DOMAINS', ''),
                                       mdns=(mode == 'mdns' if mdns is None else mdns.lower() == 'on')))
        # Explicit per-mode overrides apply only at first initialization.
        modes = settings['accessModes']
        for key, var in [('ip', 'PULSE_IP'), ('mdns', 'PULSE_MDNS'),
                         ('dns', 'PULSE_DNS'), ('router', 'PULSE_ROUTER')]:
            value = os.getenv(var)
            if value is not None:
                if value.lower() not in ('on', 'off'):
                    raise SystemExit('Invalid ' + var + ': expected on or off')
                modes[key]['enabled'] = value.lower() == 'on'
        if 'PULSE_DNS_DOMAINS' in os.environ:
            modes['dns']['domains'] = os.environ['PULSE_DNS_DOMAINS']
        if 'PULSE_ROUTER_DOMAIN' in os.environ:
            modes['router']['domain'] = os.environ['PULSE_ROUTER_DOMAIN']
        if 'PULSE_MDNS_LABEL' in os.environ:
            modes['mdns']['label'] = os.environ['PULSE_MDNS_LABEL']
        if 'PULSE_MODE' not in os.environ and mode in modes and not modes[mode]['enabled']:
            settings['mode'] = next((k for k in access.ACCESS_MODES if modes[k]['enabled']), 'ip')
        settings = access.network(dict(settings, accessModes=modes))
        bind = os.getenv('PULSE_BIND','0.0.0.0')
        if bind not in ('127.0.0.1','0.0.0.0',*center.address()):
            raise SystemExit('Invalid PULSE_BIND')
        center.atom(root/'service.json', dict(**settings,port=8443,bind=bind,interval=60,retention=48))
    os.execv(sys.executable,[sys.executable,'-B','server.py','--center','--no-open','--data',str(root)])

client = Bridge(root,'manager')
# The CLI and server share a protected data volume. Use the local public
# certificate for the first handshake instead of opening a throwaway TLS probe.
try:
    descriptor = json.loads((root/'manager.json').read_text('utf8'))
    if descriptor['host'] != '127.0.0.1':
        raise ValueError('Manager must be local')
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    tls.check_hostname = False  # Bridge verifies the exact SHA-256 pin before sending credentials.
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
    tls.load_verify_locations(cafile=str(root/'pulse.pem'))
    client.ctx = ((descriptor['host'], descriptor['port'], descriptor['pin']), tls)
    client.manager = lambda: descriptor
except (OSError, KeyError, ValueError):
    raise SystemExit('Center is not ready')
def call(command,**extra):
    return client.call('/api/admin',dict(op=command,**extra))

if op=='health':
    try:
        sys.exit(0 if client.call('/api/me')['role']=='admin' else 1)
    except (OSError,ValueError):
        raise SystemExit('Center is not ready')
elif op=='issue' and len(args)==2:
    print(call('issue',role=args[0],person=args[1])['code'])
elif op=='revoke' and len(args)==1:
    call('revoke',id=args[0])
elif op=='hall' and args in (['off'],['on'],['alias']):
    data=call('hall',enabled=args[0]!='off',alias=args[0]=='alias')
    print(json.dumps({'hall':data['hall'],'alias':data['alias']}))
elif op=='time' and not args:
    print(json.dumps(call('site-time'),ensure_ascii=False))
elif op=='time-set' and not args:
    # Read the site-specific configuration only from standard input.
    data=call('site-time-save',config=json.load(sys.stdin))
    print(json.dumps({'mode':data['mode'],'status':data['status']}))
elif op=='status':
    data=call('summary')
    print(json.dumps({k:data[k] for k in ('version','endpoint','rev','port','hall','pending','users','pin','backups')},ensure_ascii=False))
elif op=='network' and len(args)==3:
    settings=call('summary')['config']
    from copy import deepcopy
    modes = deepcopy(settings['accessModes'])
    preferred = args[0]
    if preferred == 'mdns':
        modes['mdns'].update(enabled=True, label=args[1])
    elif preferred == 'dns':
        modes['dns']['enabled'] = True
        modes['dns']['domains'] = [args[2], *[v for v in modes['dns']['domains'] if v != args[2]]]
    elif preferred == 'router':
        modes['router'].update(enabled=True, domain=args[2])
    elif preferred == 'ip':
        modes['ip']['enabled'] = True
    settings.update(mode=preferred, accessModes=modes)
    call('configure',**settings)
    print('Restart the container to apply. Recheck certificate names.')
elif op=='network-set' and not args:
    # Full validated settings arrive over stdin, never via shell history.
    current=call('summary')['config']
    requested=json.load(sys.stdin)
    if not isinstance(requested,dict):
        raise SystemExit('Expected JSON object')
    keys = {'bind', 'port', 'interval', 'retention', 'mode', 'label', 'mdns', 'domain', 'domains', 'accessModes'}
    if set(requested) - keys:
        raise SystemExit('Unknown network field')
    settings={**{k:current[k] for k in ('bind','port','interval','retention')},**requested}
    result=call('configure',**settings)
    print(json.dumps({'pending':result['pending'],'hall':result['hall'],'endpoint':result['endpoint']},ensure_ascii=False))
elif op=='sessions' and not args:
    print(json.dumps(call('session-list'),ensure_ascii=False))
elif op=='session-export' and len(args)==1:
    import base64
    dest='sourceId' if args[0].startswith(('shelf:', 'revision:')) else 'id'
    reply=call('session-export',**{dest:args[0]})
    sys.stdout.buffer.write(base64.b64decode(reply['base64'],validate=True))
elif op=='session-import' and not args:
    import base64
    content=sys.stdin.buffer.read(32*1024*1024+1)
    if len(content)>32*1024*1024:
        raise SystemExit('Archive exceeds 32 MiB')
    print(call('session-import',base64=base64.b64encode(content).decode('ascii'))['id'])
elif op=='session-open' and len(args)==1:
    print(json.dumps(call('session-open',id=args[0]),ensure_ascii=False))
elif op=='session-frame' and len(args)==2:
    if not args[1].isdigit():
        raise SystemExit('Frame index must be a nonnegative integer')
    print(json.dumps(call('session-frame',id=args[0],index=int(args[1])),ensure_ascii=False))
elif op=='session-save' and len(args)==1:
    print(call('session-save',sourceId=args[0])['id'])
elif op=='session-recover' and len(args)==1:
    print(json.dumps(call('session-recover',id=args[0]),ensure_ascii=False))
elif op=='session-preview' and len(args)>0:
    print(json.dumps(call('session-preview',action=args[0],ids=args[1:]),ensure_ascii=False))
elif op in ('session-delete','session-clear') and args==['--confirm']:
    token=sys.stdin.readline(160).strip()
    print(json.dumps({'deleted':call(op,token=token)['deleted']}))
elif op=='backup':
    print(call('backup')['created'])
elif op=='restore' and len(args)==2 and args[1]=='--confirm':
    call('restore',file=args[0])
else:
    raise SystemExit('status | issue lead|operator|viewer NAME | revoke ID | hall off|on|alias | network MODE LABEL DOMAIN | network-set < JSON | sessions | session-save SOURCE | session-open ID | session-frame ID INDEX | session-export ID > FILE | session-import < FILE | session-preview ACTION [IDs] | session-delete|session-clear --confirm < TICKET | session-recover ID | backup | restore FILE --confirm')
