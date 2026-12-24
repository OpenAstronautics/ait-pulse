using System;
using System.IO;
using System.Diagnostics;
using System.ServiceProcess;
using System.Text;
using System.Threading;
[assembly:System.Reflection.AssemblyVersion("0.4.3.0")]
[assembly:System.Reflection.AssemblyFileVersion("0.4.3.0")]
[assembly:System.Reflection.AssemblyProduct("AIT Pulse Server")]
class PulseService : ServiceBase {
    private readonly string home = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string data = Path.Combine(Environment.GetEnvironmentVariable("ProgramData"),"AIT Pulse Server");
    private Process worker;
    private volatile bool stopping;
    private readonly ManualResetEvent ready = new ManualResetEvent(false);
    private readonly object logLock = new object();
    public PulseService(){ServiceName="AITPulseServer";CanStop=true;CanShutdown=true;AutoLog=true;}
    private void Log(string text){
        lock(logLock){
            try{
                var log=Path.Combine(data,"service.log");
                if(File.Exists(log) && new FileInfo(log).Length>4*1024*1024){
                    File.Copy(log,log+".1",true);File.WriteAllText(log,"");
                }
                File.AppendAllText(log,DateTime.Now.ToString("s")+"  "+text+Environment.NewLine,Encoding.UTF8);
            }catch(IOException){}
        }
    }
    protected override void OnStart(string[] args){
        stopping=false;ready.Reset();Directory.CreateDirectory(data);
        var start = new ProcessStartInfo(Path.Combine(home,@"runtime\python.exe"),"-I -B -X utf8 server.py --center --managed --data \""+data+"\"");
        start.WorkingDirectory=home;start.UseShellExecute=false;start.CreateNoWindow=true;
        start.RedirectStandardInput=true;start.RedirectStandardError=true;start.RedirectStandardOutput=true;
        start.StandardOutputEncoding=Encoding.UTF8;start.StandardErrorEncoding=Encoding.UTF8;
        worker=new Process();worker.StartInfo=start;worker.EnableRaisingEvents=true;
        worker.OutputDataReceived+=(sender,e)=>{if(e.Data==null)return;Log(e.Data);if(e.Data.StartsWith("AIT Pulse 0.4.3"))ready.Set();};
        worker.ErrorDataReceived+=(sender,e)=>{if(e.Data!=null)Log(e.Data);};
        worker.Exited+=(sender,e)=>{if(!stopping){Log("Worker exited unexpectedly.");Environment.Exit(81);}};
        worker.Start();worker.BeginOutputReadLine();worker.BeginErrorReadLine();
        if(!ready.WaitOne(22500)){OnStop();throw new Exception("Pulse worker did not become ready. Check service.log.");}
    }
    protected override void OnStop(){
        stopping=true;
        if(worker!=null&&!worker.HasExited){
            try{worker.StandardInput.WriteLine("stop");worker.StandardInput.Close();}catch(IOException){}
            if(!worker.WaitForExit(9000)){worker.Kill();worker.WaitForExit();}
        }
        Log("Service stopped.");
    }
    protected override void OnShutdown(){OnStop();}
    public static void Main(string[] args){
        var host=new PulseService();
        if(args.Length==1&&args[0]=="--console"){
            host.OnStart(args);Console.WriteLine("READY");Console.ReadLine();host.OnStop();return;
        }
        ServiceBase.Run(host);
    }
}
