// DevOps quest for Windows: one exe that shows the game in its own window (Microsoft WebView2).
using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Launcher
{
    static string home, web, bin;

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DevOpsQuest");
            // "--check FILE" loads the game, writes what it found to FILE and closes (used to test a build).
            string checkFile = args.Length == 2 && args[0] == "--check" ? Path.GetFullPath(args[1]) : null;
            web = Path.Combine(home, "web");
            bin = Path.Combine(home, "bin");
            Unpack();
            // The WebView2 libraries are inside this exe; load them from where they were unpacked.
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object s, ResolveEventArgs e)
            {
                string dll = Path.Combine(bin, new AssemblyName(e.Name).Name + ".dll");
                return File.Exists(dll) ? Assembly.LoadFrom(dll) : null;
            };
            Show(checkFile);
            return Environment.ExitCode;
        }
        catch (Exception e)
        {
            MessageBox.Show("DevOps quest could not start: " + e.Message, "DevOps quest");
            return 1;
        }
    }

    // Resources named "bin/..." are libraries, everything else is the game.
    static void Unpack()
    {
        Assembly me = Assembly.GetExecutingAssembly();
        foreach (string name in me.GetManifestResourceNames())
        {
            bool library = name.StartsWith("bin/");
            string target = library ? Path.Combine(bin, name.Substring(4)) : Path.Combine(web, name.Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            try
            {
                using (Stream from = me.GetManifestResourceStream(name))
                using (FileStream to = File.Create(target))
                    from.CopyTo(to);
            }
            catch (IOException)
            {
                // Another copy of the game is open and holds the library: keep the one there.
                if (!library || !File.Exists(target)) throw;
            }
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Show(string checkFile)
    {
        Application.EnableVisualStyles();
        CoreWebView2Environment.SetLoaderDllFolderPath(bin);
        var form = new Form { Text = "DevOps quest", ClientSize = new Size(1100, 800), StartPosition = FormStartPosition.CenterScreen,
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), BackColor = Color.FromArgb(12, 20, 29) };
        var view = new WebView2 { Dock = DockStyle.Fill };
        form.Controls.Add(view);
        form.Load += async delegate
        {
            try
            {
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(home, "webview"));
                await view.EnsureCoreWebView2Async(environment);
                view.CoreWebView2.SetVirtualHostNameToFolderMapping("quest.local", web, CoreWebView2HostResourceAccessKind.Allow);
                if (checkFile != null)
                    view.CoreWebView2.NavigationCompleted += async delegate
                    {
                        string found = await view.CoreWebView2.ExecuteScriptAsync("document.title + ' | tools: ' + document.querySelectorAll('.world').length");
                        File.WriteAllText(checkFile, found);
                        form.Close();
                    };
                view.CoreWebView2.Navigate("https://quest.local/index.html");
            }
            catch (Exception e)
            {
                Environment.ExitCode = 1;
                MessageBox.Show("DevOps quest could not open its window: " + e.Message, "DevOps quest");
                form.Close();
            }
        };
        Application.Run(form);
    }
}
