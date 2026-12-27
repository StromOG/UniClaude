// Uni-Claude Native Windows Launcher (C# 5 / .NET 4.x compatible)
// Modes (via EXE name or CLI flag):
//   UniClaude.exe         (--app)     -> Silent daemon + chromeless native app window
//   UniClaude-Silent.exe  (--silent)  -> Pure silent background daemon (zero window)
//   UniClaude-Tray.exe    (--tray)    -> Native Windows system tray + quick popover
//   --popover                         -> Compact floating quick popover window
//   --free-hub                        -> Open Free Hub directly in native app window
//   --stop / --restart                -> Stop or restart background daemon
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;

namespace UniClaudeLaunchers
{
    internal static class LauncherHelpers
    {
        public static string FindRepoRoot()
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            for (int i = 0; i < 6 && !string.IsNullOrEmpty(dir); i++)
            {
                string setupPs1 = Path.Combine(dir, "scripts", "setup.ps1");
                string pyproj = Path.Combine(dir, "pyproject.toml");
                if (File.Exists(setupPs1) && File.Exists(pyproj))
                {
                    return dir;
                }
                DirectoryInfo parent = Directory.GetParent(dir);
                dir = parent != null ? parent.FullName : null;
            }
            return null;
        }

        public static int ReadConfiguredPort()
        {
            int fallback = 8082;
            try
            {
                string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                string envPath = Path.Combine(home, ".uni-claude", ".env");
                if (!File.Exists(envPath)) return fallback;
                foreach (string line in File.ReadAllLines(envPath))
                {
                    string trimmed = (line ?? "").Trim();
                    if (trimmed.StartsWith("PORT=", StringComparison.OrdinalIgnoreCase))
                    {
                        string val = trimmed.Substring(5).Trim().Trim('"', '\'');
                        int parsed;
                        if (int.TryParse(val, out parsed) && parsed >= 1 && parsed <= 65535)
                        {
                            return parsed;
                        }
                    }
                }
            }
            catch { }
            return fallback;
        }

