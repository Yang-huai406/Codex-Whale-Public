using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;

// Deliberately independent of shape sequence: repeated unverified animation
// requests cannot indefinitely postpone containment of a silently bad region.
public sealed class WhaleSurfaceVerificationBudget {
    long startedAt, matchedAt; bool started, matched;
    public void Begin(long now) { startedAt=now; matchedAt=0; started=true; matched=false; }
    public void Observe(long now, bool verified) { if(!started)Begin(now);if(verified){matched=true;matchedAt=now;} }
    public bool Expired(long now) { return started && now-(matched?matchedAt:startedAt)>=1000; }
}

// Integer DIP client sizes are enclosing conversions. At 175%, one DIP of
// quantization can exceed one physical pixel; region equality stays exact.
public static class WhaleSurfaceGeometry {
    public static double Tolerance(uint dpi) { return Math.Ceiling(dpi / 96d); }
    public static bool Matches(int pixels, long dips, uint dpi) {
        if(dpi<96||dpi>768||pixels<1||dips<1||dips>32768)return false;
        float scale=dpi/96f;
        return Math.Abs(pixels-dips*scale)<=Tolerance(dpi);
    }
    public static bool LogicalMatches(bool firstValid,bool secondValid,uint firstDpi,uint secondDpi,long expectedDpi,int width,int height,int secondWidth,int secondHeight,long dipsWidth,long dipsHeight) {
        return firstValid&&secondValid&&firstDpi==secondDpi&&firstDpi==expectedDpi&&
            Matches(width,dipsWidth,firstDpi)&&Matches(height,dipsHeight,firstDpi)&&
            Matches(secondWidth,dipsWidth,firstDpi)&&Matches(secondHeight,dipsHeight,firstDpi);
    }
}

// Position is intentionally absent. A programmatic move must not create a
// new viewport or invalidate an already verified clipping region.
public sealed class WhaleSurfaceViewportRevision {
    string key; long revision;
    public long Observe(string instance, long handle, bool valid, uint dpi, int width, int height) {
        string next=instance+":"+handle+":"+valid+":"+dpi+":"+width+":"+height;
        if(next!=key){key=next;revision++;}
        return revision;
    }
}

// Publish one completed Measure+Sample round. A delayed result from another
// native revision must not accompany a new viewport or grant bounded proof.
public static class WhaleSurfaceSampleBatch {
    static bool Same(Dictionary<string,object> a,string aKey,Dictionary<string,object> b,string bKey) {
        return a.ContainsKey(aKey)&&b.ContainsKey(bKey)&&Convert.ToString(a[aKey])==Convert.ToString(b[bKey]);
    }
    public static Dictionary<string,object> Create(long generation,long heartbeat,Dictionary<string,object> viewport,Dictionary<string,object> report) {
        Dictionary<string,object> v=viewport==null?null:new Dictionary<string,object>(viewport);
        Dictionary<string,object> r=report==null?null:new Dictionary<string,object>(report);
        if(r!=null && (v==null || !Same(r,"instance",v,"instance") || !Same(r,"handle",v,"handle") ||
            !Same(r,"sampledAt",v,"sampledAt") || !Same(r,"observedViewportRevision",v,"revision")))r=null;
        return new Dictionary<string,object>{{"generation",generation},{"heartbeat",heartbeat},{"viewport",v},{"report",r}};
    }
}

