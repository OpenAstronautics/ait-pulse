//! Desktop backend bootstrap. No tokens, paths, or task data in timing records.
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream},
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};

pub struct Trace(Instant, Option<File>);
impl Trace {
    pub fn new(role: &str) -> Self {
        let file = std::env::var_os("LOCALAPPDATA").and_then(|base| {
            let dir = Path::new(&base).join("AIT-Pulse").join("Diagnostics");
            std::fs::create_dir_all(&dir).ok()?;
            File::create(dir.join(format!("startup-{role}.log"))).ok()
        });
        Self(Instant::now(), file)
    }
    pub fn mark(&mut self, phase: &str) {
        if let Some(f) = self.1.as_mut() {
            let _ = writeln!(f, "{}ms {phase}", self.0.elapsed().as_millis());
        }
    }
}

// Verify every component before executing Python. Overlap independent reads on
// cold disks while bounding concurrency and memory per process.
pub fn verify(dir: &Path, manifest: &str) -> Result<(), String> {
    let rows: Vec<_> = manifest.lines().collect();
    if rows.is_empty() { return Err("安装清单为空".into()); }
    std::thread::scope(|scope| {
        let mut jobs = Vec::new();
        for part in rows.chunks(rows.len().div_ceil(4)) {
            let worker = std::thread::Builder::new().spawn_scoped(scope, move || {
                for line in part {
                    let (expected, rel) = line.split_once(' ').ok_or("安装清单损坏")?;
                    let bytes = std::fs::read(dir.join(rel)).map_err(|_| format!("缺少组件 {rel}，请重新安装"))?;
                    if format!("{:x}", Sha256::digest(&bytes)) != expected {
                        return Err(format!("组件校验失败 {rel}，请重新安装"));
                    }
                }
                Ok::<_,String>(())
            }).map_err(|_| "无法启动组件校验")?;
            jobs.push(worker);
        }
        for job in jobs { job.join().map_err(|_| "组件校验失败")??; }
        Ok(())
    })
}

const STEPS: [&str; 3] = ["interpreter", "imports", "storage"];
const IDLE: Duration = Duration::from_secs(90);
const TOTAL: Duration = Duration::from_secs(240);
const HEALTH_WAIT: Duration = Duration::from_secs(45);
const HEALTH_IO: Duration = Duration::from_secs(2);

pub fn ready(out: impl Read + Send + 'static, trace: &mut Trace) -> Result<u16, String> {
    let (tx, rx) = mpsc::channel();
    std::thread::Builder::new().spawn(move || {
        let mut reader = BufReader::new(out);
        loop {
            let mut line = String::new();
            let Ok(1..) = reader.by_ref().take(128).read_line(&mut line) else { return };
            let last = line.starts_with("PULSE ");
            if tx.send(line).is_err() { return; }
            if last {
                drop(tx);
                let _ = std::io::copy(&mut reader, &mut std::io::sink());
                return;
            }
        }
    }).map_err(|_| "无法监听本机服务启动")?;
    handshake(trace, IDLE, TOTAL, |budget| rx.recv_timeout(budget))
}

// The port announcement follows bind(), which does not prove that the Python
// server has entered its accept loop. Do not open a WebView until it answers.
pub fn await_health(port: u16, trace: &mut Trace) -> Result<(), String> {
    let deadline = Instant::now() + HEALTH_WAIT;
    loop {
        if health_once(port) {
            trace.mark("health");
            return Ok(());
        }
        if Instant::now() >= deadline {
            trace.mark("health timeout");
            return Err("本机服务没有响应 / Local service did not answer the health check".into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

fn health_once(port: u16) -> bool {
    let address = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, HEALTH_IO) else { return false };
    if stream.set_read_timeout(Some(HEALTH_IO)).is_err()
        || stream.set_write_timeout(Some(HEALTH_IO)).is_err() { return false; }
    let request = format!("GET /health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() { return false; }
    let mut bytes = Vec::new();
    if stream.take(8192).read_to_end(&mut bytes).is_err() { return false; }
    let Some(split) = bytes.windows(4).position(|w| w == b"\r\n\r\n") else { return false };
    let headers = String::from_utf8_lossy(&bytes[..split]);
    (headers.starts_with("HTTP/1.0 200 ") || headers.starts_with("HTTP/1.1 200 "))
        && bytes[split + 4..].windows(21).any(|w| w == b"\"product\":\"AIT-Pulse\"")
}

fn handshake(
    trace: &mut Trace, idle: Duration, total: Duration,
    mut receive: impl FnMut(Duration) -> Result<String, mpsc::RecvTimeoutError>,
) -> Result<u16, String> {
    let start = Instant::now();
    for phase in STEPS.into_iter().chain(["listen"]) {
        let left = total.saturating_sub(start.elapsed()).min(idle);
        let line = if left.is_zero() { Err(mpsc::RecvTimeoutError::Timeout) } else { receive(left) };
        let line = line.map_err(|e| {
            let reason = match e {
                mpsc::RecvTimeoutError::Timeout => "timeout",
                mpsc::RecvTimeoutError::Disconnected => "backend exited",
            };
            trace.mark(&format!("{reason} {phase}"));
            format!("本机服务启动失败 / Startup failed ({phase}, {reason})")
        })?;
        let line = line.trim_end();
        if phase == "listen" {
            let port = line.strip_prefix("PULSE ").and_then(|s| s.parse::<u16>().ok())
                .filter(|&n| n != 0).ok_or("本机数据服务端口无效")?;
            trace.mark(phase);
            return Ok(port);
        }
        if line != format!("PULSE-STAGE {phase}") {
            trace.mark("invalid handshake");
            return Err(format!("本机服务启动应答无效 ({phase})"));
        }
        trace.mark(phase);
    }
    unreachable!()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    fn t() -> Trace { Trace(Instant::now(), None) }
    #[test]
    fn slow_imports_with_progress() {
        let mut seq = ["PULSE-STAGE interpreter", "PULSE-STAGE imports", "PULSE-STAGE storage", "PULSE 50123"].into_iter();
        let p = handshake(&mut t(), IDLE, TOTAL, |budget| {
            assert!(budget >= Duration::from_secs(45));
            Ok(seq.next().unwrap().into())
        });
        assert_eq!(p.unwrap(), 50123);
    }
    #[test]
    fn bounded_and_ordered() {
        assert!(handshake(&mut t(), IDLE, Duration::ZERO, |_| panic!()).unwrap_err().contains("timeout"));
        assert!(handshake(&mut t(), IDLE, TOTAL, |_| Err(mpsc::RecvTimeoutError::Disconnected)).unwrap_err().contains("backend exited"));
        for bad in ["PULSE 1\n", "PULSE-STAGE interpreter\nPULSE-STAGE interpreter\n", "PULSE-STAGE interpreter\nPULSE-STAGE imports\nPULSE-STAGE storage\nPULSE 0\n"] {
            assert!(ready(bad.as_bytes(), &mut t()).is_err());
        }
    }
    #[test]
    fn health_requires_a_real_http_answer() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 256];
            let n = stream.read(&mut request).unwrap();
            assert!(String::from_utf8_lossy(&request[..n]).contains("GET /health HTTP/1.1"));
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 23\r\nConnection: close\r\n\r\n{\"product\":\"AIT-Pulse\"}").unwrap();
        });
        assert!(health_once(port));
        server.join().unwrap();
        assert!(!health_once(port));
    }
}
