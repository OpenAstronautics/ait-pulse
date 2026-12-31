"""Read and emit the single-sheet daily report. No workbook code is executed."""
import datetime as dt, json, io, re, uuid, zipfile, copy, math
from pathlib import Path
TEMPLATES=Path(__file__).parent/'templates'
TEMPLATE=TEMPLATES/'AIT-Pulse-工作内容空表.xlsx'
HEAD=['序号','测试内容','参加单位','备注']
BJ=dt.timezone(dt.timedelta(hours=8))
def today():return dt.datetime.now(BJ).date()
SECTIONS=['前日工作完成情况','测试前准备及状态设置','工作内容','飞行工程师工作内容','测试后状态设置及恢复工作','测试中关键状态设置及安全点','参加单位','保障条件','注意事项及要求','每日多器并行测试影响']
STATES=['未开始','进行中','部分完成','受阻','已完成','未安排','延后']
def fresh():
 return dict(day=today().isoformat(),title='当日测试执行计划',stage='',place='',serial='',sample=False,tasks=[],sections={k:[] for k in SECTIONS if k!='工作内容'})
def txt(v):return '' if v is None else str(v).strip()
def team_options(plan):
 value=plan.get('teamOptions','')
 if not isinstance(value,str) or len(value)>500 or '\x00' in value:raise ValueError('分系统候选名单无效，最多 500 字')
 return list(dict.fromkeys(x for x in re.split(r'[、,，;；/\s+。]+',value) if x))
# Keep matching work per offset bounded even for notes from large workbooks.
_DURATION=re.compile(r'(?<![0-9.])(?:[0-9]{1,6}(?:\.[0-9]{1,8})?\s{0,12}(?:[hH]|小时)(?:\s{0,12}[0-9]{1,6}\s{0,12}(?:[mM]|分钟))?|[0-9]{1,6}\s{0,12}(?:[mM]|分钟))(?![a-zA-Z])')
def with_duration(note,minutes):
 value=str(minutes)+'m'
 updated,n=_DURATION.subn(value,note,count=1)
 return updated if n else value+('，'+note if note else '')
def length(note):
 s=re.sub(r'\s+','',note.lower().replace('小时','h').replace('分钟','m').replace('分','m'))
 m=re.search(r'(?<![\d.])(?:(\d{1,6}(?:\.\d{1,8})?)h(?:(\d{1,6})m)?|(\d{1,6})m)(?![a-z])',s)
 if not m:return None
 val=round(float(m[1] or 0)*60+float(m[2] or m[3] or 0))
 return val if 1<=val<=1440 else None

def parse(raw):
 # Keep spreadsheet imports off the startup path of all four hosts.
 from openpyxl import load_workbook
 from defusedxml import ElementTree as etree
 try:
  with zipfile.ZipFile(io.BytesIO(raw)) as z:
   files=z.infolist()
   if len(files)>800 or len(set(z.namelist()))!=len(files) or sum(x.file_size for x in files)>32*1024**2:raise ValueError('工作簿过大，请使用空模板')
   if 'xl/workbook.xml' not in z.namelist() or b'macroEnabled' in z.read('[Content_Types].xml'):raise ValueError('请使用标准无宏 xlsx 文件')
   for part in files:
    if 'vbaproject' in part.filename.lower():raise ValueError('不支持宏')
    if part.filename.startswith('xl/worksheets/') and part.filename.endswith('.xml'):
     tree=etree.fromstring(z.read(part))
     if len(tree.findall('.//{*}c'))>12000 or len(tree.findall('.//{*}row'))>1500:raise ValueError('请精简到当日工作内容')
     for cell in tree.findall('.//{*}mergeCell'):
      if not re.fullmatch(r'[CD][0-9]{1,3}:[CD][0-9]{1,3}',cell.get('ref','')):raise ValueError('仅允许在参加单位或备注列纵向合并')
  w=load_workbook(io.BytesIO(raw),keep_links=False)
 except ValueError:raise
 except Exception:raise ValueError('无法识别工作簿，请下载四列空表，填写后保存为 .xlsx')
 if len(w.sheetnames)!=1 or len(w.worksheets)!=1:raise ValueError('只能有一个工作表，请删除其他工作表')
 sh=w.active
 if sh.max_row>1500 or sh.max_column>128:raise ValueError('工作表超出模板范围')
 if [sh.cell(1,i).value for i in range(1,5)]!=HEAD:raise ValueError('第 1 行表头必须依次为「序号、测试内容、参加单位、备注」，请下载空模板')
 merged={}
 for r in sh.merged_cells.ranges:
  if r.min_col!=r.max_col or r.min_row<2 or r.min_col not in (3,4):raise ValueError('仅允许在参加单位或备注列纵向合并')
  for j in range(r.min_row,r.max_row+1):merged[j,r.min_col]=r.min_row
 p=fresh();ids=set()
 for row in sh.iter_rows():
  for c in row:
   if c.value is None:continue
   if c.column>4:raise ValueError(f'{c.coordinate} 有额外内容。只允许 A 至 D 四列')
   if c.data_type in ('f','e'):raise ValueError(f'{c.coordinate} 请粘贴为实际值，不能使用公式或错误值')
  n=row[0].row
  if n==1:continue
  if not any(txt(c.value) for c in row[:4]):
   if (n,4) in merged:raise ValueError(f'B{n} 位于共享时段，测试内容不能为空')
   continue
  seq,name,team,note=[txt(sh.cell(merged.get((n,i),n),i).value) for i in range(1,5)]
  if not name:raise ValueError(f'B{n} 请填写测试内容')
  if seq and not re.fullmatch(r'[0-9]{1,9}(?:[.、．]|\.0)?',seq):raise ValueError(f'A{n} 序号仅支持正整数或留空')
  source=int(re.match(r'\d+',seq)[0]) if seq else None
  if source==0 or source in ids:raise ValueError(f'A{n} 序号重复或无效，请修正或留空')
  if source:ids.add(source)
  z=re.search(r'(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)',note)
  group='G'+str(merged[n,4]-1).zfill(2) if (n,4) in merged else ''
  p['tasks'].append(dict(source=source,id=uuid.uuid4().hex,name=name,team=team,note=note,group=group,minutes=length(note),start=int(z[1])*60+int(z[2]) if z else None,status=0,short='',actual='',done=''))
 w.close()
 if not p['tasks']:raise ValueError('空模板没有任务。请从第 2 行开始填写测试内容')
 next_id=1
 for t in p['tasks']:
  if t['source'] is None:
   while next_id in ids:next_id+=1
   t['source']=next_id;ids.add(next_id)
 return p