// One resident monitor per supervised Electron process. It never reads pixels,
// titles or user content. GetWindowRgn + EqualRgn compare the complete union,
// including holes between islands, rather than its misleading bounding box.
public sealed class WhaleSurfaceGuard : IDisposable {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr h, IntPtr region);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int command);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l, int t, int r, int b);
    [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr result, IntPtr first, IntPtr second, int mode);
    [DllImport("gdi32.dll")] static extern bool EqualRgn(IntPtr first, IntPtr second);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr value);
    readonly Process child; readonly object gate = new object(); readonly Thread worker;
    readonly WhaleSurfaceVerificationBudget verificationBudget=new WhaleSurfaceVerificationBudget();
    readonly WhaleSurfaceViewportRevision viewportRevision=new WhaleSurfaceViewportRevision();
    volatile bool stopping; Dictionary<string, object> expected, report, viewport;
    string overlayInstance="";
    long overlay; long receivedAt; long mismatchAt; long unknownGeometryAt; long revocations; long heartbeat; long generation; bool quarantined;
    public long OverlayHandle { get { lock(gate) return overlay; } }
    public object Report { get { lock(gate) return report == null ? null : new Dictionary<string, object>(report); } }
    public object Viewport { get { lock(gate) return viewport == null ? null : new Dictionary<string, object>(viewport); } }
    public long Heartbeat { get { return Interlocked.Read(ref heartbeat); } }
    public object Snapshot { get { lock(gate)return WhaleSurfaceSampleBatch.Create(generation,heartbeat,viewport,report); } }
    static long Integer(object v) { double n = Convert.ToDouble(v); if (Double.IsNaN(n) || Double.IsInfinity(n) || Math.Truncate(n) != n || Math.Abs(n)>9007199254740991d) throw new ArgumentException(); return (long)n; }
    static long Number(Dictionary<string,object> d,string name) { return Integer(d[name]); }
    static long Milliseconds() { return Stopwatch.GetTimestamp()*1000/Stopwatch.Frequency; }
    bool Owned(IntPtr h) { uint pid; return h != IntPtr.Zero && IsWindow(h) && GetWindowThreadProcessId(h,out pid)!=0 && pid==child.Id; }
    public WhaleSurfaceGuard(Process process) {
        child=process; child.OutputDataReceived+=Output; child.BeginOutputReadLine();
        worker=new Thread(Loop) { IsBackground=true, Name="Whale native surface guard" }; worker.Start();
    }
    void Output(object sender, DataReceivedEventArgs e) {
        if (stopping || String.IsNullOrEmpty(e.Data) || e.Data.Length>20000) return;
        try {
            var d=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(e.Data);
            object value;
            if(d.TryGetValue("overlayHandle",out value)) {
                long h=Int64.Parse(Convert.ToString(value));object declared;
                if(Owned(new IntPtr(h)) && d.TryGetValue("surfaceInstance",out declared)) {
                    var declaredInstance=Convert.ToString(declared);
                    if(declaredInstance.Length>=8&&declaredInstance.Length<=80)lock(gate) {
                        if(overlay!=h||overlayInstance!=declaredInstance){expected=null;report=null;viewport=null;}
                        overlay=h;overlayInstance=declaredInstance;
                    }
                }
            }
            if(!d.TryGetValue("surface",out value))return;
            var s=value as Dictionary<string,object>; if(s==null)return;
            long hwnd=Int64.Parse(Convert.ToString(s["handle"])); if(!Owned(new IntPtr(hwnd)))return;
            var instance=Convert.ToString(s["instance"]); if(instance.Length<8||instance.Length>80)return;
            long epoch=Number(s,"epoch"),seq=Number(s,"sequence"),width=Number(s,"width"),height=Number(s,"height");
            if(epoch<1||seq<1||width<1||height<1||width>32768||height>32768)return;
            long dpi=Number(s,"nativeDpi"),pw=Number(s,"nativePixelWidth"),ph=Number(s,"nativePixelHeight"),vr=Number(s,"viewportRevision");
            if(dpi<96||dpi>768||pw<1||ph<1||pw>262144||ph>262144||vr<1)return;
            var rects=s["rects"] as ArrayList; if(rects==null||rects.Count<1||rects.Count>64)return;
            foreach(var item in rects) { var r=item as Dictionary<string,object>;if(r==null)return;long x=Number(r,"x"),y=Number(r,"y"),w=Number(r,"width"),h=Number(r,"height");if(x<0||y<0||w<1||h<1||x+w>width||y+h>height)return; }
            lock(gate) {
                if(overlay!=hwnd||overlayInstance!=instance)return;
                if(expected!=null && Convert.ToString(expected["instance"])==instance && (epoch<Number(expected,"epoch")||seq<=Number(expected,"sequence")))return;
                // A new animation frame, viewport epoch, or retry is not proof.
                if(expected==null || overlay!=hwnd || Convert.ToString(expected["instance"])!=instance)verificationBudget.Begin(Milliseconds());
                overlay=hwnd;expected=s;receivedAt=Milliseconds();mismatchAt=0;
            }
        } catch { }
    }
    static Dictionary<string,object> UnavailableViewport(long handle,string instance) {
        return new Dictionary<string,object> { {"instance",instance},{"handle",handle.ToString()},{"valid",false},
            {"dpi",0u},{"pixelWidth",0},{"pixelHeight",0},{"sampledAt",DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()} };
    }
    Dictionary<string,object> MeasureViewport(long handle,string instance) {
        var v=UnavailableViewport(handle,instance);
        var hwnd=new IntPtr(handle);if(!Owned(hwnd))return v;
        uint dpi=GetDpiForWindow(hwnd);Rect client;
        v["dpi"]=dpi;
        if(!GetClientRect(hwnd,out client)||dpi!=GetDpiForWindow(hwnd))return v;
        int width=client.right-client.left,height=client.bottom-client.top;
        v["dpi"]=dpi;v["pixelWidth"]=width;v["pixelHeight"]=height;
        v["valid"]=dpi>=96&&dpi<=768&&width>0&&height>0&&width<=262144&&height<=262144;
        return v;
    }
    static bool SameViewport(Dictionary<string,object> a,Dictionary<string,object> b) {
        if(a==null||b==null)return false;
        foreach(var key in new[]{"instance","handle","valid","dpi","pixelWidth","pixelHeight"})if(Convert.ToString(a[key])!=Convert.ToString(b[key]))return false;
        return true;
    }
    Dictionary<string,object> Sample(Dictionary<string,object> s,Dictionary<string,object> native) {
        var answer=new Dictionary<string,object>(); foreach(var key in new[]{"instance","epoch","sequence","handle","width","height","nativeDpi","nativePixelWidth","nativePixelHeight","viewportRevision"})answer[key]=s[key];
        answer["ok"]=false; answer["regionVerified"]=false;answer["logicalVerified"]=false;answer["geometryPending"]=false;answer["reason"]="native-window-unavailable";
        answer["sampledAt"]=native==null?0:native["sampledAt"];answer["observedViewportRevision"]=native==null?0:native["revision"];
        var hwnd=new IntPtr(Int64.Parse(Convert.ToString(s["handle"])));if(!Owned(hwnd))return answer;
        answer["nativeVisible"]=IsWindowVisible(hwnd);
        uint dpi=GetDpiForWindow(hwnd);float scale=dpi/96f;
        if(dpi<96||dpi>768||dpi!=Number(s,"nativeDpi")){answer["reason"]="native-dpi-changed";return answer;}
        bool valid=native!=null&&(bool)native["valid"];
        int pixelWidth=valid?Convert.ToInt32(native["pixelWidth"]):0,pixelHeight=valid?Convert.ToInt32(native["pixelHeight"]):0;
        answer["dpi"]=dpi;answer["pixelWidth"]=pixelWidth;answer["pixelHeight"]=pixelHeight;answer["nativeViewportRevision"]=native==null?0:native["revision"];
        answer["viewportTolerancePx"]=WhaleSurfaceGeometry.Tolerance(dpi);
        answer["expectedPixelWidth"]=Number(s,"width")*scale;answer["expectedPixelHeight"]=Number(s,"height")*scale;
        var actual=CreateRectRgn(0,0,0,0);var wanted=CreateRectRgn(0,0,0,0);
        if(actual==IntPtr.Zero||wanted==IntPtr.Zero){if(actual!=IntPtr.Zero)DeleteObject(actual);if(wanted!=IntPtr.Zero)DeleteObject(wanted);return answer;}
        try {
            int kind=GetWindowRgn(hwnd,actual);answer["regionType"]=kind;
            if(kind<=1){answer["reason"]="native-region-missing";return answer;}
            foreach(Dictionary<string,object> r in (ArrayList)s["rects"]) {
                // Chromium DesktopWindowTreeHostWin uses float multiplication
                // and SkRect::roundOut, not independently rounded x/width.
                int x=(int)Math.Floor(Number(r,"x")*scale),y=(int)Math.Floor(Number(r,"y")*scale);
                int right=(int)Math.Ceiling((Number(r,"x")+Number(r,"width"))*scale),bottom=(int)Math.Ceiling((Number(r,"y")+Number(r,"height"))*scale);
                var part=CreateRectRgn(x,y,right,bottom);if(part==IntPtr.Zero)return answer;
                try { if(CombineRgn(wanted,wanted,part,2)==0)return answer; }finally{DeleteObject(part);}
            }
            bool equal=EqualRgn(actual,wanted);
            // The window can cross DPI/client boundaries while the region is
            // read. Such a mixed sample cannot grant proof for either viewport.
            var second=MeasureViewport(hwnd.ToInt64(),Convert.ToString(s["instance"]));
            if(!Owned(hwnd)||GetDpiForWindow(hwnd)!=dpi){answer["reason"]="native-dpi-changed";return answer;}
            // Region equality remains exact, including disconnected islands and
            // holes. Only raw client quantization/temporary reads may be pending.
            answer["regionVerified"]=equal;
            if(!equal){answer["reason"]="native-region-mismatch";return answer;}
            bool logical=valid&&Convert.ToString(native["handle"])==Convert.ToString(s["handle"])&&
                Convert.ToString(native["instance"])==Convert.ToString(s["instance"])&&
                WhaleSurfaceGeometry.LogicalMatches(valid,(bool)second["valid"],Convert.ToUInt32(native["dpi"]),Convert.ToUInt32(second["dpi"]),Number(s,"nativeDpi"),
                    pixelWidth,pixelHeight,Convert.ToInt32(second["pixelWidth"]),Convert.ToInt32(second["pixelHeight"]),Number(s,"width"),Number(s,"height"));
            answer["logicalVerified"]=logical;
            bool exact=logical&&SameViewport(native,second)&&Convert.ToString(native["handle"])==Convert.ToString(s["handle"])&&
                Convert.ToString(native["instance"])==Convert.ToString(s["instance"])&&Number(native,"revision")==Number(s,"viewportRevision")&&
                pixelWidth==Number(s,"nativePixelWidth")&&pixelHeight==Number(s,"nativePixelHeight")&&
                WhaleSurfaceGeometry.Matches(pixelWidth,Number(s,"width"),dpi)&&WhaleSurfaceGeometry.Matches(pixelHeight,Number(s,"height"),dpi);
            answer["ok"]=exact;answer["geometryPending"]=!exact;
            answer["reason"]=exact?"verified":valid?"native-geometry-pending":"native-geometry-unavailable";
            return answer;
        }finally{DeleteObject(actual);DeleteObject(wanted);}
    }
    void Quarantine(Dictionary<string,object> result) {
        if(!quarantined){quarantined=true;revocations++;}result["revocations"]=revocations;
        result["ok"]=false;result["regionVerified"]=false;result["logicalVerified"]=false;result["geometryPending"]=false;
        // Hiding removes the input surface too. Avoid cross-process style
        // changes: WM_STYLECHANGING can synchronously wait for a hung UI thread.
        var h=new IntPtr(overlay);if(Owned(h))ShowWindowAsync(h,0);
    }
    void Loop() {
        IntPtr previous=IntPtr.Zero;try{previous=SetThreadDpiAwarenessContext(new IntPtr(-4));}catch{}
        try { while(!stopping) {
            Dictionary<string,object> s,native=null;long seen,h;string instance;
            lock(gate){s=expected;seen=receivedAt;h=overlay;instance=overlayInstance;}
            if(h!=0&&instance.Length>0)try {
                native=MeasureViewport(h,instance);
            }catch{native=UnavailableViewport(h,instance);}
            if(native!=null)native["revision"]=viewportRevision.Observe(instance,h,(bool)native["valid"],Convert.ToUInt32(native["dpi"]),Convert.ToInt32(native["pixelWidth"]),Convert.ToInt32(native["pixelHeight"]));
            Dictionary<string,object> completed=null;
            if(s!=null)try {
                var result=Sample(s,native);lock(gate){
                    long now=Milliseconds();bool ok=(bool)result["ok"], logical=(bool)result["logicalVerified"], expired=false;
                    bool bounded=(bool)result["regionVerified"],pending=(bool)result["geometryPending"];
                    if(h==overlay&&instance==overlayInstance&&expected!=null && Convert.ToString(s["instance"])==Convert.ToString(expected["instance"]) && Convert.ToString(s["handle"])==Convert.ToString(expected["handle"])) {
                        verificationBudget.Observe(now,ok||logical);
                        if(verificationBudget.Expired(now)) {
                            var overdue=new Dictionary<string,object>(result);
                            overdue["sampleSequence"]=s["sequence"];overdue["lastFailureReason"]=result["reason"];
                            foreach(var key in new[]{"instance","epoch","sequence","handle","width","height","nativeDpi","nativePixelWidth","nativePixelHeight","viewportRevision"})overdue[key]=expected[key];
                            overdue["ok"]=false;overdue["regionVerified"]=false;overdue["logicalVerified"]=false;overdue["geometryPending"]=false;overdue["reason"]="native-verification-deadline";overdue["nativeVisible"]=IsWindowVisible(new IntPtr(overlay));
                            Quarantine(overdue);
                            result=overdue;
                            expired=true;
                        }
                    }
                    if(!expired && h==overlay&&instance==overlayInstance&&Object.ReferenceEquals(s,expected)) {
                    if(ok){mismatchAt=0;unknownGeometryAt=0;quarantined=false;result["revocations"]=revocations;}
                    else if(pending&&bounded){
                        mismatchAt=0;
                        if(!logical){if(unknownGeometryAt==0)unknownGeometryAt=now;if(now-unknownGeometryAt>=200)Quarantine(result);}
                        else unknownGeometryAt=0;
                    }
                    else {
                        unknownGeometryAt=0;
                        if(mismatchAt==0)mismatchAt=now;
                        // stdout can lag a just-applied animation frame. Require
                        // a stable request before declaring a geometric mismatch.
                        bool missing=Convert.ToString(result["reason"])=="native-region-missing"||Convert.ToString(result["reason"])=="native-dpi-changed"||Convert.ToString(result["reason"])=="native-window-unavailable";
                        if(missing || (now-seen>=100 && now-mismatchAt>=100)) {
                            Quarantine(result);
                        }
                    }
                }
                result["revocations"]=revocations;completed=result;}
            }catch{
                var failure=new Dictionary<string,object>(s);
                failure["reason"]="native-monitor-sample-failed";failure["sampledAt"]=native==null?0:native["sampledAt"];
                failure["observedViewportRevision"]=native==null?0:native["revision"];
                lock(gate)if(h==overlay&&instance==overlayInstance){Quarantine(failure);completed=failure;}
            }
            // Neither a new expected request nor a diagnostics read can split
            // this native measurement and its complete-region comparison.
            lock(gate)if(h==overlay&&instance==overlayInstance){viewport=native;report=completed;heartbeat=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();generation++;}
            Thread.Sleep(25);
        }}finally{if(previous!=IntPtr.Zero)SetThreadDpiAwarenessContext(previous);}
    }
    public void Dispose(){stopping=true;child.OutputDataReceived-=Output;try{child.CancelOutputRead();}catch{}worker.Join(1000);}
}
