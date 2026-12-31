use sha2::{Digest, Sha256};
use std::ptr::{null, null_mut};
use std::{
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream},
    os::windows::{io::AsRawHandle, process::CommandExt},
    process::{Child, Command, Stdio},
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows_sys::Win32::{
    Foundation::*,
    System::{JobObjects::*, Threading::CreateMutexW},
    UI::WindowsAndMessaging::*,
};
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn product() -> &'static str { option_env!("PULSE_PRODUCT").unwrap_or("control") }
fn unique() -> bool {
    unsafe {
        let base = std::env::var_os("LOCALAPPDATA").unwrap_or_default();
        let home = std::path::PathBuf::from(std::env::var_os("USERPROFILE").unwrap_or_default());
        let name = if home.join("AppData/Local") == std::path::PathBuf::from(&base) || std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            "Local\\AITPulse.Collection.Desktop.02".to_owned()
        } else { format!("Local\\AITPulse.Collection.Desktop.02.{:x}",Sha256::digest(base.to_string_lossy().as_bytes())) };
        let name=if product()=="control"{name}else{format!("{name}.{}", product())};
        let name=if product()=="manager" {format!("{name}.usercenter")}else{name};
        let handle = CreateMutexW(
            null(),
            0,
            wide(&name).as_ptr(),
        );
        if handle.is_null() {
            return false;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let h = FindWindowW(null(), wide(match product(){"standalone"=>"AIT Pulse Board","manager"=>"AIT Pulse Server",_=>"AIT Pulse 测试指挥"}).as_ptr());
            if !h.is_null() {
                ShowWindow(h, SW_RESTORE);
                SetForegroundWindow(h);
            }
            return false;
        }
        true
    }
}
struct Server {
    child: Child,
    job: isize,
    port: u16,
    token: String,
    viewer: String,
}
impl Drop for Server {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.job as _);
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
fn secret() -> Result<String, String> {
    let mut data = [0u8; 32];
    getrandom::fill(&mut data).map_err(|_| "无法生成本次会话")?;
    Ok(data.iter().map(|b| format!("{b:02x}")).collect())
}
mod startup;
fn start(trace: &mut startup::Trace) -> Result<Server, String> {
    let dir = std::env::current_exe()
        .map_err(|_| "找不到安装目录")?
        .parent()
        .unwrap()
        .to_owned();
    let manifest=match product(){
        "manager"=>include_str!("../../runtime-manager.sha"),
        "standalone"=>include_str!("../../runtime-standalone.sha"),
        _=>include_str!("../../runtime-control.sha")
    };
    trace.mark("verify");
    startup::verify(&dir, manifest)?;
    trace.mark("verified");
    let token = secret()?;
    let viewer = secret()?;
    let job = unsafe {
        let job = CreateJobObjectW(null(), null());
        if job.is_null() {
            return Err("无法创建进程组".into());
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as _,
            std::mem::size_of_val(&info) as u32,
        ) == 0
        {
            CloseHandle(job);
            return Err("无法托管本地服务".into());
        }
        job
    };
    let child = Command::new(dir.join("runtime/python.exe"))
        .current_dir(&dir)
        .args([
            "-I",
            "-B",
            "-X",
            "utf8",
            "server.py",
            "--desktop","--role",product(),
            "--no-open",
            "--port",
            "0",
        ])
        .env("PULSE_HOST_PROGRESS","1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut s = Server {
        child,
        job: job as _,
        port: 0,
        token,
        viewer,
    };
    if unsafe { AssignProcessToJobObject(job, s.child.as_raw_handle()) } == 0 {
        return Err("本地服务未加入进程组".into());
    }
    writeln!(s.child.stdin.take().unwrap(), "{}\n{}", s.token, s.viewer)
        .map_err(|e| e.to_string())?;
    let out = s.child.stdout.take().unwrap();
    trace.mark("spawned");
    s.port = startup::ready(out,trace)?;
    startup::await_health(s.port, trace)?;
    Ok(s)
}
fn origin(s: &Server) -> String {
    format!("http://127.0.0.1:{}", s.port)
}

