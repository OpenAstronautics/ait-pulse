"""Real HTTP warm windows, no installed data."""
import http.client as http,json,os,socket,subprocess,sys,tempfile,time,re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

class Client(http.HTTPConnection):
    connects=0
    def connect(self):
        self.connects+=1
        super().connect()
    def get(self,path):
        self.request("GET",path)
        r=self.getresponse()
        b=r.read()
        assert r.status==200 and len(b)==int(r.getheader("Content-Length")),(path,r.status)
        return b,r.getheader("Cache-Control")

def check(port,version):
    host="127.0.0.1"
    def client():return Client(host,port,timeout=10)
    c=client()
    health,cache=c.get("/health")
    assert json.loads(health)["product"]=="AIT-Pulse" and cache=="no-store"
    page,cache=c.get("/task")
    assert cache=="no-store"
    assets=set(p.decode() for p in re.findall(rb'(?:href|src)="(/[^"]+)"',page))
    assert len(assets)>=15
    if version=="0.6.4":
        assert any(p.startswith("/boot.js?build=") for p in assets)
        assert all("immutable" in c.get(p)[1] for p in sorted(assets))
        assert c.get("/app.js")[1]=="no-store" and c.connects==1
    c.close()
    paths=["/task","/control","/board","/health","/app.js","/time.js","/style.css","/control.js"]
    def lane(index):
        c=client()
        t=time.monotonic()
        try:
            for i in range(32):c.get(paths[(i+index)%len(paths)])
            return c.connects,round((time.monotonic()-t)*1000)
        finally:c.close()
    with ThreadPoolExecutor(max_workers=6) as pool:
        timings=list(pool.map(lane,range(6)))
    count=sum(z[0] for z in timings)
    print(json.dumps(dict(version=version,requested=192,connections=count,
                          slowestLaneMs=max(z[1] for z in timings),assets=len(assets))),flush=True)
    if version=="0.6.4":
        assert count==6
        with socket.create_connection((host,port),timeout=4) as s:
            s.sendall(f"GET /health HTTP/1.0\r\nHost: {host}:{port}\r\n\r\n".encode())
            response=s.makefile("rb").read()
            assert response.startswith(b"HTTP/1.0 200 ") and b'"product":"AIT-Pulse"' in response
        with socket.create_connection((host,port),timeout=4) as s:
            s.sendall(f"GET /shared.js HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n".encode())
        c=client()
        assert json.loads(c.get("/health")[0])["product"]=="AIT-Pulse"
        c.close()
        print("PASS pooled HTTP, HTTP/1.0 EOF, asset isolation and recovery",flush=True)

def trial(app):
    with tempfile.TemporaryDirectory(prefix="pulse-loopback-") as tmp:
        proc=subprocess.Popen([sys.executable,"-B","-u",str(app/"server.py"),"--data",tmp,
                               "--no-open","--port","0","--demo"],stdout=subprocess.PIPE,
                              env={**os.environ,"LOCALAPPDATA":tmp,"APPDATA":tmp})
        try:
            hello=proc.stdout.readline()
            check(int(hello.rsplit(b":",1)[-1]),hello.split()[2].decode())
        finally:
            proc.terminate()
            proc.wait(timeout=10)
if __name__=="__main__":
    if len(sys.argv)>1:trial(Path(sys.argv[1]).resolve()/"app")
    trial(Path(__file__).resolve().parents[1]/"app")
