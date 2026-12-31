"""Site/display UTC only. No adjustment of Windows/Linux, auth, audit or elapsed clocks."""
import datetime as dt
import ipaddress
import json
import math
import os
import re
import socket
import statistics
import struct
import threading
import time
from collections import deque

DEFAULTS = dict(mode='host', primary='', backup='', poll=64, hold=300,
                limit=100, basis='unix', epoch='2000-01-01T00:00:00')
ERA = 2**32
NTP_EPOCH = 2208988800


def checked(raw):
    if not isinstance(raw, dict) or raw.keys() - DEFAULTS.keys():
        raise ValueError('Invalid clock settings')
    d = {**DEFAULTS, **raw}
    if d['mode'] not in ('host','monitor','sync') or d['basis'] not in ('unix','day','mission'):
        raise ValueError('Invalid time mode')
    if not isinstance(d['epoch'], str) or not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d',d['epoch']):
        raise ValueError('Invalid UTC epoch')
    dt.datetime.fromisoformat(d['epoch'])
    for k,lo,hi in [('poll',16,3600),('hold',32,86400),('limit',1,2000)]:
        if type(d[k]) is not int or not lo <= d[k] <= hi:
            raise ValueError('Invalid time interval')
    if d['hold'] < d['poll'] * 2:
        raise ValueError('Hold must cover two polls')
    for k in ('primary','backup'):
        name=d[k]
        if not isinstance(name,str) or len(name)>253:
            raise ValueError('Invalid NTP address')
        if name:
            try:
                ipaddress.ip_address(name)
            except ValueError:
                if not all(re.fullmatch(r'[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?',p) for p in name.split('.')):
                    raise ValueError('Invalid NTP address')
    if (d['mode']!='host' and not d['primary']) or (d['backup'] and d['primary'].lower()==d['backup'].lower()):
        raise ValueError('Check primary and backup')
    return d


def decode(packet,nonce,t1,t4):
    if len(packet)<48 or packet[0]&7!=4 or (packet[0]>>3)&7 not in (3,4) or packet[0]>>6==3:
        raise ValueError('invalid')
    if packet[24:32]!=nonce or not 1<=packet[1]<=15:
        raise ValueError('invalid')
    def stamp(i):
        raw=struct.unpack_from('!Q',packet,i)[0]
        if not raw:
            raise ValueError('invalid')
        v=raw/ERA-NTP_EPOCH
        return v+round((t1-v)/ERA)*ERA
    t2,t3=stamp(32),stamp(40)
    delay=t4-t1-(t3-t2)
    if t3<t2 or delay<-.002 or delay>1.0:
        raise ValueError('invalid')
    return dict(offset=round(((t2-t1)+(t3-t4))*500,3),delay=round(max(0,delay)*1000,3),
                stratum=packet[1],leap=packet[0]>>6)


def sample(name):
    for family,kind,proto,_,addr in socket.getaddrinfo(name,123,type=socket.SOCK_DGRAM):
        ip=ipaddress.ip_address(addr[0])
        if ip.is_multicast or ip.is_unspecified or str(ip)=='255.255.255.255':
            continue
        try:
            with socket.socket(family,kind,proto) as sock:
                sock.settimeout(1.25)
                sock.connect(addr)
                start=time.monotonic()
                t1=time.time()
                # Random low fraction bits distinguish matching client/server exchanges.
                nonce=struct.pack('!Q',int((t1+NTP_EPOCH)*ERA)%(ERA**2))[:6]+os.urandom(2)
                sock.send(b'\x23'+bytes(39)+nonce)
                packet=sock.recv(1024)
                end=time.monotonic()
                if abs(time.time()-t1-(end-start))>.1:
                    raise ValueError('jump')
                return decode(packet,nonce,t1,t1+end-start)
        except OSError:
            continue
    raise OSError('unreachable')


