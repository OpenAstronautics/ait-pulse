import os
"""Assemble verified offline candidates. Never package application databases, development trees or test identities."""
import hashlib,sys,json,shutil,zipfile,re,subprocess
from pathlib import Path
src=Path(__file__).resolve().parent
run=sys.argv[1]
cfg=json.loads(Path('release.json').read_text('utf8'))
assert re.fullmatch(r'[a-z0-9-]+',run)
assert cfg['build']=='0.5.2-'+run and cfg['version']=='0.5.2'
source=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
root=Path(sys.argv[2]).resolve()
root.mkdir(parents=True,exist_ok=True)
base=Path(os.environ.get('PULSE_OFFLINE_DEPS', '.staging/offline-deps'))
portable=Path(os.environ.get('PULSE_WORK_ROOT', '.staging'))/(run+'-portable')
names=['AIT-Pulse','AIT-Pulse-Server','AIT-Pulse-Board']
targets=['01-AIT-Pulse','02-AIT-Pulse-Server','03-AIT-Pulse-Board']
def write(p,s):
 p.parent.mkdir(parents=True,exist_ok=True)
 p.write_text(s.strip()+'\n',encoding='utf-8-sig')
def digest(f):
 with f.open('rb') as fp:return hashlib.file_digest(fp,'sha256').hexdigest()
def log(name):
 b=Path(name+'.log').read_bytes()
 return b.decode('utf-16' if b.startswith(b'\xff\xfe') else 'utf-8-sig',errors='replace')
def passed(key,test):
 assert test in log(key),(key,test)
def copy(f,g):
 g.parent.mkdir(exist_ok=True,parents=True);shutil.copy2(f,g)
 assert digest(f)==digest(g)
