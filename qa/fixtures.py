from pathlib import Path
import sys,io
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parent/'app'))
import paper
from openpyxl import load_workbook
def fixture(key,fn):
 w=load_workbook(paper.TEMPLATE)
 s=w.active
 for i,vals in enumerate([[None,'任务一','样本组B、样本组D','08:30，10m，串行展开'],[1,'任务二','样本组C','1h15m，并行展开'],[None,'任务三','样本组A','0.5h，串行展开'],[4,'任务四','样本组E','2h，串行展开'],[5,'任务五','样本组E','2h，串行展开']],2):
  for j,v in enumerate(vals,1):s.cell(i,j).value=v
 s.merge_cells('C5:C6');s.merge_cells('D5:D6');fn(w,s);w.save(root/(key+'.xlsx'));w.close()
 try:p=paper.parse((root/(key+'.xlsx')).read_bytes())
 except ValueError as e:
  assert key!='valid',e
  print('REJECT',key,e);return
 assert key=='valid';assert [t['source'] for t in p['tasks']]==[2,1,3,4,5]
 assert p['tasks'][1]['minutes']==75 and p['tasks'][3]['group']==p['tasks'][4]['group']!=''
 for mode in ['list','handover','result']:
  payload=paper.excel({'plan':p},mode)
  sh=load_workbook(io.BytesIO(payload)).active
  if mode=='list':assert len(paper.parse(payload)['tasks'])==5
  else:
   try:paper.parse(payload)
   except ValueError:pass
   else:raise AssertionError('accepted report')
  print(mode,sh.title,sh.max_column)
for name,fn in [('valid',lambda w,s:None),('multi',lambda w,s:w.create_sheet('X')),('wrong',lambda w,s:s.__setitem__('B1','工作内容')),('extra',lambda w,s:s.__setitem__('E2','x')),('formula',lambda w,s:s.__setitem__('B5','=B2')),('noTask',lambda w,s:s.__setitem__('B2',None)),('duplicate',lambda w,s:s.__setitem__('A2',1))]:
 fixture(name,fn)
