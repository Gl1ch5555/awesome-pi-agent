using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.InteropServices;

namespace PiAwesomeSetup;

internal static class Program
{
    private const string ReleaseBaseUrl = "https://github.com/Gl1ch5555/awesome-pi-agent/releases/download/latest";

    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        bool silent = args.Any(a => string.Equals(a, "--silent", StringComparison.OrdinalIgnoreCase) || string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase));
        if (silent)
        {
            RunSilentInstall().GetAwaiter().GetResult();
            return;
        }
        Application.Run(new InstallerForm());
    }

    private static async Task RunSilentInstall()
    {
        await InstallerEngine.InstallAsync((_, _) => { }, CancellationToken.None);
    }
}

internal static class InstallerEngine
{
    private const string ReleaseBaseUrl = "https://github.com/Gl1ch5555/awesome-pi-agent/releases/download/latest";

    public static async Task<string> InstallAsync(Action<int, string> onProgress, CancellationToken ct)
    {
        var arch = RuntimeInformation.OSArchitecture == Architecture.Arm64 ? "arm64" : "x64";
        var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var cliDir = Path.Combine(userProfile, ".pi-awesome", "app");
        var desktopDir = Path.Combine(localAppData, "PiAwesome");
        var binDir = Path.Combine(userProfile, ".local", "bin");

        Directory.CreateDirectory(cliDir);
        Directory.CreateDirectory(desktopDir);
        Directory.CreateDirectory(binDir);

        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("PiAwesomeSetup/1.0");

        // 1. Download & extract CLI
        onProgress(10, $"Downloading pi-windows-{arch}.zip...");
        var cliZip = Path.Combine(Path.GetTempPath(), $"pi-cli-{Guid.NewGuid():N}.zip");
        await DownloadFileAsync(http, $"{ReleaseBaseUrl}/pi-windows-{arch}.zip", cliZip, p => onProgress(10 + (int)(p * 0.35), $"Downloading CLI... {p}%"), ct);

        onProgress(48, "Installing pi-awesome CLI...");
        var cliStage = Path.Combine(Path.GetTempPath(), $"pi-cli-stage-{Guid.NewGuid():N}");
        ZipFile.ExtractToDirectory(cliZip, cliStage, true);
        ReplaceDirectorySafe(cliStage, cliDir);
        try { File.Delete(cliZip); } catch { }

        // 2. Write CLI shims & add to User PATH
        onProgress(55, "Configuring PATH and CLI shims...");
        var cmdShim = Path.Combine(binDir, "pi-awesome.cmd");
        File.WriteAllText(cmdShim, $"@echo off\r\n\"{Path.Combine(cliDir, "pi.exe")}\" %*\r\n");
        var psShim = Path.Combine(binDir, "pi-awesome.ps1");
        File.WriteAllText(psShim, $"& \"{Path.Combine(cliDir, "pi.exe")}\" @args\r\n");
        AddToUserPath(binDir);

        // 3. Download & extract Desktop App
        onProgress(60, $"Downloading pi-desktop-windows-{arch}.zip...");
        var deskZip = Path.Combine(Path.GetTempPath(), $"pi-desktop-{Guid.NewGuid():N}.zip");
        await DownloadFileAsync(http, $"{ReleaseBaseUrl}/pi-desktop-windows-{arch}.zip", deskZip, p => onProgress(60 + (int)(p * 0.30), $"Downloading Desktop App... {p}%"), ct);

        onProgress(92, "Installing Pi Awesome Desktop...");
        ZipFile.ExtractToDirectory(deskZip, desktopDir, true);
        try { File.Delete(deskZip); } catch { }

        var desktopExe = Path.Combine(desktopDir, "PiAwesome.exe");
        try
        {
            var versionJson = await http.GetStringAsync($"{ReleaseBaseUrl}/version.json", ct);
            var installRoot = Path.Combine(userProfile, ".pi-awesome");
            Directory.CreateDirectory(installRoot);
            File.WriteAllText(Path.Combine(installRoot, "version.json"), versionJson);
        }
        catch { }
        onProgress(96, "Creating shortcuts...");
        CreateShortcuts(desktopExe, cmdShim);

        onProgress(100, "Installation complete.");
        return desktopExe;
    }

    private static async Task DownloadFileAsync(HttpClient http, string url, string dest, Action<int> onPct, CancellationToken ct)
    {
        using var resp = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
        resp.EnsureSuccessStatusCode();
        var total = resp.Content.Headers.ContentLength ?? -1L;
        await using var src = await resp.Content.ReadAsStreamAsync(ct);
        await using var dst = File.Create(dest);
        var buf = new byte[65536];
        long readTotal = 0;
        int n;
        int lastPct = -1;
        while ((n = await src.ReadAsync(buf, ct)) > 0)
        {
            await dst.WriteAsync(buf.AsMemory(0, n), ct);
            readTotal += n;
            if (total > 0)
            {
                int pct = (int)(readTotal * 100 / total);
                if (pct != lastPct)
                {
                    lastPct = pct;
                    onPct(pct);
                }
            }
        }
    }

