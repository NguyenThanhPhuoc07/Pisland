# Pisland media helper (Windows PowerShell 5.1).
# Reads the "now playing" session from Windows' media transport controls (Spotify preferred),
# prints one JSON object per line on stdout whenever something changes, and accepts
# commands on stdin: toggle | next | prev | seek <seconds> | volume <0..1> | media on|off
# It also reports whether a full-screen app is in front ({type:'env', fullscreen}).
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Send($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
}

# ---------- per-app volume through Core Audio ----------
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace SFAudio {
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

  public static class Shell {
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

  public static class Vol {
    static List<ISimpleAudioVolume> Find(string processName) {
      var result = new List<ISimpleAudioVolume>();
      var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
      IMMDevice dev;
      if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return result;
      Guid iid = typeof(IAudioSessionManager2).GUID;
      object o;
      if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return result;
      var mgr = (IAudioSessionManager2)o;
      IAudioSessionEnumerator sessions;
      if (mgr.GetSessionEnumerator(out sessions) != 0) return result;
      int count;
      sessions.GetCount(out count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 ctl;
        if (sessions.GetSession(i, out ctl) != 0 || ctl == null) continue;
        uint pid;
        ctl.GetProcessId(out pid);
        if (pid == 0) continue;
        try {
          if (string.Equals(Process.GetProcessById((int)pid).ProcessName, processName, StringComparison.OrdinalIgnoreCase))
            result.Add((ISimpleAudioVolume)ctl);
        } catch { }
      }
      return result;
    }

    public static float Get(string processName) {
      try {
        foreach (var v in Find(processName)) { float level; v.GetMasterVolume(out level); return level; }
      } catch { }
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
}
'@

# ---------- WinRT plumbing ----------
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$type) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$task.Wait(5000)
  if (-not $task.IsCompleted) { throw 'timeout' }
  $task.Result
}

try {
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  [void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch {
  $mgr = $null
  Send @{ type = 'unsupported'; message = "$_" }
}

function Get-Session {
  if (-not $mgr) { return $null }
  $sessions = @($mgr.GetSessions())
  $spotify = $sessions | Where-Object { $_.SourceAppUserModelId -match 'spotify' } | Select-Object -First 1
  if ($spotify) { return $spotify }
  return $mgr.GetCurrentSession()
}

function Get-ProcessNameFor($aumid) {
  if ($aumid -match 'spotify') { return 'Spotify' }
  $name = ($aumid -split '!')[-1]
  return ($name -replace '\.exe$', '')
}

function Read-Art($thumb) {
  if (-not $thumb) { return '' }
  try {
    # PowerShell cannot cast the returned stream to its WinRT interfaces, so go through
    # reflection, where the CLR performs the QueryInterface itself.
    $stream = Await ($thumb.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $size = [uint32]([Windows.Storage.Streams.IRandomAccessStream].GetProperty('Size').GetValue($stream))
    if ($size -eq 0 -or $size -gt 4MB) { return '' }
    $type = [Windows.Storage.Streams.IContentTypeProvider].GetProperty('ContentType').GetValue($stream)
    if (-not $type) { $type = 'image/jpeg' }
    $reader = [Windows.Storage.Streams.DataReader].GetConstructor([Type[]]@([Windows.Storage.Streams.IInputStream])).Invoke(@($stream))
    $n = Await ($reader.LoadAsync($size)) ([uint32])
    $bytes = New-Object byte[] $n
    $reader.ReadBytes($bytes)
    $reader.Dispose()
    return "data:$type;base64," + [Convert]::ToBase64String($bytes)
  } catch { return '' }
}

# [Console]::In.ReadLineAsync() is synchronous on .NET Framework; a StreamReader over the
# raw stdin stream reads on the thread pool instead, so polling below never blocks.
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$readTask = $stdin.ReadLineAsync()
$lastJson = ''
$lastTrack = ''
$art = ''
$sentArtKey = ''
$mediaOn = $true
$lastFull = $null
$tick = 0
$volCache = -1

while ($true) {
  # ----- commands -----
  while ($readTask.IsCompleted) {
    $line = $readTask.Result
    if ($null -eq $line) { exit 0 }   # parent closed stdin
    $readTask = $stdin.ReadLineAsync()
    try {
      $parts = $line.Trim() -split '\s+'
      if ($parts[0] -eq 'media') {
        $mediaOn = ($parts[1] -eq 'on')
        $lastJson = ''; $lastTrack = ''; $sentArtKey = ''
        if (-not $mediaOn) { Send @{ type = 'state'; available = $false } }
        continue
      }
      $s = Get-Session
      if ($s) {
        switch ($parts[0]) {
          'toggle' { [void](Await ($s.TryTogglePlayPauseAsync()) ([bool])) }
          'next'   { [void](Await ($s.TrySkipNextAsync()) ([bool])) }
          'prev'   { [void](Await ($s.TrySkipPreviousAsync()) ([bool])) }
          'seek'   { [void](Await ($s.TryChangePlaybackPositionAsync([long]([double]$parts[1] * 10000000))) ([bool])) }
          'volume' {
            $proc = Get-ProcessNameFor $s.SourceAppUserModelId
            if ([SFAudio.Vol]::Set($proc, [float]$parts[1])) { $volCache = [float]$parts[1] }
          }
        }
      }
    } catch { }
    $tick = 0   # refresh right away after a command
  }

  # ----- full-screen apps -----
  try {
    $full = [SFAudio.Shell]::FullScreen()
    if ($full -ne $lastFull) { $lastFull = $full; Send @{ type = 'env'; fullscreen = $full } }
  } catch { }

  if (-not $mediaOn) { Start-Sleep -Milliseconds 400; continue }

  # ----- state -----
  try {
    $s = Get-Session
    if (-not $s) {
      $state = @{ type = 'state'; available = $false }
    } else {
      $props = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $info = $s.GetPlaybackInfo()
      $tl = $s.GetTimelineProperties()
      $trackKey = "$($s.SourceAppUserModelId)|$($props.Title)|$($props.Artist)"
      if ($trackKey -ne $lastTrack) {
        $lastTrack = $trackKey
        $art = Read-Art $props.Thumbnail
        if (-not $art) { Start-Sleep -Milliseconds 600; $art = Read-Art $props.Thumbnail }  # thumbnail often lags the title
      }
      if ($tick % 3 -eq 0) { $volCache = [SFAudio.Vol]::Get((Get-ProcessNameFor $s.SourceAppUserModelId)) }
      $duration = ($tl.EndTime - $tl.StartTime).TotalSeconds
      $state = @{
        type = 'state'
        available = [bool]($props.Title)
        app = $s.SourceAppUserModelId
        isSpotify = [bool]($s.SourceAppUserModelId -match 'spotify')
        title = "$($props.Title)"
        artist = "$($props.Artist)"
        album = "$($props.AlbumTitle)"
        status = "$($info.PlaybackStatus)".ToLower()
        canToggle = [bool]$info.Controls.IsPlayPauseToggleEnabled
        canNext = [bool]$info.Controls.IsNextEnabled
        canPrev = [bool]$info.Controls.IsPreviousEnabled
        canSeek = [bool]$info.Controls.IsPlaybackPositionEnabled
        position = [math]::Round($tl.Position.TotalSeconds, 2)
        duration = [math]::Round([math]::Max(0, $duration), 2)
        volume = [math]::Round($volCache, 3)
        artKey = $trackKey
      }
    }
    # Spotify refreshes LastUpdatedTime every few seconds even while paused, so it is left
    # out of the change check and only attached to what gets sent.
    $json = $state | ConvertTo-Json -Compress
    if ($json -ne $lastJson) {
      $lastJson = $json
      if ($state.available) {
        if ($state.artKey -ne $sentArtKey) { $state.art = $art; $sentArtKey = $state.artKey }
        $state.updatedAt = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      }
      Send $state
    }
  } catch {
    Send @{ type = 'error'; message = "$_" }
    Start-Sleep -Milliseconds 1500
  }
  $tick++
  Start-Sleep -Milliseconds 400
}
