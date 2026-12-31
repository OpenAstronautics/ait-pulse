// Offline, synthetic conversion checks without changing the host time zone.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const mock={
 location:{pathname:'/task'},platform:{tool:'task',desktop:false},
 window:{addEventListener(){}},document:{getElementById(){return null},querySelectorAll(){return []}},
 localStorage:{getItem(){return null}},setInterval(){}, Intl, Date
};
const source=f=>fs.readFileSync('app/web/'+f,'utf8');
const clock=vm.runInNewContext(source('time.js')+'\nwindow.PulseTime',mock);
const entry=vm.runInNewContext(source('entry-time.js')+'\nPulseEntry',{PulseTime:clock});
let checked=0;
for(const [name,day] of [['UTC','2026-01-01'],['Asia/Shanghai','2026-01-01'],['Asia/Kathmandu','2026-01-01'],['Pacific/Kiritimati','2026-02-28'],['Pacific/Honolulu','2026-03-01'],['Australia/Lord_Howe','2026-10-04'],['America/New_York','2026-03-08'],['America/New_York','2026-11-01']]){
 const scale=entry.scale(day,name);
 for(let n=0;n<1440;n++){
  const p=scale.point(n);
  assert.ok(scale.matches(p.date,p.time).includes(n));checked++
 }
}
const parse=(day,name,date,t)=>[...entry.scale(day,name).matches(date,t)];
assert.deepEqual(parse('2026-01-01','UTC','2025-12-31','16:00'),[0]);
assert.deepEqual(parse('2026-01-01','UTC','2026-01-01','15:59'),[1439]);
assert.deepEqual(parse('2026-01-01','UTC','2026-01-01','16:00'),[]);
assert.deepEqual(parse('2026-03-08','America/New_York','2026-03-08','02:30'),[]);
assert.deepEqual(parse('2026-11-01','America/New_York','2026-11-01','01:30'),[810,870]);
assert.equal(entry.scale('2026-01-01','Asia/Kathmandu').point(480).time,'05:45');
assert.equal(entry.scale('2026-02-28','Pacific/Kiritimati').point(1439).date,'2026-03-01');
console.log('PASS '+checked+' minute round trips, UTC bounds, Nepal, month and year, DST gap and DST fold');
