
fn open_manager(app:&AppHandle,view:&str) {
    if let Some(w)=app.get_webview_window("manager"){
        let _=w.show(); let _=w.unminimize(); let _=w.set_focus();
        if matches!(view,"summary"|"plans"|"events"|"users"|"backup"){
            let _=w.eval(format!("document.querySelector('[data-view={view}]')?.click()"));
        }
    }
}
fn tray_setup(app:&AppHandle)->tauri::Result<()> {

    use tauri::tray::{TrayIconBuilder,TrayIconEvent,MouseButton,MouseButtonState};
    let menu=manager_menu(app,false)?;
    let mut tray=TrayIconBuilder::with_id("center").menu(&menu).tooltip(concat!("AIT Pulse Server ",env!("CARGO_PKG_VERSION")))
     .show_menu_on_left_click(false)
     .on_menu_event(|app,event|match event.id().as_ref(){
         "exit"=>app.exit(0),id=>open_manager(app,id)
     }).on_tray_icon_event(|tray,event|if matches!(event,TrayIconEvent::Click{button:MouseButton::Left,button_state:MouseButtonState::Up,..}){
        open_manager(tray.app_handle(),"")
     });
    if let Some(icon)=app.default_window_icon(){tray=tray.icon(icon.clone());}
    tray.build(app)?;
    Ok(())
}

fn manager_menu(app:&AppHandle,en:bool)->tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let names = if en {["Open manager","Identities & terminals","Test sessions","Backup & recovery","Logs & diagnostics","Quit manager (keep center running)"]}
                else {["打开管理端","身份与终端","测试场次","备份与恢复","日志与诊断","退出管理端（保留中心）"]};
    tauri::menu::MenuBuilder::new(app).text("summary",names[0]).text("users",names[1])
      .text("plans",names[2]).text("backup",names[3]).text("events",names[4])
      .separator().text("exit",names[5]).build()
}

#[derive(Default)]
struct Locales(std::sync::Mutex<std::collections::HashMap<String,bool>>);
fn english(app:&AppHandle, role:&str)->bool{
    app.state::<Locales>().0.lock().unwrap().get(role).copied().unwrap_or(false)
}
fn window_limits(role:&str,requested:(f64,f64),available:(f64,f64))->(f64,f64,f64,f64){
    let (mw,mh):(f64,f64)=match role{
        "settings"|"boardprefs"|"importer"=>(620.,410.),
        "manager"|"standalone"|"control"|"board"=>(800.,500.),
        "plan"|"task"|"period"|"exporter"=>(510.,370.),
        _=>(410.,300.)
    };
    let w=(available.0*0.96).floor().max(1.);
    let h=(available.1*0.94).floor().max(1.);
    (requested.0.max(mw).min(w),requested.1.max(mh).min(h),mw.min(w),mh.min(h))
}
#[cfg(test)]
#[test]
fn fit_all_windows_to_work_area(){
    for role in ["control","manager","board","settings","task","detail","boardprefs","plan","about"]{
        for (w,h) in [(360.,240.),(1024.,530.),(1280.,720.),(2560.,1440.)]{
            let (x,y,m,n)=window_limits(role,(1260.,780.),(w,h));
            assert!(m<=x && n<=y && x<=w && y<=h);
        }
    }
}
