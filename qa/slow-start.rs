//! Run against the same staged backend and startup reader as the desktop.
#[path = "../host/src/startup.rs"]
mod startup;

use std::{io::Write, process::{Command, Stdio}, time::Instant};
fn main() {
    let app = std::env::current_dir().unwrap().join("app");
    let data = std::env::temp_dir().join(format!("pulse-delay-{}", std::process::id()));
    std::fs::create_dir(&data).unwrap();
    std::env::set_var("LOCALAPPDATA", &data);
    let mut trace = startup::Trace::new("slow-qa");
    let start = Instant::now();
    let mut child = Command::new(app.join("runtime/python.exe"))
        .current_dir(&app).env("PULSE_HOST_PROGRESS", "1")
        .args(["-B","-I","-X","utf8","-c",r#"
import sys,runpy,time
class Delay:
    def find_spec(self,fullname,*args):
        if fullname=='paper':
            time.sleep(26)
        return None
sys.meta_path.insert(0,Delay())
runpy.run_path('server.py',run_name='__main__')
"#, "--desktop","--role","standalone","--no-open","--port","0"])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let mut input = child.stdin.take().unwrap();
    writeln!(input,"{}\n{}", "a".repeat(64), "b".repeat(64)).unwrap();
    drop(input);
    let port = startup::ready(child.stdout.take().unwrap(), &mut trace);
    let elapsed = start.elapsed();
    let _ = child.kill();
    child.wait().unwrap();
    drop(trace);
    println!("{}",std::fs::read_to_string(data.join("AIT-Pulse/Diagnostics/startup-slow-qa.log")).unwrap());
    assert!(elapsed.as_secs() >= 26);
    assert!(port.unwrap() > 0);
    println!("PASS ready after {:.1}s (previous fixed deadline 24s)", elapsed.as_secs_f64());
}
