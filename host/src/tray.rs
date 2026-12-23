
fn open_manager(app:&AppHandle,view:&str) {
    if let Some(w)=app.get_webview_window("manager"){
        let _=w.show(); let _=w.unminimize(); let _=w.set_focus();
        if matches!(view,"summary"|"plans"|"events"|"users"|"backup"){
            let _=w.eval(format!("document.querySelector('[data-view={view}]')?.click()"));
        }
    }
}
fn tray_setup(app:&AppHandle)->tauri::Result<()> {
    use tauri::menu::MenuBuilder;
    use tauri::tray::{TrayIconBuilder,TrayIconEvent,MouseButton,MouseButtonState};
    let menu=MenuBuilder::new(app).text("summary","打开管理端").text("users","身份与终端")
      .text("plans","测试场次").text("backup","备份与恢复").text("events","日志与诊断")
      .separator().text("exit","退出管理端（保留服务）").build()?;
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

