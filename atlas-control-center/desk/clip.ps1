# One picture of the screen the person is using: saved as PNG, on the clipboard, and a small note that takes no focus. See clip.js.
$dir = [string]$args[0]; $copy = $args[1] -eq '1'; $sound = $args[2] -eq '1'
try {
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Note : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x08000000 | 0x80 | 0x8 | 0x20; return c; } }
}
public static class Clip {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  static Bitmap b; static Screen s;
  public static string Take(string dir) {
    SetProcessDpiAwarenessContext((IntPtr)(-4)); IntPtr f = GetForegroundWindow(); s = f == IntPtr.Zero ? Screen.PrimaryScreen : Screen.FromHandle(f); Rectangle r = s.Bounds;
    b = new Bitmap(r.Width, r.Height, PixelFormat.Format24bppRgb); using (Graphics g = Graphics.FromImage(b)) g.CopyFromScreen(r.Location, Point.Empty, r.Size);
    string stem = Path.Combine(dir, "Clip " + DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss")), file = stem + ".png"; for (int i = 2; File.Exists(file); i++) file = stem + " (" + i + ").png";
    b.Save(file, ImageFormat.Png); return file;
  }
  public static string Small() {
    int w = Math.Min(1600, b.Width); ImageCodecInfo jpg = Array.Find(ImageCodecInfo.GetImageEncoders(), delegate(ImageCodecInfo c) { return c.MimeType == "image/jpeg"; });
    using (Bitmap t = new Bitmap(b, w, b.Height * w / b.Width)) using (EncoderParameters p = new EncoderParameters(1)) using (MemoryStream m = new MemoryStream()) { p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L); t.Save(m, jpg, p); return Convert.ToBase64String(m.ToArray()); }
  }
  public static bool Copy() { try { Clipboard.SetDataObject(b, true, 5, 100); return true; } catch (Exception) { return false; } }
  public static void Shutter() { // two short clicks, made here so no sound file is needed
    int rate = 22050, n = rate / 5; MemoryStream m = new MemoryStream(); BinaryWriter w = new BinaryWriter(m); Random x = new Random(4);
    w.Write(0x46464952); w.Write(36 + n * 2); w.Write(0x45564157); w.Write(0x20746D66); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(rate); w.Write(rate * 2); w.Write((short)2); w.Write((short)16); w.Write(0x61746164); w.Write(n * 2);
    for (int i = 0; i < n; i++) { double t = (double)i / rate, a = Math.Exp(-t * 90) + (t > 0.09 ? 0.8 * Math.Exp(-(t - 0.09) * 70) : 0); w.Write((short)((x.NextDouble() * 2 - 1) * a * 7000)); }
    m.Position = 0; try { new System.Media.SoundPlayer(m).Play(); } catch (Exception) { }
  }
  public static void Show() {
    Note f = new Note { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, AutoScaleMode = AutoScaleMode.None, BackColor = Color.FromArgb(226, 100, 20), Location = s.WorkingArea.Location };
    float k = Math.Max(1f, GetDpiForWindow(f.Handle) / 96f); int w = (int)(220 * k), h = w * b.Height / b.Width, e = (int)(2 * k), t = (int)(30 * k); Bitmap small = new Bitmap(b, w, h);
    f.Size = new Size(w + 2 * e, h + t + 2 * e); f.Location = new Point(s.WorkingArea.X + (int)(20 * k), s.WorkingArea.Bottom - f.Height - (int)(20 * k));
    f.Paint += delegate(object o, PaintEventArgs p) { p.Graphics.DrawImage(small, e, e, w, h); using (Font n = new Font("Segoe UI", 14 * k, FontStyle.Bold, GraphicsUnit.Pixel)) TextRenderer.DrawText(p.Graphics, "Clipped.", n, new Rectangle(e, h + e, w, t), Color.Black, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter); };
    Timer z = new Timer { Interval = 2200 }; z.Tick += delegate { Application.ExitThread(); }; z.Start(); f.Show(); Application.Run();
  }
}
'@
$file = [Clip]::Take($dir); if ($sound) { [Clip]::Shutter() }
$copied = if ($copy) { [Clip]::Copy() } else { $false }
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
[Console]::Out.WriteLine((@{ file = $file; copied = $copied; small = [Clip]::Small() } | ConvertTo-Json -Compress)); [Console]::Out.Flush()
[Clip]::Show()
} catch { [Console]::Out.WriteLine((@{ error = "Windows gave no picture: " + $_.Exception.GetBaseException().Message } | ConvertTo-Json -Compress)); exit 1 }
