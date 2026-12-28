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

    private static int Main(string[] args)
    {
        // The link is untrusted. It can only request this one operation and
        // never supplies a command, path, port or argument to Node.
        if (args.Length != 1 || (args[0] != "swm-rates://open/" && args[0] != "swm-rates://open"))
            return 2;

        bool first;
        using (var guard = new Mutex(true, @"Local\SWM.Rates.Portal.Launch", out first))
        {
            if (!first) return 0;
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
            try {
                using (var process = Process.Start(start))
                    return process.WaitForExit(12000) ? process.ExitCode : 1;
            }
            catch (System.ComponentModel.Win32Exception) { return 1; }
        }
    }
}
