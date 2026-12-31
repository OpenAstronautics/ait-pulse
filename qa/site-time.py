"""Test isolated clock transport, including a real loopback UDP exchange on an ephemeral port."""
import json,socket,struct,sys,tempfile,threading,time,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path('app').resolve()))
import siteclock as sc

def pack(epoch):
    return struct.pack('!Q',int((epoch+sc.NTP_EPOCH)*sc.ERA)%(sc.ERA**2))

def reply(t,nonce):
    return b'\x24\x02'+bytes(22)+nonce+pack(t)+pack(t)

class ClockTest(unittest.TestCase):
    def test_wire(self):
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            sock.bind(('127.0.0.1',0))
            def serve():
                data,peer=sock.recvfrom(100)
                sock.sendto(reply(time.time()+.15,data[40:]),peer)
            threading.Thread(target=serve,daemon=True).start()
            with patch('socket.getaddrinfo',return_value=[(socket.AF_INET,socket.SOCK_DGRAM,17,'',sock.getsockname())]):
                row=sc.sample('synthetic.invalid')
            self.assertLess(abs(row['offset']-150),70)
            self.assertEqual(row['stratum'],2)

    def test_validate(self):
        t=2300000000
        a=reply(t+.15,b'12345678')
        self.assertAlmostEqual(sc.decode(a,b'12345678',t,t+.1)['offset'],100,places=1)
        for bad in (a[:45],bytes(48),b'\xe4'+a[1:],b'\x24\x00'+a[2:],b'\x23'+a[1:],a[:24]+bytes(8)+a[32:]):
            with self.assertRaises(ValueError):sc.decode(bad,b'12345678',t,t+.1)
        for cfg in [dict(mode='sync'),dict(mode='monitor',primary='http://unsafe'),dict(hold=35),dict(poll=1),dict(epoch='2026-02-30T10:00:00')]:
            with self.assertRaises(ValueError):sc.checked(cfg)

    def test_modes(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(sc.SiteClock,'start'):
            clock=sc.SiteClock(Path(folder))
            self.assertEqual(clock.snapshot()['status'],'host')
            primary=dict(offset=220,source='primary',leap=0)
            backup=dict(offset=225,source='backup',leap=0)
            for mode in ['monitor','sync']:
                clock.configure(dict(mode=mode,primary='ntp.invalid',backup='backup.invalid',limit=300))
                clock.apply([primary,backup])
                s=clock.snapshot()
                self.assertEqual(s['status'],'ok')
                self.assertAlmostEqual(s['stamp']-time.time(),.22 if mode=='sync' else 0,delta=.04)
                self.assertFalse('rows' in s or 'config' in s)
                clock.apply([dict(error=True),backup])
                self.assertEqual(clock.active,'backup')
                self.assertEqual(clock.snapshot()['status'],'single')
                clock.apply([dict(backup,offset=4400)])
                self.assertEqual(clock.status,'jump')
                clock.apply([dict(primary,offset=-500),backup])
                self.assertEqual(clock.status,'conflict')
                clock.apply([])
                self.assertEqual(clock.status,'hold')
                with patch('time.monotonic',return_value=time.monotonic()+400):
                    self.assertEqual(clock.snapshot()['status'],'expired')
                clock.apply([primary,backup])
                self.assertEqual(clock.status,'ok')
                self.assertEqual(sc.SiteClock(Path(folder)).config['mode'],mode)

if __name__=='__main__':
    unittest.main(verbosity=2)
