using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using Microsoft.Win32;

[assembly: AssemblyTitle("SWM Rates Portal")]
[assembly: AssemblyProduct("SWM Rates Portal")]

// A Windows GUI executable keeps the browser in front and opens no console.
internal static class PortalLauncher
{
    private const string Key = @"HKEY_CURRENT_USER\Software\Classes\swm-rates";
    private const string LiveServer = "--live-server=";
    private const string Dashboard = "http://127.0.0.1:4317/dist/dashboard/index.html";

    private static int Main(string[] args)
    {
        // VS Code calls this mode directly, before opening a browser. The
        // registered swm-rates protocol still accepts just the fixed URL.
        if (args.Length == 2 && args[0].StartsWith(LiveServer, StringComparison.Ordinal))
        {
            Uri page;
            if (!Uri.TryCreate(args[1], UriKind.Absolute, out page) ||
                (page.Scheme != Uri.UriSchemeHttp && page.Scheme != Uri.UriSchemeHttps))
                return 2;
            if (!IsPortal(page, args[0].Substring(LiveServer.Length)))
                return Browse(page.AbsoluteUri);

            if (StartPortal() != 0)
            {
                System.Windows.Forms.MessageBox.Show(
                    "The local portal could not start. Check the Node.js installation and port 4317.",
                    "SWM Rates Portal", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Error);
                return 1;
            }
            return Browse(Dashboard);
        }
        if (args.Length != 1 || (args[0] != "swm-rates://open/" && args[0] != "swm-rates://open"))
            return 2;
        return StartPortal();
    }

    internal static bool IsPortal(Uri page, string root)
    {
        if (!page.IsLoopback || page.UserInfo.Length != 0 || !root.StartsWith("/") || !root.EndsWith("/"))
            return false;
        string path = Uri.UnescapeDataString(page.AbsolutePath);
        foreach (string file in new[] { "index.html", "dist/index.html", "dist/dashboard/index.html" })
            if (String.Equals(path, root + file, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    private static int Browse(string address)
    {
        try
        {
            Process.Start(new ProcessStartInfo(address) { UseShellExecute = true });
            return 0;
        }
        catch (System.ComponentModel.Win32Exception) { return 1; }
    }

    private static int StartPortal()
    {
        using (var guard = new Mutex(false, @"Local\SWM.Rates.Portal.Launch"))
        {
            try { if (!guard.WaitOne(12000)) return 1; }
            catch (AbandonedMutexException) { /* The previous launcher exited. */ }
            try {
                // All paths come from the installed launcher. Neither a web
                // link nor the Live Server URL can supply a Node argument.
                string node = Registry.GetValue(Key, "NodePath", null) as string;
                string script = Registry.GetValue(Key, "LaunchPath", null) as string;
                if (!File.Exists(node) || !File.Exists(script)) return 1;
                var start = new ProcessStartInfo {
                    FileName = node,
                    Arguments = "\"" + script + "\"",
                    WorkingDirectory = Path.GetDirectoryName(script),
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                using (var process = Process.Start(start))
                    return process.WaitForExit(12000) ? process.ExitCode : 1;
            }
            catch (System.ComponentModel.Win32Exception) { return 1; }
            finally { guard.ReleaseMutex(); }
        }
    }
}