    private static void ReplaceDirectorySafe(string stageDir, string targetDir)
    {
        if (Directory.Exists(targetDir))
        {
            try { Directory.Delete(targetDir, true); } catch { }
        }
        Directory.CreateDirectory(Path.GetDirectoryName(targetDir)!);
        if (!Directory.Exists(targetDir))
        {
            Directory.Move(stageDir, targetDir);
            return;
        }
        foreach (var file in Directory.GetFiles(stageDir, "*", SearchOption.AllDirectories))
        {
            var rel = Path.GetRelativePath(stageDir, file);
            var dst = Path.Combine(targetDir, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
            File.Copy(file, dst, true);
        }
        try { Directory.Delete(stageDir, true); } catch { }
    }

    private static void AddToUserPath(string binDir)
    {
        var current = Environment.GetEnvironmentVariable("PATH", EnvironmentVariableTarget.User) ?? "";
        var parts = current.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        if (!parts.Any(p => string.Equals(p.TrimEnd('\\'), binDir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)))
        {
            var next = string.IsNullOrEmpty(current) ? binDir : $"{current};{binDir}";
            Environment.SetEnvironmentVariable("PATH", next, EnvironmentVariableTarget.User);
        }
    }

    private static void CreateShortcuts(string desktopExe, string cmdShim)
    {
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        var startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Pi Awesome");
        Directory.CreateDirectory(startMenu);

        var targets = new[]
        {
            (Path.Combine(desktop, "Pi Awesome.lnk"), desktopExe, "Pi Awesome Desktop"),
            (Path.Combine(startMenu, "Pi Awesome.lnk"), desktopExe, "Pi Awesome Desktop"),
            (Path.Combine(startMenu, "Pi Awesome Terminal.lnk"), cmdShim, "Pi Awesome CLI"),
        };

        var scriptLines = new List<string> { "$ws = New-Object -ComObject WScript.Shell" };
        foreach (var (lnk, target, desc) in targets)
        {
            if (!File.Exists(target)) continue;
            scriptLines.Add($"$s = $ws.CreateShortcut('{lnk.Replace("'", "''")}'); $s.TargetPath = '{target.Replace("'", "''")}'; $s.Description = '{desc}'; $s.Save()");
        }
        var psi = new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = $"-NoProfile -ExecutionPolicy Bypass -Command \"{string.Join("; ", scriptLines)}\"",
            CreateNoWindow = true,
            UseShellExecute = false,
        };
        using var p = Process.Start(psi);
        p?.WaitForExit(10000);
    }
}

internal sealed class InstallerForm : Form
{
    private readonly Label _title;
    private readonly Label _status;
    private readonly ProgressBar _progress;
    private readonly Button _installBtn;
    private readonly Button _launchBtn;
    private string? _installedDesktopExe;
    private readonly CancellationTokenSource _cts = new();

    public InstallerForm()
    {
        Text = "Pi Awesome — System Installer";
        Width = 480;
        Height = 250;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(24, 24, 27);
        ForeColor = Color.FromArgb(244, 244, 245);

        _title = new Label
        {
            Text = "Pi Awesome System Installer",
            Font = new Font("Segoe UI", 14, FontStyle.Bold),
            Location = new Point(24, 22),
            AutoSize = true,
        };
        _status = new Label
        {
            Text = "Installs pi-awesome CLI, Desktop App, PATH, and shortcuts.",
            ForeColor = Color.FromArgb(161, 161, 170),
            Location = new Point(24, 58),
            Size = new Size(416, 40),
        };
        _progress = new ProgressBar
        {
            Location = new Point(24, 108),
            Size = new Size(416, 20),
            Minimum = 0,
            Maximum = 100,
        };
        _installBtn = new Button
        {
            Text = "Install Pi Awesome",
            Location = new Point(24, 148),
            Size = new Size(180, 36),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(167, 139, 250),
            ForeColor = Color.FromArgb(17, 17, 19),
            Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
        };
        _launchBtn = new Button
        {
            Text = "Launch App",
            Location = new Point(220, 148),
            Size = new Size(120, 36),
            FlatStyle = FlatStyle.Flat,
            Visible = false,
        };

        _installBtn.Click += async (_, _) => await StartInstallAsync();
        _launchBtn.Click += (_, _) =>
        {
            if (!string.IsNullOrEmpty(_installedDesktopExe) && File.Exists(_installedDesktopExe))
            {
                Process.Start(new ProcessStartInfo(_installedDesktopExe) { UseShellExecute = true });
            }
            Close();
        };

        Controls.AddRange(new Control[] { _title, _status, _progress, _installBtn, _launchBtn });
        FormClosing += (_, _) => _cts.Cancel();
    }

    private async Task StartInstallAsync()
    {
        _installBtn.Enabled = false;
        try
        {
            _installedDesktopExe = await InstallerEngine.InstallAsync((pct, msg) =>
            {
                BeginInvoke(() =>
                {
                    _progress.Value = Math.Clamp(pct, 0, 100);
                    _status.Text = msg;
                });
            }, _cts.Token);
            _launchBtn.Visible = true;
            _installBtn.Text = "Installed";
        }
        catch (Exception ex)
        {
            _status.Text = $"Error: {ex.Message}";
            _installBtn.Enabled = true;
        }
    }
}