def scenario_stamp(plan,wall):
 # Scenario timestamps never replace real audit or connection timestamps.
 if plan.get('sample') and 'demoMinute' in plan:
  hour,minute=divmod(plan['demoMinute'],60)
  return f"{plan['day']} {hour:02}:{minute:02}:00"
 return wall
def sample():
 """A repeatable, synthetic light show rehearsal at 12:30 on the plan day."""
 folder=Path(__file__).parent/'samples'
 profile=json.loads((folder/'demo.aitprofile').read_text('utf8'))
 rows=json.loads((folder/'demo.json').read_text('utf8'))
 scene=profile['data'].copy()
 p=fresh()
 p.update(title=scene.pop('name'),sample=True,demoMinute=750,**scene)
 allowed=set(team_options(p))
 for n,row in enumerate(rows,1):
  teams=row['teams']
  if not teams or not allowed.issuperset(teams):raise ValueError('演示任务与场景名单不一致')
  hour,minute=map(int,row['time'].split(':'))
  start=hour*60+minute
  def stamp(at):return f"{p['day']} {at//60:02}:{at%60:02}:00"
  actual=stamp(start) if row['status'] in (1,2,4) else ''
  done=stamp(start+row['minutes']) if row['status']==4 else ''
  p['tasks'].append(dict(source=n,id=uuid.uuid4().hex,name=row['name'],team='、'.join(teams),
                         note='',group=row['group'],minutes=row['minutes'],start=start,
                         status=row['status'],short='',actual=actual,done=done,**row['meta']))
 return p
def excel(state,mode):
 from openpyxl import load_workbook
 from openpyxl.styles import PatternFill, Alignment, Font
 from openpyxl.utils import get_column_letter
 w=load_workbook(TEMPLATE);sh=w.active
 tasks=state['plan']['tasks']
 def hm(m):
  if m==None:return ''
  return ('次日 ' if m>=1440 else '')+f'{m//60%24:02}:{m%60:02}'
 if mode=='list':
  rows=[[x['source'],x['name'],x['team'],x['note']] for x in tasks]
  headers=HEAD;sh.title='工作内容'
 elif mode=='result':
  headers=HEAD+['工作日期','执行状态','计划开始','计划结束','时长（分）','实际开始（北京时间）','实际完成（北京时间）'];sh.title='当日执行结果'
  rows=[[t['source'],t['name'],t['team'],t['note'],state['plan']['day'],STATES[t['status']],hm(t['start']),hm(t['start']+t['minutes']) if t['start']!=None and t['minutes'] else '',t['minutes'],t['actual'],t['done']] for t in tasks]
 elif mode=='handover':
  sh.title='次日交接';headers=['序号','前日工作完成情况','是否完成','参加单位','备注','交接日期','执行状态']
  day=(dt.date.fromisoformat(state['plan']['day'])+dt.timedelta(days=1)).isoformat()
  rows=[[x['source'],x['name'],'已完成' if x['status']==4 else ('部分完成' if x['status']==2 else '未完成'),x['team'],x['note'],day,STATES[x['status']]] for x in tasks]
 else:raise ValueError('请选择导出类型')
 for j,width in enumerate(([10,52,17,26,36,18,15] if mode=='handover' else [10,52,26,36,16,16,16,16,15,29,29])[:len(headers)],1):sh.column_dimensions[get_column_letter(j)].width=width
 for i,values in enumerate([headers]+rows,1):
  for j,v in enumerate(values,1):
   c=sh.cell(i,j);c.value=v
   if isinstance(v,str):c.data_type='s'
   c.alignment=Alignment(horizontal='center' if j==1 or i==1 else 'left',vertical='center',wrap_text=True)
   c.font=Font(name='Microsoft YaHei',size=11,bold=i==1,color='FFFFFF' if i==1 else '173248')
   c.fill=PatternFill('solid',fgColor='15364B' if i==1 else 'EDF4F8' if i%2 else 'FFFFFF')
  sh.row_dimensions[i].height=min(402,max(27,18*max(math.ceil(len(txt(v))*1.9/sh.column_dimensions[get_column_letter(j)].width) for j,v in enumerate(values,1))))
 if mode=='list':
  for g in {t['group'] for t in tasks if t['group']}:
   idx=[j+2 for j,t in enumerate(tasks) if t['group']==g]
   if len(idx)>1:
    for col in (3,4):
     if len({rows[i-2][col-1] for i in idx})==1:sh.merge_cells(start_row=idx[0],end_row=idx[-1],start_column=col,end_column=col)
 sh.freeze_panes='B2'
 out=io.BytesIO();w.save(out);w.close();return out.getvalue()