fn tool(role: &str) -> Option<(&'static str,f64,f64)> {
    Some(match role {
        "boardprefs"=>("连接与显示",990.,755.),
        "settings"=>("软件设置",1070.,805.),
        "task"=>("工作内容",1090.,790.),
        "plan"=>("新建测试日",780.,825.),
        "period"=>("排入时段",710.,610.),
        "importer"=>("导入工作内容",940.,690.),
        "exporter"=>("导出与交接",745.,740.),
        "audit"=>("变更记录",740.,640.),
        "guide"=>("使用说明",720.,620.),
        "about"=>("关于",570.,555.),
        "detail"=>("任务详情",500.,610.),
        "position"=>("调整顺序",535.,440.),
        _=>return None,
    })
}
fn show(app: &AppHandle, role: &str, context: &str) -> Result<(), String> {
    let options=tool(role);
    if context.len()>100000 {return Err("所选任务过多".into())}
    let safe=serde_json::to_string(context).map_err(|e|e.to_string())?;
    if let Some(w) = app.get_webview_window(role) {
        let _ = w.unminimize();
        if options.is_some(){w.eval(format!("window.retarget?.(JSON.parse({safe}))")).map_err(|e| e.to_string())?;}
        return w.set_focus().map_err(|e| e.to_string());
    }
    let s = app.state::<Server>();
    let base = origin(&s);
    let url = format!("{base}/{role}");
    let board = role == "board" || role=="standalone" || role=="boardprefs" || role=="about";
    let init = format!(
        "Object.defineProperty(window,'__PULSE_GRANT',{{value:'{}'}});",
        if board { &s.viewer } else { &s.token }
    );
    let init=format!("{init}Object.defineProperty(window,'__PULSE_TOOL',{{value:JSON.parse({safe})}});");
    let (caption,width,height)=options.unwrap_or(("",1260.,780.));
    let mut builder = WebviewWindowBuilder::new(app, role, WebviewUrl::External(url.parse().unwrap()))
        .title(if role=="manager" {"AIT Pulse Server"} else if role=="standalone" {"AIT Pulse Board"} else if options.is_some() {caption} else if board {
            "AIT Pulse 大厅看板"
        } else {
            "AIT Pulse 测试指挥"
        })
        .initialization_script(&init)
        .on_navigation(move |link| link.as_str() == url)
        .decorations(false)
        .disable_drag_drop_handler()
        .resizable(true)
        .inner_size(width,height)
        .visible(false);
    let parent=app.get_webview_window(product());
    let primary=parent.as_ref().and_then(|c| c.current_monitor().ok().flatten())
        .or_else(||app.primary_monitor().ok().flatten());
    let secondary=if role=="board" {
        app.available_monitors().ok().and_then(|ms|ms.into_iter().find(|m|Some(m.position())!=primary.as_ref().map(|a|a.position())))
    }else{None};
    let second=secondary.is_some();
    if let Some(m)=secondary.or(primary){
        let area=m.work_area();
        let scale=m.scale_factor().max(0.1);
        let extent=(area.size.width as f64/scale,area.size.height as f64/scale);
        let (w,h,mw,mh)=window_limits(role,(width,height),extent);
        builder=builder.inner_size(w,h).min_inner_size(mw,mh)
            .position(area.position.x as f64/scale+(extent.0-w)*0.5,
                      area.position.y as f64/scale+(extent.1-h)*0.5);
    }else{builder=builder.center();}
    let w=builder.build().map_err(|e|e.to_string())?;
    if options.is_none() && (!board || second || role=="standalone") {
        let _ = w.maximize();
    }
    w.show().map_err(|e| e.to_string())?;
    let _ = w.set_focus();
    Ok(())
}
fn save_path(kind: &str) -> Option<&'static str> {
    match kind {
        "template" => Some("/template"),
        "list" => Some("/api/export?mode=list"),
        "result" => Some("/api/export?mode=result"),
        "handover" => Some("/api/export?mode=handover"),
        "backup" => Some("/api/export?mode=backup"),
        _ => None,
    }
}
fn fetch(s: &Server, kind: &str, sid:&str) -> Result<Vec<u8>, String> {
    let path = save_path(kind).ok_or("不支持的文件")?;
    if sid.len()>48 || !sid.bytes().all(|b|b.is_ascii_alphanumeric()){return Err("无效场次".into())}
    let path=if kind=="template"{path.to_string()}else{format!("{path}&sid={sid}")};
    let addr=SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, s.port));
    let mut stream = TcpStream::connect_timeout(&addr,Duration::from_secs(6)).map_err(|_| "服务未连接")?;
    stream.set_read_timeout(Some(Duration::from_secs(30))).map_err(|_| "无法设置读取时限")?;
    stream.set_write_timeout(Some(Duration::from_secs(6))).map_err(|_| "无法设置请求时限")?;
    write!(
        stream,
        "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nX-Pulse: {}\r\nConnection: close\r\n\r\n",
        path, s.port, s.token
    )
    .map_err(|_| "无法请求文件")?;
    let mut bytes = vec![];
    stream
        .take(20 * 1024 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|_| "读取失败")?;
    let split = bytes
        .windows(4)
        .position(|x| x == b"\r\n\r\n")
        .ok_or("无响应")?;
    let hdr = String::from_utf8_lossy(&bytes[..split]);
    let size = hdr
        .lines()
        .find_map(|s| s.strip_prefix("Content-Length: "))
        .and_then(|s| s.parse::<usize>().ok());
    if !(hdr.starts_with("HTTP/1.0 200 ") || hdr.starts_with("HTTP/1.1 200 "))
        || size != Some(bytes.len() - split - 4) {
        return Err("文件生成未完成".into());
    }
    Ok(bytes.split_off(split + 4))
}
fn allowed(role: &str, cmd: &str) -> bool {
    (cmd=="language" && (matches!(role,"control"|"standalone"|"board"|"manager") || tool(role).is_some()))
        || (cmd=="projectsite" && matches!(role,"guide"|"about"))
        || (cmd=="sequencefile" && role=="exporter")
        || (cmd=="profilefile" && role=="settings")
        || (matches!(role,"boardprefs"|"manager"|"standalone") && cmd=="about")
        || ((role=="standalone"||role=="boardprefs") && matches!(cmd,"boardprefs"|"present"|"monitors"|"project"|"autorun"|"startup"|"state"|"min"|"max"|"close"|"drag"|"full"|"windowed"))
        || (role=="manager" && matches!(cmd,"savearchive"|"quitmanager"|"traystatus"|"state"|"min"|"max"|"close"|"drag"|"startcenter"|"centerprocess"))
        || (tool(role).is_some() && (matches!(cmd,"state"|"min"|"max"|"drag"|"close"|"discard"|"dirty"|"clean") ||
          role=="exporter" && save_path(cmd).is_some() || role=="importer" && cmd=="template"))
        || (role == "control" || role == "board")
        && (matches!(cmd, "state" | "min" | "max" | "close" | "drag" | "full" | "windowed")
            || role == "control" && (cmd == "board" || tool(cmd).is_some() || save_path(cmd).is_some()))
}
#[tauri::command]
async fn pulse(window: WebviewWindow, action: String, context:Option<String>) -> Result<String, String> {
    let app = window.app_handle().clone();
    let cmd = action.as_str();
    let role = window.label();
    if !allowed(role, cmd)
        || window.url().map_err(|_| "页面无效")?.as_str()
            != format!("{}/{}", origin(&app.state::<Server>()), role)
    {
        return Err("该窗口无权操作".into());
    }
    let ctx=context.as_deref().unwrap_or("{}");
    match cmd {
        "savearchive"=>{
            use base64::{engine::general_purpose::STANDARD, Engine};
            const LIMIT: usize = 32 * 1024 * 1024;
            if ctx.len() > 4 * LIMIT.div_ceil(3) {return Err("Archive is too large".into())}
            let bytes = STANDARD.decode(ctx).map_err(|_|"Invalid archive encoding")?;
            if bytes.len() > LIMIT || !bytes.starts_with(b"SQLite format 3\0"){
                return Err("Invalid SQLite archive".into())
            }
            let dlg = rfd::FileDialog::new().set_parent(&window)
                .add_filter("SQLite", &["sqlite"]).set_file_name("AIT-Pulse-session.sqlite");
            let Some(path) = dlg.save_file() else {return Ok(String::new())};
            if !path.extension().is_some_and(|x| x.eq_ignore_ascii_case("sqlite")){
                return Err("Use a .sqlite file".into())
            }
            // Never replace a working database, even if selected in the native dialog.
            let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&path)
                .map_err(|_| "Choose a new, writable .sqlite file")?;
            let result = file.write_all(&bytes).and_then(|_| file.sync_all());
            drop(file);
            if result.is_err(){
                let _ = std::fs::remove_file(&path);
                return Err("Could not write the archive".into())
            }
            return Ok("saved".into())
        }
        "language"=>{
            if !matches!(ctx,"en"|"zh-CN"){return Err("Unsupported language".into())}
            let en=ctx=="en";
            app.state::<Locales>().0.lock().unwrap().insert(role.to_string(),en);
            if role=="manager"{
                if let Some(tray)=app.tray_by_id("center"){
                    tray.set_menu(Some(manager_menu(&app,en).map_err(|e|e.to_string())?)).map_err(|e|e.to_string())?;
                }
            }
        },
        "projectsite"=>{
            let explorer=std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("找不到系统目录")?).join("explorer.exe");
            Command::new(explorer).arg("https://github.com/OpenAstronautics/AITSoftwareCollection").spawn().map_err(|_|"无法打开 GitHub")?;
        }
        "board" => show(&app,"board","{}")?,
        k if tool(k).is_some()=>show(&app,k,ctx)?,
        "discard"=>window.destroy().map_err(|e|e.to_string())?,
        "dirty"|"clean"=>{app.state::<Edits>().lock().unwrap().insert(role.to_string(),cmd=="dirty");},
        "state" => return Ok(window.is_maximized().unwrap_or(false).to_string()),
        "min" => window.minimize().map_err(|e| e.to_string())?,
        "max" => if window.is_maximized().unwrap_or(false) {
            window.unmaximize()
        } else {
            window.maximize()
        }
        .map_err(|e| e.to_string())?,
        "drag" => window.start_dragging().map_err(|e| e.to_string())?,
        "quitmanager"=>app.exit(0),
        "traystatus"=>{if let Some(tray)=app.tray_by_id("center"){
            let label=if english(&app,role){match ctx {"ready"=>"Running","stopped"=>"Stopped",_=>"Connecting"}}else{match ctx {"ready"=>"运行中","stopped"=>"已停止",_=>"检查连接"}};
            tray.set_tooltip(Some(format!("AIT Pulse Server {} · {}",env!("CARGO_PKG_VERSION"),label))).map_err(|e|e.to_string())?;
        }},
        "close" => window.close().map_err(|e| e.to_string())?,
        "monitors" => return Ok(serde_json::Value::Array(window.available_monitors().map_err(|e|e.to_string())?.iter().enumerate().map(|(i,m)|serde_json::json!({"name":m.name(),"no":i,"width":m.size().width,"height":m.size().height})).collect()).to_string()),
        "project"=>{
            let i:usize=ctx.parse().map_err(|_|"无效显示器")?;
            let monitors=window.available_monitors().map_err(|e|e.to_string())?;
            let m=monitors.get(i).ok_or("显示器已断开")?;
            let _=window.set_fullscreen(false);
            let _=window.unmaximize();
            window.set_position(tauri::PhysicalPosition::new(m.position().x+4,m.position().y+4)).map_err(|e|e.to_string())?;
            window.maximize().map_err(|e|e.to_string())?;
        }
        "centerprocess"=>{
            let mut child=CENTER_CHILD.lock().map_err(|_|"中心进程状态无效")?;
            return Ok(match child.as_mut(){
                Some(proc) if proc.id()!=0 => if proc.try_wait().map_err(|e|e.to_string())?.is_none(){"alive"}else{"exited"},
                _=>"unknown",
            }.into());
        }
        "startcenter"=>{
            // The user center belongs to the Windows logon session, not the GUI's lifetime job.
            let exe=std::env::current_exe().map_err(|e|e.to_string())?;
            let home=exe.parent().ok_or("找不到程序目录")?;
            let local=std::env::var_os("LOCALAPPDATA").ok_or("找不到当前用户目录")?;
            let data=std::path::PathBuf::from(local).join("AIT-Pulse/UserServer");
            std::fs::create_dir_all(&data).map_err(|e|e.to_string())?;
            let output=data.join("center.log");
            if output.metadata().is_ok_and(|m|m.len()>4*1024*1024){
                let _=std::fs::rename(&output,data.join("center.log.1"));
            }
            let log=std::fs::OpenOptions::new().append(true).create(true).open(output).map_err(|e|e.to_string())?;
            let mut child=CENTER_CHILD.lock().map_err(|_|"中心进程状态无效")?;
            if let Some(proc)=child.as_mut(){
                if proc.try_wait().map_err(|e| e.to_string())?.is_none(){return Ok("starting".into());}
            }
            let server=Command::new(home.join("runtime/python.exe")).current_dir(home)
                .args(["-I","-B","-X","utf8","server.py","--center","--user-center"])
                .stdin(Stdio::null()).stdout(Stdio::from(log.try_clone().map_err(|e|e.to_string())?))
                .stderr(Stdio::from(log)).creation_flags(0x08000000)
                .spawn().map_err(|e|e.to_string())?;
            *child=Some(server);
        }
        "startup"|"autorun"=>{
            let mut args=std::process::Command::new(std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_default()).join("System32/reg.exe"));
            let key=r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
            let exe=std::env::current_exe().map_err(|e|e.to_string())?;
            args.creation_flags(0x08000000);
            if cmd=="startup" {
                return Ok(args.args(["query",key,"/v","AITPulseBoard"]).output().map_err(|e|e.to_string())?.status.success().to_string());
            }
            if ctx=="yes" {args.args(["add",key,"/v","AITPulseBoard","/t","REG_SZ","/d",&format!("\"{}\"",exe.display()),"/f"]);}
            else {args.args(["delete",key,"/v","AITPulseBoard","/f"]);}
            if !args.output().map_err(|e|e.to_string())?.status.success() {return Err("登录自启设置未写入".into())}
        }
        "present"=>{window.set_fullscreen(true).map_err(|e|e.to_string())?;return Ok("true".into())},
        "windowed"=>window.set_fullscreen(false).map_err(|e|e.to_string())?,
        "full" => {
            let on = !window.is_fullscreen().unwrap_or(false);
            window.set_fullscreen(on).map_err(|e| e.to_string())?;
            return Ok(on.to_string());
        }
        _ => {
            let bytes = if matches!(cmd,"sequencefile"|"profilefile") {
                let limit=if cmd=="sequencefile"{4*1024*1024}else{64*1024};
                if ctx.len()>limit {return Err("交换文件过大".into())}
                let obj:serde_json::Value=serde_json::from_str(ctx).map_err(|_|"无效交换内容")?;
                let format=if cmd=="sequencefile"{"ait.sequence"}else{"ait.profile"};
                if obj["format"]!=format || obj["version"]!=(if cmd=="sequencefile"{1}else{2}) {return Err("不支持的交换格式".into())}
                ctx.as_bytes().to_vec()
            } else {fetch(&app.state::<Server>(), cmd,context.as_deref().unwrap_or(""))?};
            let ext = match cmd {"sequencefile"=>"aitseq","profilefile"=>"aitprofile","backup"=>"json",_=>"xlsx"};
            let file = match cmd {
                "sequencefile" => "测试编排序列",
                "profilefile" => "场景配置",
                "template" => "工作内容空表",
                "list" => "工作内容",
                "result" => "当日执行结果",
                "handover" => "次日交接",
                _ => "完整进度备份",
            };
            let file=if english(&app,role){match cmd{
              "sequencefile"=>"Sequence","profilefile"=>"Profile","template"=>"Task-template","list"=>"Tasks",
              "result"=>"Results","handover"=>"Handover",_=>"Progress"
            }}else{file};
            let name = app.state::<Server>().child.id();
            let dlg = rfd::FileDialog::new()
                .set_parent(&window)
                .add_filter(ext, &[ext])
                .set_file_name(format!("AIT-Pulse-{file}.{ext}"));
            let Some(path) = dlg.save_file() else {
                return Ok("cancel".into());
            };
            if !path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case(ext))
            {
                return Err(format!("请保存为 .{ext} 文件"));
            }
            let tmp = path.with_file_name(format!(".pulse-{name}-{}.tmp", secret()?));
            let mut out = std::fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&tmp)
                .map_err(|_| "所选目录无法写入")?;
            let written = out.write_all(&bytes).and_then(|_| out.sync_all());
            drop(out);
            if written.and_then(|_| std::fs::rename(&tmp, &path)).is_err() {
                let _ = std::fs::remove_file(&tmp);
                return Err("文件保存失败，请关闭占用文件的应用或更换位置".into());
            }
        }
    }
    Ok("ok".into())
}
type Edits=std::sync::Mutex<std::collections::HashMap<String,bool>>;
include!("tray.rs");
static CENTER_CHILD: std::sync::Mutex<Option<Child>> = std::sync::Mutex::new(None);
fn main() {
    if !unique() {
        return;
    }
    let mut trace=startup::Trace::new(product());
    let s=match start(&mut trace) {
        Ok(s)=>s,
        Err(e)=>{
            trace.mark("failed");
            unsafe { MessageBoxW(null_mut(),wide(&e).as_ptr(),wide("AIT Pulse").as_ptr(),MB_ICONERROR); }
            return;
        }
    };
    let result=tauri::Builder::default().setup(move |app|{
 let base=origin(&s);app.manage(Edits::default());app.manage(Locales::default());
 app.add_capability(serde_json::json!({"identifier":"pulse-desktop","windows":["control","board","standalone","manager","boardprefs","settings","task","plan","period","importer","exporter","audit","guide","detail","position","about"],"remote":{"urls":[format!("{}/*",base)]},"permissions":["allow-pulse"]}).to_string())?;
 app.manage(s);if product()=="manager"{tray_setup(app.handle())?;}show(app.handle(),product(),"{}").map_err(std::io::Error::other)?;
 trace.mark("window");
 Ok(())
 }).invoke_handler(tauri::generate_handler![pulse]).on_window_event(|w,ev|{
 if let tauri::WindowEvent::CloseRequested{api,..}=ev{
    if w.label()=="manager" {api.prevent_close();let _=w.hide();return;}
    let edits=w.app_handle().state::<Edits>();
    let dirty={let map=edits.lock().unwrap(); if w.label()==product(){map.values().any(|v|*v)}else{map.get(w.label())==Some(&true)}};
    if dirty {
        let yes=unsafe{MessageBoxW(w.hwnd().unwrap().0,wide(if english(w.app_handle(),w.label()){"Discard unsaved changes and close?"}else{"仍有未保存的内容。放弃更改并关闭？"}).as_ptr(),wide("AIT Pulse").as_ptr(),MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING)};
        if yes!=IDYES {api.prevent_close();}
    }
 }
 if matches!(ev,tauri::WindowEvent::Destroyed){
    w.app_handle().state::<Edits>().lock().unwrap().remove(w.label());
    if w.label()==product(){w.app_handle().exit(0)}
 }
 }).run(tauri::generate_context!());
    if let Err(e) = result {
        unsafe {
            MessageBoxW(
                null_mut(),
                wide(&format!("Startup failed. Check WebView2 and the installation folder.\n启动失败。请检查 WebView2 和安装目录。\n{e}")).as_ptr(),
                wide("AIT Pulse").as_ptr(),
                MB_ICONERROR,
            );
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn roles() {
        for cmd in ["board", "backup", "template", "list", "result", "handover"] {
            assert!(allowed("control", cmd));
            assert!(!allowed("board", cmd))
        }
        assert!(allowed("board", "full"));
        for role in ["task","plan","settings","period","guide","detail","audit","position","importer","exporter","boardprefs"]{
            for a in ["state","min","max","close","drag"]{assert!(allowed(role,a));}
            assert!(!allowed(role,"quitmanager"));
        }
        assert!(allowed("exporter","sequencefile") && allowed("settings","profilefile"));
        for role in ["board","standalone","boardprefs","manager","about","control","task"]{
            assert!(!allowed(role,"sequencefile") && !allowed(role,"profilefile"));
        }
        assert!(!allowed("control", "shell"));
        assert!(!allowed("other", "max"));
        assert!(!allowed("board","task"));assert!(!allowed("task","backup"));
        assert!(allowed("exporter","result"));assert!(allowed("control","settings"));
        assert!(allowed("manager","startcenter") && allowed("manager","centerprocess"));
        for role in ["control","board","standalone","task","settings"]{assert!(!allowed(role,"startcenter") && !allowed(role,"centerprocess"));}
        assert!(!allowed("manager","elevate"));
    }
}