        public static string LauncherLogPath()
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string logDir = Path.Combine(home, ".uni-claude", "logs");
            try { Directory.CreateDirectory(logDir); } catch { }
            return Path.Combine(logDir, "launcher-startup.log");
        }

        public static string ServerLogPath()
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return Path.Combine(home, ".uni-claude", "logs", "server.log");
        }

        public static string FindUniExe(string repoRoot)
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string[] candidates = new string[]
            {
                repoRoot != null ? Path.Combine(repoRoot, ".venv", "Scripts", "uni.exe") : null,
                Path.Combine(home, ".local", "bin", "uni.exe"),
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c))
                {
                    return c;
                }
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string segment in pathEnv.Split(';'))
            {
                string trimmed = segment.Trim();
                if (trimmed.Length == 0) continue;
                try
                {
                    string p = Path.Combine(trimmed, "uni.exe");
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
            return null;
        }

        public static string FindPythonwExe(string uniExe, string repoRoot)
        {
            if (!string.IsNullOrEmpty(repoRoot))
            {
                string venvPyw = Path.Combine(repoRoot, ".venv", "Scripts", "pythonw.exe");
                if (File.Exists(venvPyw)) return venvPyw;
            }
            if (!string.IsNullOrEmpty(uniExe))
            {
                string dir = Path.GetDirectoryName(uniExe);
                if (!string.IsNullOrEmpty(dir))
                {
                    string sibling = Path.Combine(dir, "pythonw.exe");
                    if (File.Exists(sibling)) return sibling;
                }
            }
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string uvPyw = Path.Combine(appData, "uv", "tools", "uni-claude", "Scripts", "pythonw.exe");
            if (File.Exists(uvPyw)) return uvPyw;
            return null;
        }

        public static string FindDefaultBrowserExe()
        {
            try
            {
                using (Microsoft.Win32.RegistryKey uc = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(
                    @"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice"))
                {
                    if (uc != null)
                    {
                        string progId = uc.GetValue("ProgId") as string;
                        if (!string.IsNullOrEmpty(progId))
                        {
                            using (Microsoft.Win32.RegistryKey cmd = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey(
                                progId + @"\shell\open\command"))
                            {
                                if (cmd != null)
                                {
                                    string raw = (cmd.GetValue(null) as string) ?? "";
                                    string exe = raw.StartsWith("\"")
                                        ? raw.Substring(1).Split('"')[0]
                                        : raw.Split(' ')[0];
                                    if (!string.IsNullOrEmpty(exe) && File.Exists(exe)) return exe;
                                }
                            }
                        }
                    }
                }
            }
            catch { }
            return null;
        }

        public static string FindChromiumAppBrowser()
        {
            string defaultExe = FindDefaultBrowserExe();
            if (!string.IsNullOrEmpty(defaultExe))
            {
                string low = defaultExe.ToLowerInvariant();
                if (low.Contains("chrome") || low.Contains("brave") || low.Contains("vivaldi")
                    || low.Contains("opera") || low.Contains("helium") || low.Contains("msedge"))
                {
                    return defaultExe;
                }
            }
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(local, @"imput\Helium\Application\chrome.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(pf86, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(local, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(local, @"Vivaldi\Application\vivaldi.exe"),
                Path.Combine(local, @"Programs\Opera GX\opera.exe"),
                Path.Combine(local, @"Programs\Opera\opera.exe"),
                Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c))
                {
                    return c;
                }
            }
            return null;
        }

        public static bool IsPortListening(string host, int port)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect(host, port, null, null);
                    bool ok = ar.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(200));
                    if (!ok) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool IsServerHealthy(int port)
        {
            if (!IsPortListening("127.0.0.1", port)) return false;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(
                    string.Format("http://127.0.0.1:{0}/health", port)
                );
                req.Method = "GET";
                req.Timeout = 1000;
                req.ReadWriteTimeout = 1000;
                req.Proxy = null;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return (int)resp.StatusCode == 200;
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool WaitForHealth(int port, int maxAttempts, int sleepMs)
        {
            for (int i = 0; i < maxAttempts; i++)
            {
                if (IsServerHealthy(port)) return true;
                Thread.Sleep(sleepMs);
            }
            return false;
        }

        public static void RunDetached(string fileName, string args, string workDir)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = fileName;
            psi.Arguments = args;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir))
            {
                psi.WorkingDirectory = workDir;
            }
            Process.Start(psi);
        }

        public static int RunHiddenSync(string fileName, string args, string workDir)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = fileName;
            psi.Arguments = args;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir))
            {
                psi.WorkingDirectory = workDir;
            }
            using (Process p = Process.Start(psi))
            {
                p.WaitForExit();
                return p.ExitCode;
            }
        }

        public static bool StartDaemonSilent(string uniExe, string repoRoot, int port)
        {
            string logPath = LauncherLogPath();
            try
            {
                File.WriteAllText(
                    logPath,
                    string.Format("[{0:O}] Starting Uni-Claude daemon on port {1}\r\n", DateTime.Now, port)
                );
            }
            catch { }

            string pyw = FindPythonwExe(uniExe, repoRoot);
            if (pyw != null)
            {
                string runnerDir = Path.GetDirectoryName(logPath);
                string runnerPath = Path.Combine(runnerDir, "launcher_daemon.py");
                string escapedLog = logPath.Replace("\\", "\\\\").Replace("'", "\\'");
                string script =
                    "import traceback\r\n" +
                    "try:\r\n" +
                    "    from uni_claude.cli.entrypoints import serve\r\n" +
                    "    serve(['--no-browser', '--auto-started'])\r\n" +
                    "except BaseException:\r\n" +
                    "    with open('" + escapedLog + "', 'a', encoding='utf-8') as f:\r\n" +
                    "        f.write(traceback.format_exc())\r\n" +
                    "    raise\r\n";
                try
                {
                    File.WriteAllText(runnerPath, script);
                    RunDetached(pyw, "\"" + runnerPath + "\"", repoRoot);
                }
                catch
                {
                    RunDetached(
                        pyw,
                        "-c \"from uni_claude.cli.entrypoints import serve; serve(['--no-browser', '--auto-started'])\"",
                        repoRoot
                    );
                }
            }
            else
            {
                RunDetached(uniExe, "serve --no-browser", repoRoot);
            }
            return WaitForHealth(port, 160, 100);
        }

        public static void OpenNativeWindow(string url, int width, int height, string profileName)
        {
            string browser = FindChromiumAppBrowser();
            if (browser == null)
            {
                OpenDefaultBrowser(url);
                return;
            }
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string profileDir = Path.Combine(home, ".uni-claude", profileName);
            try { Directory.CreateDirectory(profileDir); } catch { }
            string args = string.Format(
                "--app=\"{0}\" --window-size={1},{2} --user-data-dir=\"{3}\" --no-first-run --no-default-browser-check --disable-extensions --disable-features=TranslateUI --enable-webgl --ignore-gpu-blocklist",
                url, width, height, profileDir
            );
            try
            {
                RunDetached(browser, args, null);
            }
            catch
            {
                OpenDefaultBrowser(url);
            }
        }

        public static void OpenDefaultBrowser(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }
        public static bool StartWithSplash(string uniExe, string repoRoot, int port)
        {
            Form splash = new Form();
            splash.FormBorderStyle = FormBorderStyle.None;
            splash.StartPosition = FormStartPosition.CenterScreen;
            splash.Size = new System.Drawing.Size(340, 150);
            splash.BackColor = System.Drawing.Color.FromArgb(15, 15, 15);
            splash.TopMost = true;
            splash.ShowInTaskbar = false;
            splash.Opacity = 0.0;

            Label title = new Label();
            title.Text = "UniClaude";
            title.ForeColor = System.Drawing.Color.FromArgb(244, 244, 245);
            title.Font = new System.Drawing.Font("Segoe UI Semibold", 15f);
            title.AutoSize = false;
            title.TextAlign = System.Drawing.ContentAlignment.MiddleCenter;
            title.SetBounds(0, 32, 340, 34);

            Label sub = new Label();
            sub.Text = "Starting local gateway…";
            sub.ForeColor = System.Drawing.Color.FromArgb(161, 161, 170);
            sub.Font = new System.Drawing.Font("Segoe UI", 9.5f);
            sub.AutoSize = false;
            sub.TextAlign = System.Drawing.ContentAlignment.MiddleCenter;
            sub.SetBounds(0, 68, 340, 22);

            Panel track = new Panel();
            track.BackColor = System.Drawing.Color.FromArgb(39, 39, 42);
            track.SetBounds(72, 108, 196, 4);

            Panel bar = new Panel();
            bar.BackColor = System.Drawing.Color.FromArgb(244, 63, 94);
            bar.SetBounds(-68, 0, 72, 4);
            track.Controls.Add(bar);

            splash.Controls.Add(title);
            splash.Controls.Add(sub);
            splash.Controls.Add(track);
            splash.Show();

            bool healthy = false;
            bool done = false;
            Thread worker = new Thread(() =>
            {
                healthy = StartDaemonSilent(uniExe, repoRoot, port);
                done = true;
            });
            worker.IsBackground = true;
            worker.Start();

            int tick = 0;
            while (!done)
            {
                if (splash.Opacity < 0.98) splash.Opacity = Math.Min(1.0, splash.Opacity + 0.14);
                int x = ((tick * 8) % 272) - 72;
                bar.Left = x;
                Application.DoEvents();
                Thread.Sleep(24);
                tick++;
            }

            sub.Text = healthy ? "Ready" : "Startup failed";
            bar.BackColor = healthy
                ? System.Drawing.Color.FromArgb(52, 211, 153)
                : System.Drawing.Color.FromArgb(239, 68, 68);
            bar.SetBounds(0, 0, 196, 4);
            for (int i = 0; i < 6; i++)
            {
                splash.Opacity = Math.Max(0.0, splash.Opacity - 0.18);
                Application.DoEvents();
                Thread.Sleep(20);
            }
            splash.Close();
            splash.Dispose();
            return healthy;
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string exeName = Path.GetFileNameWithoutExtension(Application.ExecutablePath) ?? "";
            string mode = "app";
            if (exeName.IndexOf("Tray", StringComparison.OrdinalIgnoreCase) >= 0) mode = "tray";
            else if (exeName.IndexOf("Silent", StringComparison.OrdinalIgnoreCase) >= 0) mode = "silent";
            else if (exeName.IndexOf("Popover", StringComparison.OrdinalIgnoreCase) >= 0) mode = "popover";

            bool stopMode = false;
            bool restartMode = false;
            bool freeHub = false;

            foreach (string raw in args)
            {
                string a = (raw ?? "").Trim().ToLowerInvariant();
                if (a == "--silent" || a == "--no-browser" || a == "--background") mode = "silent";
                else if (a == "--app" || a == "--studio" || a == "--window") mode = "app";
                else if (a == "--popover") mode = "popover";
                else if (a == "--tray") mode = "tray";
                else if (a == "--free-hub") freeHub = true;
                else if (a == "--stop") stopMode = true;
                else if (a == "--restart") restartMode = true;
            }

            string repoRoot = LauncherHelpers.FindRepoRoot();
            string uniExe = LauncherHelpers.FindUniExe(repoRoot);
            if (uniExe == null)
            {
                string setupExe = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "UniClaude-Setup.exe");
                if (File.Exists(setupExe))
                {
                    DialogResult choice = MessageBox.Show(
                        "Uni-Claude is not set up yet on this machine.\nLaunch UniClaude-Setup.exe now?",
                        "UniClaude",
                        MessageBoxButtons.YesNo,
                        MessageBoxIcon.Information
                    );
                    if (choice == DialogResult.Yes)
                    {
                        Process.Start(setupExe);
                    }
                    return 0;
                }
                MessageBox.Show(
                    "Could not find uni.exe. Run UniClaude-Setup.exe or scripts\\setup.ps1 first.",
                    "UniClaude",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            if (stopMode)
            {
                return LauncherHelpers.RunHiddenSync(uniExe, "stop", repoRoot);
            }

            if (mode == "tray")
            {
                string pyw = LauncherHelpers.FindPythonwExe(uniExe, repoRoot);
                if (pyw != null)
                {
                    LauncherHelpers.RunDetached(
                        pyw,
                        "-c \"from uni_claude.cli.desktop_entrypoint import launch; launch([])\"",
                        repoRoot
                    );
                }
                else
                {
                    string desktopExe = Path.Combine(Path.GetDirectoryName(uniExe), "uc-desktop.exe");
                    if (File.Exists(desktopExe))
                    {
                        LauncherHelpers.RunDetached(desktopExe, "", repoRoot);
                    }
                    else
                    {
                        LauncherHelpers.RunDetached(uniExe, "desktop", repoRoot);
                    }
                }
                return 0;
            }

            int port = LauncherHelpers.ReadConfiguredPort();
            bool healthy = false;
            if (restartMode)
            {
                LauncherHelpers.RunHiddenSync(uniExe, "restart --no-browser", repoRoot);
                healthy = LauncherHelpers.WaitForHealth(port, 160, 100);
            }
            else if (LauncherHelpers.IsServerHealthy(port))
            {
                healthy = true;
            }
            else if (mode == "app" || mode == "popover")
            {
                healthy = LauncherHelpers.StartWithSplash(uniExe, repoRoot, port);
            }
            else
            {
                healthy = LauncherHelpers.StartDaemonSilent(uniExe, repoRoot, port);
            }

            if (!healthy)
            {
                string msg = string.Format(
                    "Uni-Claude could not start on http://127.0.0.1:{0}.\n\nCheck logs:\n  {1}\n  {2}",
                    port,
                    LauncherHelpers.LauncherLogPath(),
                    LauncherHelpers.ServerLogPath()
                );
                if (mode != "silent")
                {
                    MessageBox.Show(msg, "UniClaude", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }

            string targetPath = freeHub ? "/admin/free_hub" : "/admin";
            string targetUrl = string.Format("http://127.0.0.1:{0}{1}", port, targetPath);

            if (mode == "app")
            {
                LauncherHelpers.OpenNativeWindow(targetUrl, 1280, 820, "app-window-profile");
            }
            else if (mode == "popover")
            {
                LauncherHelpers.OpenNativeWindow(
                    string.Format("http://127.0.0.1:{0}/admin/popover", port),
                    390,
                    560,
                    "popover-window-profile"
                );
            }

            return 0;
        }
    }
}
