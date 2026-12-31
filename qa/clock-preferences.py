from pathlib import Path
import tempfile, sys
from unittest.mock import patch
sys.path.insert(0,str(Path('app').resolve()))
from siteclock import SiteClock
with tempfile.TemporaryDirectory() as home,patch.object(SiteClock,'start'):
    c=SiteClock(Path(home))
    d=dict(mode='sync',primary='ntp.invalid',limit=300)
    c.configure(d)
    c.apply([dict(offset=220,source='primary',leap=0)])
    anchor=c.anchor
    gen=c.rev
    c.apply([dict(error=True,source='primary')])
    c.wake.clear()
    for k,v in [('basis','day'),('epoch','2020-02-03T04:05:06'),('basis','mission'),('basis','mission')]:
        d[k]=v
        c.configure(d)
        s=c.snapshot(True)
        assert s['status']=='hold' and s['corrected'] and c.anchor==anchor and c.rev==gen and not c.wake.is_set()
        assert len(s['history'])==1
    c.configure(dict(d,limit=250))
    assert c.anchor==anchor and c.wake.is_set()
    c.configure(dict(d,primary='other.invalid'))
    assert c.anchor is None and c.snapshot()['status']=='pending'
    print('PASS UTC preferences, holdover, changed policy and source boundaries')
