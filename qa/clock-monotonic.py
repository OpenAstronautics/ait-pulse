"""Clock rollover, wall-clock jumps, and restart projection using synthetic time."""
import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
from clockrun import ClockRun


class FakeTime:
 def __init__(self):
  self.wall=1000.0
  self.mono=100.0
 def advance(self,elapsed,wall_delta=None):
  self.mono+=elapsed
  self.wall+=elapsed if wall_delta is None else wall_delta


class ClockTest(unittest.TestCase):
 def test_wall_jumps_cannot_change_running_value(self):
  fake=FakeTime()
  with tempfile.TemporaryDirectory(prefix='pulse-clock-') as tmp:
   run=ClockRun(Path(tmp)/'checkpoint.json',lambda:fake.wall,lambda:fake.mono)
   c=dict(value=86398,anchor=fake.wall,running=True,dated=False)
   run.arm(c)
   fake.advance(3)
   self.assertEqual(run.value(c),86401)
   fake.advance(2,60)
   self.assertEqual(run.value(c),86403)
   fake.advance(5,-120)
   self.assertEqual(run.value(c),86408)
   copy=run.snapshot({'elapsed':c,'device':None})
   self.assertEqual(copy['elapsed']['observed'],86408)
   self.assertEqual(c['value'],86398)
   self.assertIsNone(copy['device'])
   self.assertEqual(run.value(dict(c,running=False)),86398)

 def test_restart_uses_checkpoint_and_legacy_fallback(self):
  fake=FakeTime()
  with tempfile.TemporaryDirectory(prefix='pulse-clock-') as tmp:
   path=Path(tmp)/'checkpoint.json'
   c=dict(value=120,anchor=900.0,running=True,dated=False)
   run=ClockRun(path,lambda:fake.wall,lambda:fake.mono)
   self.assertEqual(run.value(c),220)
   fake.advance(8)
   run.checkpoint({'elapsed':c},force=True)
   self.assertEqual(run.value(c),228)
   fake.advance(4)
   restarted=ClockRun(path,lambda:fake.wall,lambda:fake.mono)
   self.assertNotEqual(run.run,restarted.run)
   self.assertEqual(restarted.value(c),232)
   fake.advance(5)
   self.assertEqual(restarted.value(c),237)
   other=dict(c,anchor=950.0)
   self.assertEqual(restarted.value(other),other['value']+int(fake.wall-other['anchor']))

 def test_backward_wall_jump_before_restart_does_not_subtract_elapsed(self):
  fake=FakeTime()
  with tempfile.TemporaryDirectory(prefix='pulse-clock-') as tmp:
   path=Path(tmp)/'checkpoint.json'
   c=dict(value=50,anchor=1000.0,running=True,dated=False)
   run=ClockRun(path,lambda:fake.wall,lambda:fake.mono)
   run.arm(c)
   fake.advance(10)
   run.checkpoint({'elapsed':c},force=True)
   fake.advance(2,-100)
   restarted=ClockRun(path,lambda:fake.wall,lambda:fake.mono)
   self.assertEqual(restarted.value(c),60)


if __name__=='__main__':unittest.main()