class SiteClock:
    def __init__(self,folder):
        self.file=folder/'site-time.json'
        self.lock=threading.RLock()
        self.wake=threading.Event()
        self.rev=0
        self.history=deque(maxlen=60)
        self.events=deque(maxlen=30)
        try:
            self.config=checked(json.loads(self.file.read_text('utf-8-sig'))) if self.file.exists() else checked({})
        except (ValueError,TypeError,OSError):
            self.config=checked({})
            self.record('invalid')
        self.reset()
        self.worker=None
        self.start()

    def start(self):
        if self.config['mode']!='host' and self.worker is None:
            self.worker=threading.Thread(target=self.loop,daemon=True,name='pulse-time')
            self.worker.start()

    def record(self,s):
        self.events.appendleft([time.time(),s])

    def reset(self):
        self.rows=[]
        self.anchor=None
        self.active=None
        self.history.clear()
        self.status='host' if self.config['mode']=='host' else 'pending'
        self.rev+=1

    def configure(self,raw):
        d=checked(raw)
        with self.lock:
            if self.config==d and self.file.exists():
                return
            # A presentation-only edit must not discard the holdover reference.
            changed_source=any(self.config[k]!=d[k] for k in ('mode','primary','backup'))
            changed_policy=any(self.config[k]!=d[k] for k in ('poll','hold','limit'))
            tmp=self.file.with_suffix('.new')
            tmp.write_text(json.dumps(d),'utf8')
            os.replace(tmp,self.file)
            self.config=d
            if changed_source:
                self.reset()
            elif changed_policy:
                self.rev+=1
            self.record('configured')
            if changed_source or changed_policy:
                self.wake.set()
                self.start()

    def loop(self):
        while True:
            with self.lock:
                self.wake.clear()
                cfg,rev=self.config,self.rev
            if cfg['mode']!='host':
                rows=[]
                for k in ('primary','backup'):
                    if not cfg[k]:continue
                    try:
                        result=sample(cfg[k])
                    except (OSError,ValueError,OverflowError):
                        result={'error':True}
                    rows.append(dict(result,source=k,at=time.time()))
                with self.lock:
                    if self.rev==rev:self.apply(rows)
            self.wake.wait(cfg['poll'])

    def apply(self,rows):
        self.rows=rows
        cfg=self.config
        good=[x for x in rows if not x.get('error')]
        flag='hold' if self.anchor else 'unavailable'
        if good:
            x=good[0]
            offset=x['offset']
            now=time.monotonic()
            wall=time.time()
            if len(good)>1 and (abs(offset-good[1]['offset'])>cfg['limit'] or good[1]['leap']!=x['leap']):
                flag='conflict'
            elif abs(offset)>2000 or (self.anchor and abs(wall+offset/1000-self.project(now))>2):
                flag='jump'
            else:
                if self.active!=x['source']:
                    self.record(x['source'])
                    self.history.clear()
                self.active=x['source']
                self.history.append([wall,offset])
                corrected=wall+offset/1000
                prev=self.project(now) if self.anchor else corrected
                self.anchor=(now,corrected,prev-corrected)
                flag='limit' if abs(offset)>cfg['limit'] else 'single' if len(good)==1 else 'ok'
        if self.status!=flag:self.record(flag)
        self.status=flag

    def project(self,now):
        base,epoch,residual=self.anchor
        elapsed=now-base
        return epoch+elapsed+math.copysign(max(0,abs(residual)-elapsed*.01),residual)

    def snapshot(self,private=False):
        with self.lock:
            now=time.monotonic()
            c=self.config
            age=now-self.anchor[0] if self.anchor else None
            status=self.status
            if age is not None and age>c['hold']:
                status='expired'
            elif age is not None and age>c['poll']+5 and status in ('ok','limit','single'):
                status='hold'
            elif age is None and not private and status in ('unavailable','jump','conflict'):
                status=self.status
            use=c['mode']=='sync' and self.anchor is not None
            result=dict(mode=c['mode'],basis=c['basis'],epoch=c['epoch'],status=status,
                        age=None if age is None else round(age,1),generation=self.rev,
                        corrected=use,stamp=self.project(now) if use else time.time())
            if private:
                result.update(config=c,rows=self.rows,active=self.active,events=list(self.events),
                              jitter=round(statistics.pstdev(x[1] for x in self.history),3) if self.history else None,
                              history=list(self.history))
            return result
