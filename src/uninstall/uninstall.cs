// Removes Pisland from this PC: the installed version, the portable one, or both. A single small
// .exe, compiled by scripts/build-uninstaller.js with the C# compiler that ships with Windows
// (C# 5). Received files are never touched.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace PislandUninstall {
  static class App {
#if TEST
    public const string Name = "PislandTest";
    public const string RunName = "local.pisland.test";
#else
    public const string Name = "Pisland";
    public const string RunName = "local.pisland.app";
#endif
    public const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    public const string ApprovedKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
  }

  class Installed {
    public RegistryHive Hive;
    public RegistryView View;
    public string Key;
    public string Command; // the uninstaller that came with the setup

    public bool StillThere() {
      using (var root = RegistryKey.OpenBaseKey(Hive, View))
      using (var k = root.OpenSubKey(App.UninstallKey + "\\" + Key)) return k != null;
    }
  }

  static class Pisland {
    public static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), App.Name);
    static readonly string Updates = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), App.Name.ToLowerInvariant() + "-updater");

    static string ProductOf(string file) {
      try { return FileVersionInfo.GetVersionInfo(file).ProductName ?? ""; } catch { return ""; }
    }

    /// <summary>Running processes of Pisland and their files. Told by the product name inside the file, not by the file's name.</summary>
    static List<KeyValuePair<Process, string>> Running() {
      var list = new List<KeyValuePair<Process, string>>();
      int me = Process.GetCurrentProcess().Id;
      foreach (var p in Process.GetProcesses()) {
        if (p.Id == me || p.ProcessName.IndexOf(App.Name, StringComparison.OrdinalIgnoreCase) < 0) continue;
        string file;
        try { file = p.MainModule.FileName; } catch { continue; } // another user's
        if (ProductOf(file).Trim() == App.Name) list.Add(new KeyValuePair<Process, string>(p, file));
      }
      return list;
    }

    static bool Inside(string file, string dir) {
      return file.StartsWith(Path.GetFullPath(dir).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
    }

    static string StartupFile() {
      using (var k = Registry.CurrentUser.OpenSubKey(App.RunKey)) {
        var v = k == null ? null : k.GetValue(App.RunName) as string;
        if (string.IsNullOrEmpty(v)) return null;
        v = v.Trim();
        if (!v.StartsWith("\"")) return v;
        int end = v.IndexOf('"', 1);
        return end > 1 ? v.Substring(1, end - 1) : null;
      }
    }

    public static bool HasStartup() { return StartupFile() != null; }

    /// <summary>Portable .exe files: the one that is running and the one that starts with Windows.</summary>
    public static List<string> Portable() {
      var files = Running().Select(r => r.Value).ToList();
      if (StartupFile() != null) files.Add(StartupFile());
      var installDirs = FindInstalled().Select(i => Path.GetDirectoryName(Split(i.Command)[0])).ToList();
      return files.Where(f => File.Exists(f) && ProductOf(f).Trim() == App.Name
          && Path.GetFileName(f).IndexOf("Setup", StringComparison.OrdinalIgnoreCase) < 0
          && !Inside(f, Path.GetTempPath()) // what the portable .exe unpacks; it cleans that up itself
          && !File.Exists(Path.Combine(Path.GetDirectoryName(f), "resources", "app.asar")) // a whole folder, not a single file
          && !installDirs.Any(d => Inside(f, d)))
        .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    public static List<Installed> FindInstalled() {
      var list = new List<Installed>();
      foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
      foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
        using (var root = RegistryKey.OpenBaseKey(hive, view))
        using (var all = root.OpenSubKey(App.UninstallKey)) {
          if (all == null) continue;
          foreach (var name in all.GetSubKeyNames()) {
            using (var k = all.OpenSubKey(name)) {
              var shown = k == null ? null : k.GetValue("DisplayName") as string;
              var command = k == null ? null : k.GetValue("UninstallString") as string;
              if (shown == null || command == null || !(shown == App.Name || shown.StartsWith(App.Name + " "))) continue;
              if (!File.Exists(Split(command)[0])) continue;
              if (list.Any(i => i.Command == command)) continue; // HKCU looks the same in both views
              list.Add(new Installed { Hive = hive, View = view, Key = name, Command = command });
            }
          }
        }
      }
      return list;
    }

    /// <summary>A command line as { file, arguments }.</summary>
    static string[] Split(string command) {
      command = command.Trim();
      if (command.StartsWith("\"")) {
        int end = command.IndexOf('"', 1);
        if (end > 0) return new[] { command.Substring(1, end - 1), command.Substring(end + 1).Trim() };
      }
      int exe = command.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
      return exe < 0 ? new[] { command, "" } : new[] { command.Substring(0, exe + 4), command.Substring(exe + 4).Trim() };
    }

    public static bool HasData() { return Directory.Exists(Data); }

    public static long DataSize() {
      try { return new DirectoryInfo(Data).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length); } catch { return 0; }
    }

    static bool WaitFor(Func<bool> done, int ms) {
      for (var t = Stopwatch.StartNew(); t.ElapsedMilliseconds < ms; Thread.Sleep(200)) if (done()) return true;
      return done();
    }

    public static bool Close() {
      foreach (var r in Running().Where(r => Path.GetFileName(r.Value).Equals(App.Name + ".exe", StringComparison.OrdinalIgnoreCase))) {
        try { r.Key.Kill(); } catch { }
      }
      // the portable .exe waits for the app, deletes what it unpacked and then ends by itself
      if (WaitFor(() => Running().Count == 0, 15000)) return true;
      foreach (var r in Running()) { try { r.Key.Kill(); } catch { } }
      return WaitFor(() => Running().Count == 0, 5000);
    }

    /// <summary>Does the work and returns what went wrong, one line each.</summary>
    public static List<string> Remove(bool data, bool portable) {
      var errors = new List<string>();
      var files = portable ? Portable() : new List<string>(); // looked up while it still runs
      if (!Close()) errors.Add("Không đóng được " + App.Name + ". Hãy thoát ứng dụng rồi chạy lại.");

      foreach (var i in FindInstalled()) {
        try {
          var c = Split(i.Command);
          var start = new ProcessStartInfo(c[0], (c[1] + " /S").Trim()) { UseShellExecute = true };
          if (i.Hive == RegistryHive.LocalMachine) start.Verb = "runas";
          Process.Start(start);
          // it goes on in a copy of itself, so wait for the result rather than the process
          if (!WaitFor(() => !i.StillThere() && !File.Exists(c[0]), 90000)) errors.Add("Trình gỡ của bản cài đặt chưa chạy xong.");
        } catch (Exception e) { errors.Add("Không gỡ được bản cài đặt: " + e.Message); }
      }

      foreach (var key in new[] { App.RunKey, App.ApprovedKey }) {
        try { using (var k = Registry.CurrentUser.OpenSubKey(key, true)) if (k != null) k.DeleteValue(App.RunName, false); }
        catch (Exception e) { errors.Add("Không xoá được mục khởi động cùng Windows: " + e.Message); }
      }

      if (data) {
        foreach (var dir in new[] { Data, Updates }) {
          if (!Directory.Exists(dir)) continue;
          Exception last = null;
          // files can stay locked for a moment after the app has ended
          if (!WaitFor(() => { try { Directory.Delete(dir, true); } catch (Exception e) { last = e; } return !Directory.Exists(dir); }, 8000)) {
            errors.Add("Không xoá hết dữ liệu trong " + dir + (last == null ? "" : ": " + last.Message));
          }
        }
      }
      foreach (var f in files) if (!Trash.Send(f)) errors.Add("Không chuyển được vào Thùng rác: " + f);
      return errors;
    }
  }

  static class Trash {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; public bool aborted; public IntPtr names; public string title; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref Op op);

    public static bool Send(string file) {
      // delete; allow undo, no questions, no progress, no error boxes
      var op = new Op { func = 3, from = file + "\0\0", flags = 0x40 | 0x10 | 0x4 | 0x400 };
      return SHFileOperationW(ref op) == 0 && !File.Exists(file);
    }
  }

  class Window : Form {
    readonly CheckBox data = new CheckBox(), portable = new CheckBox();
    readonly Button go = new Button(), close = new Button();
    readonly Label text = new Label();

    public Window() {
      Text = "Gỡ " + App.Name;
      Font = new Font("Segoe UI", 9.75f);
      AutoScaleMode = AutoScaleMode.Dpi;
      AutoScaleDimensions = new SizeF(96, 96);
      FormBorderStyle = FormBorderStyle.FixedDialog;
      MaximizeBox = MinimizeBox = false;
      StartPosition = FormStartPosition.CenterScreen;
      BackColor = Color.White;
      try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

      var installed = Pisland.FindInstalled().Count > 0;
      var files = Pisland.Portable();
      var hasData = Pisland.HasData();
      var anything = installed || files.Count > 0 || hasData || Pisland.HasStartup();

      var body = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(20, 18, 20, 16), Location = new Point(0, 0) };
      var title = new Label { Text = anything ? "Gỡ " + App.Name + " khỏi máy này?" : "Không thấy " + App.Name + " trên máy này", Font = new Font("Segoe UI Semibold", 13f), AutoSize = true, Margin = new Padding(0, 0, 0, 8) };
      text.AutoSize = true;
      text.MaximumSize = new Size(440, 0);
      text.Margin = new Padding(0, 0, 0, 12);
      text.Text = anything
        ? App.Name + " sẽ được đóng lại" + (installed ? ", gỡ bản cài đặt" : "") + " và không còn khởi động cùng Windows. Các file bạn đã nhận từ điện thoại được giữ nguyên."
        : "Nếu bạn dùng bản portable, chỉ cần xoá file .exe của nó.";
      Option(portable, files.Count > 0, true, "Chuyển file " + App.Name + " vào Thùng rác:\n" + string.Join("\n", files));
      Option(data, hasData, false, string.Format("Xoá cả dữ liệu ({0:0.#} MB), không khôi phục được:\nđiện thoại đã ghép nối, lịch sử, cài đặt, API key và gói dịch", Pisland.DataSize() / 1e6));

      var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, AutoSize = true, MinimumSize = new Size(440, 0), Margin = new Padding(0, 8, 0, 0) };
      foreach (var b in new[] { close, go }) { b.AutoSize = true; b.MinimumSize = new Size(96, 32); b.FlatStyle = FlatStyle.System; }
      close.Text = anything ? "Huỷ" : "Đóng";
      go.Text = "Gỡ";
      go.Visible = anything;
      close.Click += (s, e) => Close();
      go.Click += (s, e) => Start();
      CancelButton = close;
      buttons.Controls.Add(close);
      buttons.Controls.Add(go);
      body.Controls.AddRange(new Control[] { title, text, portable, data, buttons });
      Controls.Add(body);
      AutoSize = true;
      AutoSizeMode = AutoSizeMode.GrowAndShrink;
    }

    static void Option(CheckBox box, bool shown, bool on, string label) {
      box.Visible = shown;
      box.Checked = shown && on;
      box.Text = label;
      box.AutoSize = true;
      box.MaximumSize = new Size(440, 0);
      box.CheckAlign = box.TextAlign = ContentAlignment.TopLeft;
      box.Margin = new Padding(0, 0, 0, 8);
    }

    void Start() {
      bool d = data.Checked, p = portable.Checked;
      go.Enabled = close.Enabled = data.Enabled = portable.Enabled = false;
      text.Text = "Đang gỡ…";
      ControlBox = false;
      var work = new Thread(() => {
        List<string> errors;
        try { errors = Pisland.Remove(d, p); } catch (Exception e) { errors = new List<string> { e.Message }; }
        BeginInvoke((Action)(() => {
          MessageBox.Show(this, errors.Count == 0 ? "Đã gỡ " + App.Name + "." : "Đã gỡ, nhưng còn vài việc chưa xong:\n\n" + string.Join("\n", errors), Text, MessageBoxButtons.OK, errors.Count == 0 ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
          Close();
        }));
      });
      work.IsBackground = true;
      work.Start();
    }
  }

  static class Program {
    // /S removes without a window; /data and /file add the two options of the window.
    [STAThread]
    static int Main(string[] args) {
      Func<string, bool> has = a => args.Any(x => x.Equals(a, StringComparison.OrdinalIgnoreCase));
      if (has("/S")) return Pisland.Remove(has("/data"), has("/file")).Count == 0 ? 0 : 1;
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      Application.Run(new Window());
      return 0;
    }
  }
}
