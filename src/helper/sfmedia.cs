// Pisland media helper: a small native replacement for media-helper.ps1 (same protocol).
// Prints one JSON object per line when something changes:
//   {type:'state', available, title, artist, album, art?, status, position, duration, updatedAt, volume, ...}
//   {type:'env', fullscreen}
// Reads commands on stdin: toggle | next | prev | seek <seconds> | volume <0..1> | media on|off
// Built with the C# 5 compiler that ships with .NET Framework (see scripts/build-helper.js).
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace SFMedia {
  // ---------- Core Audio: per-app volume ----------
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo {}

  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
  }

  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
  }

  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr a, int b, out IntPtr c);
    int GetSimpleAudioVolume(IntPtr a, int b, out IntPtr c);
    int GetSessionEnumerator(out IAudioSessionEnumerator e);
  }

  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    int GetCount(out int count);
    int GetSession(int index, out IAudioSessionControl2 session);
  }

  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName(out IntPtr name);
    int SetDisplayName(IntPtr a, IntPtr b);
    int GetIconPath(out IntPtr path);
    int SetIconPath(IntPtr a, IntPtr b);
    int GetGroupingParam(out Guid g);
    int SetGroupingParam(IntPtr a, IntPtr b);
    int RegisterAudioSessionNotification(IntPtr a);
    int UnregisterAudioSessionNotification(IntPtr a);
    int GetSessionIdentifier(out IntPtr id);
    int GetSessionInstanceIdentifier(out IntPtr id);
    int GetProcessId(out uint pid);
    int IsSystemSoundsSession();
    int SetDuckingPreference(bool optOut);
  }

  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid ctx);
    int GetMasterVolume(out float level);
    int SetMute(bool mute, ref Guid ctx);
    int GetMute(out bool mute);
  }

  static class Vol {
    static List<ISimpleAudioVolume> Find(string processName) {
      var result = new List<ISimpleAudioVolume>();
      var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
      IMMDevice dev;
      if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return result;
      Guid iid = typeof(IAudioSessionManager2).GUID;
      object o;
      if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return result;
      IAudioSessionEnumerator sessions;
      if (((IAudioSessionManager2)o).GetSessionEnumerator(out sessions) != 0) return result;
      int count;
      sessions.GetCount(out count);
      if (Environment.GetEnvironmentVariable("SFMEDIA_DEBUG") == "1") Console.Error.WriteLine("sessions: " + count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 ctl;
        if (sessions.GetSession(i, out ctl) != 0 || ctl == null) continue;
        uint pid;
        ctl.GetProcessId(out pid);
        if (pid == 0) continue;
        try {
          using (var p = Process.GetProcessById((int)pid)) {
            if (Environment.GetEnvironmentVariable("SFMEDIA_DEBUG") == "1") Console.Error.WriteLine("pid " + pid + " " + p.ProcessName);
            if (string.Equals(p.ProcessName, processName, StringComparison.OrdinalIgnoreCase)) result.Add((ISimpleAudioVolume)ctl);
          }
        } catch (Exception e) { if (Environment.GetEnvironmentVariable("SFMEDIA_DEBUG") == "1") Console.Error.WriteLine("pid " + pid + " err " + e.Message); }
      }
      return result;
    }

    public static float Get(string processName) {
      try {
        foreach (var v in Find(processName)) { float level; v.GetMasterVolume(out level); return level; }
      } catch (Exception e) { Console.Error.WriteLine("volume: " + e.Message); }
      return -1f;
    }

    public static bool Set(string processName, float level) {
      bool any = false;
      try {
        Guid ctx = Guid.Empty;
        foreach (var v in Find(processName)) { v.SetMasterVolume(Math.Max(0f, Math.Min(1f, level)), ref ctx); any = true; }
      } catch { }
      return any;
    }
  }

  static class Shell {
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

    // Is a full-screen app (game, video, slideshow) in front? Windows' own "busy" flag
    // (SHQueryUserNotificationState = 2) can't be trusted: live wallpapers such as Wallpaper Engine
    // keep it set while you are just on the desktop. So only Direct3D exclusive full screen and
    // presentation mode are taken from it; otherwise the foreground window must cover its whole
    // monitor and not be the desktop, the taskbar or a maximized window.
    public static bool FullScreen() {
      int st;
      if (SHQueryUserNotificationState(out st) == 0 && (st == 3 || st == 4)) return true;
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h) || IsZoomed(h)) return false;
      var cls = new StringBuilder(64);
      GetClassName(h, cls, 64);
      string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return false;
      RECT r;
      if (!GetWindowRect(h, out r)) return false;
      var mi = new MONITORINFO();
      mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
      if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return false;
      return r.L <= mi.rcMonitor.L && r.T <= mi.rcMonitor.T && r.R >= mi.rcMonitor.R && r.B >= mi.rcMonitor.B;
    }
  }

  // ---------- tiny JSON writer ----------
  static class Json {
    public static string Write(List<KeyValuePair<string, object>> obj) {
      var sb = new StringBuilder("{");
      bool first = true;
      foreach (var kv in obj) {
        if (!first) sb.Append(',');
        first = false;
        Str(sb, kv.Key);
        sb.Append(':');
        object v = kv.Value;
        if (v == null) sb.Append("null");
        else if (v is bool) sb.Append((bool)v ? "true" : "false");
        else if (v is string) Str(sb, (string)v);
        else if (v is double) sb.Append(((double)v).ToString("0.###", CultureInfo.InvariantCulture));
        else if (v is float) sb.Append(((float)v).ToString("0.###", CultureInfo.InvariantCulture));
        else if (v is long || v is int) sb.Append(Convert.ToString(v, CultureInfo.InvariantCulture));
        else Str(sb, v.ToString());
      }
      return sb.Append('}').ToString();
    }

    static void Str(StringBuilder sb, string s) {
      sb.Append('"');
      foreach (char c in s) {
        switch (c) {
          case '"': sb.Append("\\\""); break;
          case '\\': sb.Append("\\\\"); break;
          case '\n': sb.Append("\\n"); break;
          case '\r': sb.Append("\\r"); break;
          case '\t': sb.Append("\\t"); break;
          default:
            if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
            else sb.Append(c);
            break;
        }
      }
      sb.Append('"');
    }
  }

  static class Program {
    static GlobalSystemMediaTransportControlsSessionManager mgr;
    static readonly ConcurrentQueue<string> commands = new ConcurrentQueue<string>();
    static volatile bool stdinClosed;
    static TextWriter output;

    // Waits for a WinRT async operation without System.Runtime.WindowsRuntime (whose AsTask
    // needs the SDK-only union Windows.winmd at compile time). Setting Completed on an
    // operation that has already finished fires the handler right away.
    static T Await<T>(IAsyncOperation<T> op) {
      using (var done = new ManualResetEventSlim(false)) {
        op.Completed = (o, status) => done.Set();
        if (!done.Wait(5000)) { op.Cancel(); throw new TimeoutException(); }
        if (op.Status != AsyncStatus.Completed) throw (op.ErrorCode ?? new InvalidOperationException("async " + op.Status));
        return op.GetResults();
      }
    }

    static readonly object sendLock = new object();
    static void Send(List<KeyValuePair<string, object>> obj) {
      string line = Json.Write(obj);
      lock (sendLock) { output.WriteLine(line); output.Flush(); }
    }

    static List<KeyValuePair<string, object>> Obj(params object[] kv) {
      var list = new List<KeyValuePair<string, object>>();
      for (int i = 0; i + 1 < kv.Length; i += 2) list.Add(new KeyValuePair<string, object>((string)kv[i], kv[i + 1]));
      return list;
    }

    static GlobalSystemMediaTransportControlsSession GetSession() {
      if (mgr == null) return null;
      foreach (var s in mgr.GetSessions()) {
        if (s.SourceAppUserModelId != null && s.SourceAppUserModelId.IndexOf("spotify", StringComparison.OrdinalIgnoreCase) >= 0) return s;
      }
      return mgr.GetCurrentSession();
    }

    static string ProcessNameFor(string aumid) {
      if (aumid == null) return "";
      if (aumid.IndexOf("spotify", StringComparison.OrdinalIgnoreCase) >= 0) return "Spotify";
      string name = aumid.Substring(aumid.LastIndexOf('!') + 1);
      return name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name.Substring(0, name.Length - 4) : name;
    }

    static string ReadArt(IRandomAccessStreamReference thumb) {
      if (thumb == null) return "";
      try {
        using (var stream = Await(thumb.OpenReadAsync())) {
          ulong size = stream.Size;
          if (size == 0 || size > 4 * 1024 * 1024) return "";
          string type = string.IsNullOrEmpty(stream.ContentType) ? "image/jpeg" : stream.ContentType;
          using (var reader = new DataReader(stream)) {
            uint n = Await(reader.LoadAsync((uint)size));
            var bytes = new byte[n];
            reader.ReadBytes(bytes);
            return "data:" + type + ";base64," + Convert.ToBase64String(bytes);
          }
        }
      } catch { return ""; }
    }

    static void HandleCommand(string line, ref bool mediaOn, ref string lastJson, ref string lastTrack, ref string sentArtKey, ref float volCache) {
      string[] parts = line.Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
      if (parts.Length == 0) return;
      if (parts[0] == "media") {
        mediaOn = parts.Length > 1 && parts[1] == "on";
        lastJson = ""; lastTrack = ""; sentArtKey = "";
        if (!mediaOn) Send(Obj("type", "state", "available", false));
        return;
      }
      var s = GetSession();
      if (s == null) return;
      switch (parts[0]) {
        case "toggle": Await(s.TryTogglePlayPauseAsync()); break;
        case "next": Await(s.TrySkipNextAsync()); break;
        case "prev": Await(s.TrySkipPreviousAsync()); break;
        case "seek":
          if (parts.Length > 1) {
            double sec = double.Parse(parts[1], CultureInfo.InvariantCulture);
            Await(s.TryChangePlaybackPositionAsync((long)(sec * 10000000)));
          }
          break;
        case "volume":
          if (parts.Length > 1) {
            float v = float.Parse(parts[1], CultureInfo.InvariantCulture);
            if (Vol.Set(ProcessNameFor(s.SourceAppUserModelId), v)) volCache = v;
          }
          break;
      }
    }

    static void Main() {
      output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
      var input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
      var reader = new Thread(() => {
        try { string l; while ((l = input.ReadLine()) != null) commands.Enqueue(l); } catch { }
        stdinClosed = true; // parent went away
      });
      reader.IsBackground = true;
      reader.Start();

      try { mgr = Await(GlobalSystemMediaTransportControlsSessionManager.RequestAsync()); }
      catch (Exception e) { mgr = null; Send(Obj("type", "unsupported", "message", e.Message)); }

      bool mediaOn = true;
      bool? lastFull = null;
      string lastJson = "", lastTrack = "", sentArtKey = "", art = "";
      float volCache = -1f;
      int tick = 0;

      while (!stdinClosed) {
        string cmd;
        while (commands.TryDequeue(out cmd)) {
          try { HandleCommand(cmd, ref mediaOn, ref lastJson, ref lastTrack, ref sentArtKey, ref volCache); } catch { }
          tick = 0;
        }

        try {
          bool full = Shell.FullScreen();
          if (lastFull != full) { lastFull = full; Send(Obj("type", "env", "fullscreen", full)); }
        } catch { }

        if (mediaOn) {
          try {
            var s = GetSession();
            List<KeyValuePair<string, object>> state;
            long updatedAt = 0;
            if (s == null) {
              state = Obj("type", "state", "available", false);
            } else {
              var props = Await(s.TryGetMediaPropertiesAsync());
              var info = s.GetPlaybackInfo();
              var tl = s.GetTimelineProperties();
              string title = props.Title ?? "", artist = props.Artist ?? "";
              string trackKey = s.SourceAppUserModelId + "|" + title + "|" + artist;
              if (trackKey != lastTrack) {
                lastTrack = trackKey;
                art = ReadArt(props.Thumbnail);
                if (art == "") { Thread.Sleep(600); art = ReadArt(props.Thumbnail); } // thumbnail often lags the title
              }
              if (tick % 3 == 0) volCache = Vol.Get(ProcessNameFor(s.SourceAppUserModelId));
              double duration = Math.Max(0, (tl.EndTime - tl.StartTime).TotalSeconds);
              updatedAt = tl.LastUpdatedTime.ToUnixTimeMilliseconds();
              state = Obj(
                "type", "state",
                "available", title.Length > 0,
                "app", s.SourceAppUserModelId ?? "",
                "isSpotify", ProcessNameFor(s.SourceAppUserModelId) == "Spotify",
                "title", title,
                "artist", artist,
                "album", props.AlbumTitle ?? "",
                "status", info.PlaybackStatus.ToString().ToLowerInvariant(),
                "canToggle", info.Controls.IsPlayPauseToggleEnabled,
                "canNext", info.Controls.IsNextEnabled,
                "canPrev", info.Controls.IsPreviousEnabled,
                "canSeek", info.Controls.IsPlaybackPositionEnabled,
                "position", Math.Round(tl.Position.TotalSeconds, 2),
                "duration", Math.Round(duration, 2),
                "volume", (double)Math.Round(volCache, 3),
                "artKey", trackKey);
            }
            // LastUpdatedTime ticks every few seconds even while paused, so it stays out of the
            // change check; album art is only sent once per track.
            string json = Json.Write(state);
            if (json != lastJson) {
              lastJson = json;
              if (s != null && (bool)state[1].Value) {
                if (trackKey(state) != sentArtKey) { state.Add(new KeyValuePair<string, object>("art", art)); sentArtKey = trackKey(state); }
                state.Add(new KeyValuePair<string, object>("updatedAt", updatedAt));
              }
              Send(state);
            }
          } catch (Exception e) {
            Send(Obj("type", "error", "message", e.Message));
            Thread.Sleep(1500);
          }
        }
        tick++;
        Thread.Sleep(400);
      }
    }

    static string trackKey(List<KeyValuePair<string, object>> state) {
      foreach (var kv in state) if (kv.Key == "artKey") return (string)kv.Value;
      return "";
    }
  }
}
