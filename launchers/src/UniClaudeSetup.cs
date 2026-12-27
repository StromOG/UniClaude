// UniClaude Native Setup App (WinForms Dark GUI + CLI mode, C# 5 / .NET 4.x)
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace UniClaudeSetupApp
{
    internal sealed class SetupForm : Form
    {
        private readonly TextBox _keyBox;
        private readonly CheckBox _chkCommands;
        private readonly CheckBox _chkAutostart;
        private readonly CheckBox _chkStartServer;
        private readonly Button _btnInstall;
        private readonly Button _btnOpenAdmin;
        private readonly Button _btnStop;
        private readonly RichTextBox _logBox;
        private readonly Label _statusLabel;
        private readonly string _repoRoot;
        private volatile bool _busy;

        public SetupForm(string repoRoot)
        {
            _repoRoot = repoRoot;
            Text = "Uni-Claude Setup & Launcher";
            Size = new Size(640, 520);
            MinimumSize = new Size(560, 460);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(14, 15, 20);
            ForeColor = Color.FromArgb(236, 238, 245);
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);

            try
            {
                Icon appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (appIcon != null) Icon = appIcon;
            }
            catch { }

            Label title = new Label();
            title.Text = "Uni-Claude Ecosystem Setup";
            title.Font = new Font("Segoe UI Semibold", 15f, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(245, 247, 255);
            title.Location = new Point(22, 16);
            title.AutoSize = true;
            Controls.Add(title);

            Label sub = new Label();
            sub.Text = _repoRoot != null
                ? string.Format("Workspace: {0}", _repoRoot)
                : "Standalone Mode (bootstraps CLI & desktop runtime)";
            sub.ForeColor = Color.FromArgb(156, 163, 180);
            sub.Location = new Point(24, 46);
            sub.Size = new Size(575, 20);
            Controls.Add(sub);

            Label keyLabel = new Label();
            keyLabel.Text = "API Key (optional - auto-detects NVIDIA NIM, Groq, OpenRouter, Claude, OpenAI, Gemini, etc.):";
            keyLabel.ForeColor = Color.FromArgb(205, 210, 224);
            keyLabel.Location = new Point(24, 78);
            keyLabel.Size = new Size(575, 20);
            Controls.Add(keyLabel);

            _keyBox = new TextBox();
            _keyBox.Location = new Point(24, 100);
            _keyBox.Size = new Size(575, 28);
            _keyBox.BackColor = Color.FromArgb(24, 26, 34);
            _keyBox.ForeColor = Color.FromArgb(242, 245, 252);
            _keyBox.BorderStyle = BorderStyle.FixedSingle;
            _keyBox.Font = new Font("Consolas", 10f);
            _keyBox.UseSystemPasswordChar = false;
            Controls.Add(_keyBox);

            _chkCommands = new CheckBox();
            _chkCommands.Text = "Install native /uni-* Claude slash commands & MCP hooks (Claude Code + Desktop)";
            _chkCommands.Checked = true;
            _chkCommands.Location = new Point(24, 138);
            _chkCommands.Size = new Size(575, 22);
            Controls.Add(_chkCommands);

            _chkAutostart = new CheckBox();
            _chkAutostart.Text = "Enable silent background login auto-start (no terminal window required)";
            _chkAutostart.Checked = true;
            _chkAutostart.Location = new Point(24, 164);
            _chkAutostart.Size = new Size(575, 22);
            Controls.Add(_chkAutostart);

            _chkStartServer = new CheckBox();
            _chkStartServer.Text = "Start Uni-Claude proxy & open Admin Web UI (http://127.0.0.1:8082/admin)";
            _chkStartServer.Checked = true;
            _chkStartServer.Location = new Point(24, 190);
            _chkStartServer.Size = new Size(575, 22);
            Controls.Add(_chkStartServer);

            _btnInstall = MakeButton("Install & Setup", 24, 224, 165, Color.FromArgb(16, 185, 129), Color.FromArgb(10, 18, 16));
            _btnInstall.Click += OnInstallClick;
            Controls.Add(_btnInstall);

            _btnOpenAdmin = MakeButton("Start & Open Admin", 198, 224, 165, Color.FromArgb(124, 58, 237), Color.White);
            _btnOpenAdmin.Click += OnOpenAdminClick;
            Controls.Add(_btnOpenAdmin);

            _btnStop = MakeButton("Stop Server", 372, 224, 120, Color.FromArgb(44, 48, 62), Color.FromArgb(232, 236, 244));
            _btnStop.Click += OnStopClick;
            Controls.Add(_btnStop);

            Button btnClose = MakeButton("Close", 500, 224, 99, Color.FromArgb(30, 33, 44), Color.FromArgb(190, 196, 212));
            btnClose.Click += delegate { Close(); };
            Controls.Add(btnClose);

            _statusLabel = new Label();
            _statusLabel.Text = IsPortOpen("127.0.0.1", 8082)
                ? "Status: Proxy & Admin UI running at http://127.0.0.1:8082/admin"
                : "Status: Ready to setup or launch";
            _statusLabel.ForeColor = Color.FromArgb(110, 231, 183);
            _statusLabel.Location = new Point(24, 268);
            _statusLabel.Size = new Size(575, 20);
            Controls.Add(_statusLabel);

            _logBox = new RichTextBox();
            _logBox.Location = new Point(24, 294);
            _logBox.Size = new Size(575, 168);
            _logBox.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
            _logBox.BackColor = Color.FromArgb(18, 20, 27);
            _logBox.ForeColor = Color.FromArgb(214, 220, 232);
            _logBox.BorderStyle = BorderStyle.FixedSingle;
            _logBox.Font = new Font("Consolas", 9f);
            _logBox.ReadOnly = true;
            Controls.Add(_logBox);
        }

        private static Button MakeButton(string text, int x, int y, int width, Color bg, Color fg)
        {
            Button btn = new Button();
            btn.Text = text;
            btn.Location = new Point(x, y);
            btn.Size = new Size(width, 34);
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderSize = 0;
            btn.BackColor = bg;
            btn.ForeColor = fg;
            btn.Font = new Font("Segoe UI Semibold", 9.5f, FontStyle.Bold);
            btn.Cursor = Cursors.Hand;
            return btn;
        }

        private void Log(string line)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action<string>(Log), line);
                return;
            }
            _logBox.AppendText(line + Environment.NewLine);
            _logBox.SelectionStart = _logBox.TextLength;
            _logBox.ScrollToCaret();
        }

        private void SetStatus(string text)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action<string>(SetStatus), text);
                return;
            }
            _statusLabel.Text = text;
        }

        private void SetBusy(bool busy)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action<bool>(SetBusy), busy);
                return;
            }
            _busy = busy;
            _btnInstall.Enabled = !busy;
            _btnOpenAdmin.Enabled = !busy;
            _btnStop.Enabled = !busy;
        }

        private void OnInstallClick(object sender, EventArgs e)
        {
            if (_busy) return;
            string apiKey = _keyBox.Text.Trim();
            bool doCommands = _chkCommands.Checked;
            bool doAuto = _chkAutostart.Checked;
            bool doServe = _chkStartServer.Checked;

            SetBusy(true);
            _logBox.Clear();
            SetStatus("Status: Running setup...");
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    bool ok = RunFullSetup(_repoRoot, apiKey, doCommands, doAuto, doServe, Log);
                    SetStatus(ok
                        ? "Status: Setup complete! Uni-Claude ready."
                        : "Status: Setup encountered errors (check log).");
                }
                catch (Exception ex)
                {
                    Log("ERROR: " + ex.Message);
                    SetStatus("Status: Setup failed.");
                }
                finally
                {
                    SetBusy(false);
                }
            });
        }

        private void OnOpenAdminClick(object sender, EventArgs e)
        {
            if (_busy) return;
            SetBusy(true);
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string uni = FindUniExe(_repoRoot);
                    if (uni == null)
                    {
                        Log("uni.exe not found yet. Click 'Install & Setup' first.");
                        return;
                    }
                    EnsureDaemonRunning(uni, _repoRoot, Log);
                    Process.Start(new ProcessStartInfo("http://127.0.0.1:8082/admin") { UseShellExecute = true });
                    SetStatus("Status: Running at http://127.0.0.1:8082/admin");
                }
                catch (Exception ex)
                {
                    Log("ERROR: " + ex.Message);
                }
                finally
                {
                    SetBusy(false);
                }
            });
        }

        private void OnStopClick(object sender, EventArgs e)
        {
            if (_busy) return;
            SetBusy(true);
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string uni = FindUniExe(_repoRoot);
                    if (uni != null)
                    {
                        RunLogged(uni, "stop", _repoRoot, Log);
                        SetStatus("Status: Server stopped.");
                    }
                }
                finally
                {
                    SetBusy(false);
                }
            });
        }

        public static string FindRepoRoot()
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            for (int i = 0; i < 6 && !string.IsNullOrEmpty(dir); i++)
            {
                if (File.Exists(Path.Combine(dir, "scripts", "setup.ps1")) &&
                    File.Exists(Path.Combine(dir, "pyproject.toml")))
                {
                    return dir;
                }
                DirectoryInfo parent = Directory.GetParent(dir);
                dir = parent != null ? parent.FullName : null;
            }
            return null;
        }

        public static string FindUniExe(string repoRoot)
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string[] candidates = new string[]
            {
                Path.Combine(home, ".local", "bin", "uni.exe"),
                repoRoot != null ? Path.Combine(repoRoot, ".venv", "Scripts", "uni.exe") : null,
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string segment in pathEnv.Split(';'))
            {
                string t = segment.Trim();
                if (t.Length == 0) continue;
                try
                {
                    string p = Path.Combine(t, "uni.exe");
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
            return null;
        }

        private static string FindPowerShell()
        {
            string pwsh = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "PowerShell", "7", "pwsh.exe");
            if (File.Exists(pwsh)) return pwsh;
            return "powershell.exe";
        }

        public static bool IsPortOpen(string host, int port)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect(host, port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(350))) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public static int RunLogged(string fileName, string arguments, string workDir, Action<string> log)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = fileName;
            psi.Arguments = arguments;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir))
            {
                psi.WorkingDirectory = workDir;
            }
            using (Process p = new Process())
            {
                p.StartInfo = psi;
                p.OutputDataReceived += delegate(object s, DataReceivedEventArgs ev)
                {
                    if (!string.IsNullOrEmpty(ev.Data)) log(ev.Data);
                };
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs ev)
                {
                    if (!string.IsNullOrEmpty(ev.Data)) log(ev.Data);
                };
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                p.WaitForExit();
                return p.ExitCode;
            }
        }

        public static void EnsureDaemonRunning(string uniExe, string workDir, Action<string> log)
        {
            if (IsPortOpen("127.0.0.1", 8082))
            {
                log("Uni-Claude server already listening on 127.0.0.1:8082.");
                return;
            }
            log("Starting silent background Uni-Claude daemon...");
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = uniExe;
            psi.Arguments = "serve --no-browser";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir))
            {
                psi.WorkingDirectory = workDir;
            }
            Process.Start(psi);
            for (int i = 0; i < 40; i++)
            {
                if (IsPortOpen("127.0.0.1", 8082))
                {
                    log("Server ready at http://127.0.0.1:8082/admin");
                    return;
                }
                Thread.Sleep(250);
            }
            log("Server launched; waiting for port 8082 timed out.");
        }

        public static bool RunFullSetup(
            string repoRoot,
            string apiKey,
            bool installCommands,
            bool enableAutostart,
            bool startAndOpen,
            Action<string> log
        )
        {
            string ps = FindPowerShell();
            if (repoRoot != null)
            {
                log("==> Syncing workspace environment (.venv)...");
                string setupScript = Path.Combine(repoRoot, "scripts", "setup.ps1");
                int code = RunLogged(
                    ps,
                    string.Format("-NoProfile -ExecutionPolicy Bypass -File \"{0}\"", setupScript),
                    repoRoot,
                    log
                );
                if (code != 0)
                {
                    log(string.Format("setup.ps1 exited with code {0}", code));
                    return false;
                }
                log("==> Installing global editable uni/uc-* commands...");
                string installSnippet = "$env:PATH = \"$env:APPDATA\\Python\\Python313\\Scripts;$env:USERPROFILE\\.local\\bin;$env:PATH\"; $env:SETUPTOOLS_SCM_PRETEND_VERSION = '0.1.0'; uv tool install --editable . --force";
                RunLogged(
                    ps,
                    string.Format("-NoProfile -ExecutionPolicy Bypass -Command \"{0}\"", installSnippet),
                    repoRoot,
                    log
                );
            }
            else
            {
                log("==> Running standalone installer...");
                string remoteSnippet = "irm 'https://raw.githubusercontent.com/StromOG/UniClaude/main/scripts/install.ps1' | iex";
                RunLogged(ps, string.Format("-NoProfile -ExecutionPolicy Bypass -Command \"{0}\"", remoteSnippet), null, log);
            }

            string uniExe = FindUniExe(repoRoot);
            if (uniExe == null)
            {
                log("ERROR: uni.exe could not be located after setup.");
                return false;
            }

            if (!string.IsNullOrEmpty(apiKey))
            {
                log("==> Configuring pasted API key...");
                int kCode = RunLogged(uniExe, string.Format("setup --key \"{0}\"", apiKey.Replace("\"", "")), repoRoot, log);
                if (kCode != 0) log("Note: key auto-detection returned non-zero; configure key in Admin UI if custom provider.");
            }

            if (installCommands)
            {
                log("==> Installing native Claude slash commands & MCP hooks...");
                RunLogged(uniExe, "commands install", repoRoot, log);
            }

            if (enableAutostart)
            {
                log("==> Enabling silent background login auto-start...");
                RunLogged(uniExe, "autostart enable --mode silent", repoRoot, log);
            }

            if (startAndOpen)
            {
                EnsureDaemonRunning(uniExe, repoRoot, log);
                try
                {
                    Process.Start(new ProcessStartInfo("http://127.0.0.1:8082/admin") { UseShellExecute = true });
                }
                catch { }
            }

            log("==> All done.");
            return true;
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string repoRoot = SetupForm.FindRepoRoot();
            bool headless = false;
            string cliKey = "";
            bool installCmds = true;
            bool enableAuto = true;
            bool startServe = true;

            for (int i = 0; i < args.Length; i++)
            {
                string a = (args[i] ?? "").Trim().ToLowerInvariant();
                if (a == "--silent" || a == "--headless") headless = true;
                else if (a == "--no-commands") installCmds = false;
                else if (a == "--no-autostart") enableAuto = false;
                else if (a == "--no-serve") startServe = false;
                else if (a == "--key" && i + 1 < args.Length) { cliKey = args[++i]; headless = true; }
            }

            if (headless)
            {
                bool ok = SetupForm.RunFullSetup(
                    repoRoot,
                    cliKey,
                    installCmds,
                    enableAuto,
                    startServe,
                    delegate(string msg) { Console.WriteLine(msg); }
                );
                return ok ? 0 : 1;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm(repoRoot));
            return 0;
        }
    }
}
