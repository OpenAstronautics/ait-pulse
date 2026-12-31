"""Monotonic runtime projection for persisted spacecraft and elapsed clocks.

The stored clock keeps its existing value/Unix-anchor format for older builds.
Only observed values are sent in new snapshots. A small checkpoint limits the
wall-clock estimate needed after a process restart.
"""
import json
import os
import threading
import time
import uuid
from pathlib import Path


class ClockRun:
 def __init__(self, path, wall=time.time, steady=time.monotonic):
  self.path=Path(path)
  self.wall=wall
  self.steady=steady
  self.run=uuid.uuid4().hex
  self.entries={}
  self.lock=threading.RLock()
  self.wake=threading.Event()
  self.worker=None
  self.saved_at=-1e9
  try:
   saved=json.loads(self.path.read_text('utf8'))
   self.recovered=saved.get('clocks',{}) if type(saved)==dict else {}
  except (ValueError,OSError):
   self.recovered={}

 @staticmethod
 def identity(clock):
  return json.dumps([clock['value'],clock['anchor'],clock['running'],clock.get('dated',False)],separators=(',',':'))

 def arm(self,clock):
  """Start a newly calibrated clock without consulting a previous wall anchor."""
  if not clock or not clock['running']:return
  with self.lock:self.entries[self.identity(clock)]=(clock['value'],self.steady())

 def value(self,clock):
  if not clock:return 0
  if not clock['running']:return clock['value']
  with self.lock:
   ident=self.identity(clock)
   current=self.entries.get(ident)
   if current is None:
    saved=self.recovered.get(ident)
    wall=self.wall()
    if type(saved)==dict and type(saved.get('value'))==int and isinstance(saved.get('wall'),(float,int)):
     base=saved['value']+int(max(0,wall-saved['wall']))
    else:
     base=clock['value']+int(max(0,wall-clock['anchor']))
    current=(base,self.steady())
    self.entries[ident]=current
   return min(99999999999,current[0]+int(max(0,self.steady()-current[1])))

 def snapshot(self,clocks):
  with self.lock:
   return {k:(dict(c,observed=self.value(c)) if c else None) for k,c in clocks.items()}

 def checkpoint(self,clocks,force=False):
  with self.lock:
   at=self.steady()
   if not force and at-self.saved_at<15:return
   rows={}
   wall=self.wall()
   for c in clocks.values():
    if c and c['running']:
     rows[self.identity(c)]=dict(value=self.value(c),wall=wall)
   tmp=self.path.with_suffix('.new')
   tmp.write_text(json.dumps(dict(run=self.run,clocks=rows),separators=(',',':')),'utf8')
   os.replace(tmp,self.path)
   self.recovered=rows
   self.saved_at=at

 def start(self,provider,guard):
  if self.worker:return
  def loop():
   while not self.wake.wait(15):
    try:
     with guard:self.checkpoint(provider())
    except OSError:
     # A failed checkpoint must not interrupt the live board.
     pass
  self.worker=threading.Thread(target=loop,name='Pulse clock checkpoint',daemon=True)
  self.worker.start()

 def close(self,provider,guard):
  self.wake.set()
  try:
   with guard:self.checkpoint(provider(),force=True)
  except OSError:pass
