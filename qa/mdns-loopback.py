"""Single-host DNS-SD smoke. Never join or advertise on a LAN interface."""
import sys
import uuid
from pathlib import Path
app=Path('app').resolve()
sys.path[:0]=[str(app),str(app/'server-extra')]
from zeroconf import Zeroconf,IPVersion
from access import Publication,network
loop=['127.0.0.1']
label='pulse-qa-'+uuid.uuid4().hex[:8]
local=Publication(dict(**network({}),bind='127.0.0.1'),loop)
local.start(8443)
assert not local.thread and local.describe()['state']=='local'
pub=Publication(dict(**network(dict(label=label,mode='ip',mdns=True,domains=['desk.example.org'])),bind='0.0.0.0'),loop)
receiver=Zeroconf(interfaces=loop,ip_version=IPVersion.V4Only)
try:
    pub.start(39443)
    assert pub.ready.wait(20) and pub.state=='published',pub.state
    entry=receiver.get_service_info('_https._tcp.local.',label+'._https._tcp.local.',timeout=10000)
    assert entry is not None,'No DNS-SD answer on loopback'
    assert entry.port==39443 and entry.parsed_addresses()==loop and entry.server==label+'.local.'
    assert pub.describe()['url']=='https://127.0.0.1:39443'
    assert {row['kind'] for row in pub.describe()['entries']}=={'ip','host','dns','mdns'}
    print('PASS loopback only: mDNS registration, resolution, host and port; local-only mode does not advertise')
finally:
    pub.close()
    receiver.close()