def files(p):return sorted(f for f in p.rglob('*') if f.is_file())
def assemble(admin):
 name='AIT-Pulse-0.5.2-'+('Admin' if admin else 'User')+'-x64'
 out=root/name
 if out.exists():raise FileExistsError(out)
 out.mkdir()
 if admin:
  for key,folder,product in zip(['control','manager','standalone'],targets,names):
   passed(run+'-build',key+' PASS')
   setup=Path('dist')/(product+'-0.5.2-x64-Setup.exe')
   copy(setup,out/folder/setup.name)
   assert digest(Path('qa')/run/key/(product+'.exe'))==digest(Path('binaries')/(product+'.exe'))
 else:
  for folder in [targets[0],targets[1]+'-User',targets[2]]:
   shutil.copytree(portable/folder,out/folder)
   for f in files(out/folder):
    assert digest(f)==digest(portable/f.relative_to(out))
 for f in (base/'04-Offline-Runtime').glob('*.exe'):copy(f,out/'04-Offline-Runtime'/f.name)
 assert len(files(out/'04-Offline-Runtime'))==2
 copy(src/'app/templates/AIT-Pulse-工作内容空表.xlsx',out/'05-Templates/AIT-Pulse-工作内容空表.xlsx')
 copy(base/'05-Templates/填写说明.txt',out/'05-Templates/填写说明.txt')
 diag=out/'06-Diagnostics'
 copy(base/'06-Diagnostics/系列图标.png',diag/'系列图标.png')
 for k,title in [('meridian-about','关于-指挥端'),('meridian-Server','关于-服务器'),('meridian-Board','关于-看板'),('meridian-profiles','场景配置'),('meridian-rail','指挥端导航')]:
  copy(Path('qa')/(k+'.png'),diag/(title+'.png'))
 copy(src/'docs/AIT-MERIDIAN.md',diag/'AIT-MERIDIAN.md')
 copy(Path('verify.ps1'),diag/'Verify.ps1')
 write(diag/'build.json',json.dumps(dict(**cfg,source=source,edition='Windows Service' if admin else 'User Session',payload=run,libraries=json.loads(Path('libraries.json').read_text('utf-8-sig'))),indent=2))
 for key,check in [('exchange','live isolation, rail and two-window sync PASS'),('exchange','Profile native save'),('features','restart persistence PASS'),('linked','LINKED PASS'),('user','USER SESSION LINKED PASS')]:
  passed(run+'-'+key,check)
 timings=[]
 for key,mode in [('linked','服务版'),('user','会话版')]:
  ms=re.search(r'end to end ms ([0-9,]+)',log(run+'-'+key))[1]
  timings.append(mode+' 10 次指挥修改至看板确认耗时（毫秒）　'+ms)
 write(diag/'本机实测.txt',f"""AIT Pulse {cfg['version']}　{cfg['build']}　Windows x64 本机候选验证
使用隔离目录、回环端口和合成数据。三个安装包用 /VERIFYONLY 解至临时目录并逐文件核对。服务版用控制台模式启动后台程序，普通用户版实际启动会话中心。
两名指挥双向修改，两块内置大厅及一块独立看板确认相同修订。浏览器看板只读校验、断线禁写、重连、重启恢复和单机隔离通过。
{timings[0]}
{timings[1]}
三端关于页、指挥端场景保存与导入导出、16 项演示任务的序列另存和草稿导入、默认配置与重启保存通过。
本次未覆盖 Windows 服务注册与开机自启、单位网络、Windows 10 实机、24 小时压力测试和跨产品互读。""")
 kind='管理员安装版' if admin else '普通用户免安装版'
 start=('''在中心机上运行 02-AIT-Pulse-Server 内的 Setup.exe，按单位要求授权安装 Windows 服务。在管理端检查服务和启动状态。需系统 .NET Framework 4.x，建议 4.8。
指挥机运行 01 和大厅机运行 03 下各自的 Setup.exe。每台机器仅安装承担的角色。关闭管理端不会停止服务。''' if admin else '''把整个目录解压到本人可写、单位允许执行的本机目录。不要从 ZIP 或共享盘直接运行，不要单独移动 EXE。
中心机先运行 02-AIT-Pulse-Server-User\\AIT-Pulse-Server.exe。指挥机运行 01-AIT-Pulse\\AIT-Pulse.exe，大厅机运行 03-AIT-Pulse-Board\\AIT-Pulse-Board.exe。
用户中心不注册系统服务。请保持登录并防止休眠，注销、重启会中断中心。下次登录后重新启动管理端。退出管理端与停止中心是两个不同操作。''')
 write(out/'00-先读我.txt',f"""AIT Pulse 0.5.2　{kind}　Windows 10 / 11 x64
OpenAstronautics 开源版本（Apache-2.0）。先完整解压。按单位规则运行 06-Diagnostics\\Verify.ps1 核对文件。04 目录提供微软签名的完整 WebView2 和 VC++ x64 离线安装程序。已有合适运行时可沿用。程序自带 Python 及其业务依赖。不需要 Office、开发环境或外网。缺少运行时且单位禁止自行安装时请由桌面管理人员预装，普通用户包无法替代系统授权。
单机双屏　只使用 01，选择单机模式，Win + P 选扩展，点「打开大厅」，移到第二屏全屏。复制投屏会显示相同画面。无需启动 02 和 03。
协同部署
{start}
现场只设一个中心，不要同时运行两种中心。默认回环地址 127.0.0.1，仅限本机。跨电脑时从管理端选定内网地址和端口（默认 8443），保存并重启中心，核对生效地址。需单位允许网络互通，程序不会调整防火墙。
从「身份与终端」分别签发总指挥、协同指挥及只读注册码，一次一席，15 分钟有效。可信渠道核对完整证书指纹。指挥端从「软件设置 → 连接与协同」填地址、端口、终端名、指纹和注册码，先测试再配对。Board 从「连接与显示」用只读码注册。浏览器临时看板使用管理端列出的 /board 地址和独立只读码，仅在证书可信时使用。
开场验证　切换一条演示任务状态，核对两端和管理端确认的 R 修订号。切回正式库后核对日期、型号、位置、时钟和任务。断线时看板保留最后画面，待重连后核对版本。""")
 write(out/'01-使用与恢复.txt',"""每天开始
从 05-Templates 或软件内下载空表。只收一个工作表的四列 .xlsx，依次为序号、测试内容、参加单位、备注。序号可留空，参加单位填分系统。导入后核对草稿，补全型号、位置和日期，发布后才影响大厅。可临时加项。
左栏按工作区定位场次。预览历史不会替换当前现场。右键可归档、删除到回收站、还原。保持现场计划，先发布新计划再管理旧计划。已执行与锁定任务受保护。任务可在「软件设置 → 任务归档与回收」找回。Server 可在测试场次中逐条或多选处理草稿任务。
在软件设置保存常用信息组合，设为默认后新建计划自动带出。可改选历史记录。仅修改常用组合不会改动既有计划。
甘特图　Ctrl 零散选择，Shift 范围选择，拖动所选条保留间距，拉两端调长短。执行状态直接生效。对齐到当前时间会令所有选中项同时开始，保留各自时长。可切手工、序号或运行在前。按权限和锁定状态限制操作。
时间与显示　北京时间为 UTC+8。校时支持器时和器上累计时间，累计值可选总小时或天数。默认跟随系统，支持浅色、深色、NASA Punk 和 OLED 黑。指挥端和内置大厅分别设置。独立看板从「连接与显示」设置。Server 在管理端换肤。关闭管理窗口会隐藏到托盘。
导出　工作内容 Excel 供下次导入。执行结果和次日交接用于阅读。完整进度 JSON 用于换库，包含计划、状态和时钟，按内部资料保管。恢复时新建草稿，核对后再发布。个人外观留在原终端，场景配置可单独导出。JSON 不替代整个工作库备份。
升级前　先导出完整进度。单机端退出后备份 %LOCALAPPDATA%\\AIT-Pulse\\v2。中心先手工备份并核对成功。服务版与会话版使用不同数据目录。切回旧版时还原匹配的原库副本。
中心恢复　从「备份与恢复」设置周期和保留数，可手工创建快照。暂停各指挥端写入，确认目标文件后才执行恢复。恢复会替换中心业务库，程序先备份原库。核对各屏修订和任务后再继续。授权和配对单独管理。不要手动编辑 SQLite、证书或授权文件。
故障检查　先查地址、端口占用和证书指纹，再看服务状态、日志及只读终端已渲染版本。勿向外发送注册码、私钥或完整数据目录。""")
 write(out/'02-版本说明.txt',f"""三端版本 0.5.2　{cfg['build']}　{kind}
关于页集中显示图标、产品名、版本号、OpenAstronautics 套件 GitHub 入口和 Apache-2.0 许可状态，详细信息位于右下角。
左侧固定现场，草稿、历史、归档、回收站可展开。用「…」操作测试日。
场景配置 .aitprofile 可保存、设默认、导入导出。测试编排序列 .aitseq 复用编排，导入只生成新草稿。详见 06-Diagnostics/AIT-MERIDIAN.md。
公共依赖　@ait/ait-ui {cfg['ui']}，@ait/ait-sdk {cfg['sdk']}（Apache-2.0）。第三方组件许可清单见 THIRD-PARTY.txt。""")
 entries=files(out)
 assert not any(p.suffix.lower() in {'.log','.pem','.sqlite','.db','.key','.bak'} or 'case' in p.parts for p in entries)
 manifest={p.relative_to(out).as_posix():digest(p) for p in entries}
 (out/'SHA256SUMS.txt').write_text(''.join(h+'  '+p+'\n' for p,h in manifest.items()),'utf8')
 dest=root/(name+'.zip')
 with zipfile.ZipFile(dest,'x',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
  for p in files(out):z.write(p,p.relative_to(root))
 with zipfile.ZipFile(dest) as z:
  assert len(z.namelist())==len(manifest)+1
  for p,h in manifest.items():
   with z.open(name+'/'+p) as f:assert hashlib.file_digest(f,'sha256').hexdigest()==h
  assert z.read(name+'/SHA256SUMS.txt')==(out/'SHA256SUMS.txt').read_bytes()
 print(name,dest.stat().st_size,len(manifest),'verified',flush=True)
 return digest(dest)+'  '+dest.name
if __name__=='__main__':
 hashes=[assemble(True),assemble(False)]
 (root/'SHA256SUMS.txt').write_text('\n'.join(hashes)+'\n','utf8')
 print(*hashes,sep='\n')
