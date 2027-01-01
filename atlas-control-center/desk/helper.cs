// Atlas Copilot's hands and eyes on Windows (README 103). C# 5, because Windows PowerShell compiles it.
// It decides nothing: which window or button is allowed is checked in desk/ (JavaScript) before a command gets here. It does refuse
// password fields itself, and it never uses the real mouse or keyboard unless the command says borrow:true.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

namespace AtlasDesk {
  static class N {
    public delegate bool EnumProc(IntPtr h, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int W, H; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] public struct BLEND { public byte Op, Flags, Alpha, Format; }
    [StructLayout(LayoutKind.Sequential)] public struct LASTINPUT { public uint cb; public uint t; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT m; [FieldOffset(0)] public KEYBDINPUT k; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
    [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUT l);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] i, int cb);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c, uint t);
    [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
    [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
    [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("user32.dll")] public static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref POINT p, ref SIZE s, IntPtr src, ref POINT sp, int key, ref BLEND b, int f);
    [DllImport("gdi32.dll")] public static extern int SetStretchBltMode(IntPtr dc, int m);
    [DllImport("gdi32.dll")] public static extern bool StretchBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, int sw, int sh, int op);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr o);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int cb);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint a, bool i, uint pid);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
    [DllImport("advapi32.dll")] public static extern bool GetTokenInformation(IntPtr t, int c, out int v, int cb, out int got);
  }

  // The pointer: a see-through window on top of everything that clicks pass through. It isn't the real mouse.
  class Pointer : Form {
    float x = -1, y = -1; Bitmap pic; string label = "";
    public Pointer() { FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Size = new Size(1, 1); }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x8 | 0x08000000; return c; } } // layered, see-through to clicks, no taskbar, on top, never active
    void Draw(string text) {
      if (pic != null && label == text) return; label = text; if (pic != null) pic.Dispose();
      using (Font f = new Font("Segoe UI", 26, FontStyle.Bold, GraphicsUnit.Pixel)) {
        SizeF m; using (Bitmap t = new Bitmap(1, 1)) using (Graphics g = Graphics.FromImage(t)) m = g.MeasureString(text, f, 900);
        pic = new Bitmap(70 + (int)m.Width + 24, 84 + (int)m.Height, PixelFormat.Format32bppPArgb);
        using (Graphics g = Graphics.FromImage(pic)) {
          g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
          PointF[] a = { new PointF(3, 3), new PointF(3, 54), new PointF(16, 42), new PointF(25, 62), new PointF(34, 58), new PointF(25, 39), new PointF(42, 38) };
          using (Brush b = new SolidBrush(Color.FromArgb(255, 255, 120, 30))) g.FillPolygon(b, a);
          using (Pen p = new Pen(Color.White, 3)) g.DrawPolygon(p, a);
          if (text.Length > 0) { RectangleF r = new RectangleF(44, 58, m.Width + 20, m.Height + 12); using (Brush b = new SolidBrush(Color.FromArgb(235, 24, 20, 18))) g.FillRectangle(b, r); using (Brush b = new SolidBrush(Color.FromArgb(255, 255, 150, 70))) g.DrawString(text, f, b, r.X + 10, r.Y + 6); }
        }
      }
    }
    void Put() {
      IntPtr sc = N.GetDC(IntPtr.Zero), dc = N.CreateCompatibleDC(sc), bm = pic.GetHbitmap(Color.FromArgb(0)), old = N.SelectObject(dc, bm);
      N.POINT at = new N.POINT { X = (int)x, Y = (int)y }, zero = new N.POINT(); N.SIZE s = new N.SIZE { W = pic.Width, H = pic.Height }; N.BLEND b = new N.BLEND { Alpha = 255, Format = 1 };
      N.UpdateLayeredWindow(Handle, sc, ref at, ref s, dc, ref zero, 0, ref b, 2);
      N.SelectObject(dc, old); N.DeleteObject(bm); N.DeleteDC(dc); N.ReleaseDC(IntPtr.Zero, sc);
    }
    public void Glide(int tx, int ty, string text, int ms) {
      Draw(text); if (!Visible) { Rectangle r = Screen.PrimaryScreen.Bounds; if (x < 0) { x = r.X + r.Width / 2; y = r.Y + r.Height / 2; } Show(); N.SetWindowDisplayAffinity(Handle, 0x11); }
      N.SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x13);
      float sx = x, sy = y; Stopwatch w = Stopwatch.StartNew();
      while (w.ElapsedMilliseconds < ms) { double k = (double)w.ElapsedMilliseconds / ms; k = k * k * (3 - 2 * k); x = (float)(sx + (tx - sx) * k); y = (float)(sy + (ty - sy) * k); Put(); Thread.Sleep(12); }
      x = tx; y = ty; Put();
    }
  }
  // A button that can't take the keyboard, so a card never interrupts typing and Enter or Space can never press it.
  class Btn : Control {
    public bool Strong, Armed = true; bool hot; readonly float k;
    public Btn(string t, float s) { k = s; Text = t; SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); SetStyle(ControlStyles.Selectable, false); Cursor = Cursors.Hand; AccessibleName = t; AccessibleRole = AccessibleRole.PushButton; }
    protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { hot = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnPaint(PaintEventArgs e) {
      Color back = Strong ? Color.FromArgb(226, 100, 20) : Color.FromArgb(44, 34, 28), fore = Strong ? Color.Black : Color.FromArgb(236, 227, 218); if (hot && Armed) back = ControlPaint.Light(back, 0.25f); if (!Armed) fore = Color.FromArgb(130, fore);
      e.Graphics.Clear(back); using (Pen p = new Pen(Color.FromArgb(226, 100, 20))) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
      using (Font f = new Font("Segoe UI", 13 * k, FontStyle.Bold, GraphicsUnit.Pixel)) TextRenderer.DrawText(e.Graphics, Text, f, ClientRectangle, fore, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }
  }
  // The two small cards: "Atlas is watching" and "Atlas suggests". On top, out of the taskbar, never active.
  class Card : Form {
    public static Card Watch, Ask; static Point? at; static string askId = "";
    float k = 1; bool on; Label sub; string title = ""; Btn b1, b2; Point grab; bool drag, movable; Panel box; System.Windows.Forms.Timer arm;
    static readonly Color BG = Color.FromArgb(20, 16, 14), INK = Color.FromArgb(236, 227, 218), DIM = Color.FromArgb(178, 160, 146), ORANGE = Color.FromArgb(255, 130, 40);
    Card() { FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; BackColor = BG; DoubleBuffered = true; Location = Screen.PrimaryScreen.WorkingArea.Location; IntPtr h = Handle; k = Math.Max(1f, N.GetDpiForWindow(h) / 96f); }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x80 | 0x8 | 0x08000000; return c; } }
    protected override void WndProc(ref Message m) { if (m.Msg == 0x21) { m.Result = new IntPtr(3); return; } base.WndProc(ref m); } // a click doesn't make it the active window
    int U(double v) { return (int)Math.Round(v * k); }
    Font F(float px, bool bold) { return new Font("Segoe UI", px * k, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel); }
    Label L(string t, Font f, Color c) { return new Label { Text = t, Font = f, ForeColor = c, BackColor = BG, UseMnemonic = false, AutoSize = false }; }
    protected override void OnPaint(PaintEventArgs e) {
      using (Pen p = new Pen(movable && !on ? Color.FromArgb(80, 62, 50) : Color.FromArgb(226, 100, 20), Math.Max(1, U(1)))) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
      if (!movable) return; e.Graphics.SmoothingMode = SmoothingMode.AntiAlias; Rectangle r = new Rectangle(U(14), U(17), U(10), U(10));
      if (on) using (Brush b = new SolidBrush(ORANGE)) e.Graphics.FillEllipse(b, r); else using (Pen p = new Pen(DIM, U(2))) e.Graphics.DrawEllipse(p, r);
      using (Font f = F(14, true)) TextRenderer.DrawText(e.Graphics, title, f, new Rectangle(U(32), U(10), Width - U(32 + 84), U(24)), INK, TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter);
    }
    protected override void OnMouseDown(MouseEventArgs e) { if (movable) { drag = true; grab = e.Location; } }
    protected override void OnMouseMove(MouseEventArgs e) { if (drag) { Location = new Point(Left + e.X - grab.X, Top + e.Y - grab.Y); if (Ask != null) Ask.Place(); } }
    protected override void OnMouseUp(MouseEventArgs e) { if (!drag) return; drag = false; Location = Inside(Location, Size); at = Location; if (Ask != null) Ask.Place(); Helper.Say(new Dictionary<string, object> { { "event", "moved" }, { "x", Left }, { "y", Top } }); }
    static Point Inside(Point p, Size s) { Rectangle r = Screen.FromPoint(p).WorkingArea; return new Point(Math.Max(r.Left, Math.Min(p.X, r.Right - s.Width)), Math.Max(r.Top, Math.Min(p.Y, r.Bottom - s.Height))); }
    void Up() { if (!Visible) Show(); N.SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x13); }
    public void Place() { // the suggestion sits above the watching card, or below it when there is no room
      if (Watch == null) return; Rectangle r = Screen.FromControl(Watch).WorkingArea; int x = Watch.Right - Width, y = Watch.Top - Height - U(8); if (y < r.Top) y = Watch.Bottom + U(8); Location = Inside(new Point(x, y), Size);
    }
    static string G(Dictionary<string, object> d, string n) { object v; return d.TryGetValue(n, out v) && v != null ? v.ToString() : ""; }
    public static void Set(Dictionary<string, object> w, Dictionary<string, object> a, Dictionary<string, object> pos) {
      if (at == null && pos != null) at = new Point(int.Parse(G(pos, "x")), int.Parse(G(pos, "y")));
      if (w == null) { if (Watch != null) { Watch.Close(); Watch = null; } }
      else {
        if (Watch == null) {
          Card c = new Card { movable = true }; c.Text = "Atlas watching"; c.Size = new Size(c.U(310), c.U(64)); c.sub = c.L("", c.F(12, false), DIM); c.sub.AutoEllipsis = true; c.sub.SetBounds(c.U(32), c.U(35), c.U(194), c.U(20)); c.Controls.Add(c.sub);
          c.sub.MouseDown += delegate(object s, MouseEventArgs e) { c.OnMouseDown(new MouseEventArgs(e.Button, 1, e.X + c.sub.Left, e.Y + c.sub.Top, 0)); }; c.sub.MouseMove += delegate(object s, MouseEventArgs e) { c.OnMouseMove(new MouseEventArgs(e.Button, 1, e.X + c.sub.Left, e.Y + c.sub.Top, 0)); }; c.sub.MouseUp += delegate(object s, MouseEventArgs e) { c.OnMouseUp(e); };
          c.b1 = new Btn("Stop", c.k); c.b1.SetBounds(c.Width - c.U(76), c.U(16), c.U(64), c.U(32)); c.b1.Click += delegate { Helper.Say(new Dictionary<string, object> { { "event", "watch" } }); }; c.Controls.Add(c.b1);
          Rectangle r = Screen.PrimaryScreen.WorkingArea; c.Location = Inside(at ?? new Point(r.Right - c.Width - c.U(16), r.Bottom - c.Height - c.U(16)), c.Size); Watch = c;
        }
        Watch.title = G(w, "title"); Watch.on = G(w, "on") == "True"; Watch.sub.Text = G(w, "sub"); if (Watch.b1.Text != G(w, "btn")) { Watch.b1.Text = Watch.b1.AccessibleName = G(w, "btn"); Watch.b1.Strong = Watch.b1.Text == "Start"; Watch.b1.Invalidate(); } Watch.AccessibleName = Watch.title + ". " + Watch.sub.Text; Watch.Invalidate(); Watch.Up();
      }
      if (a == null) { if (Ask != null) { Ask.Close(); Ask = null; askId = ""; } }
      else if (askId != G(a, "id")) {
        if (Ask != null) Ask.Close(); Card c = new Card(); string id = askId = G(a, "id"); int pad = c.U(16), wide = c.U(400), inner = wide - 2 * pad, y = c.U(12); c.Text = G(a, "top");
        TextFormatFlags tf = TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl; Font h1 = c.F(12, true), h2 = c.F(15, true), h3 = c.F(13, false); string body = G(a, "body").Replace("\r", "").Replace("\n", "\r\n");
        Label t = c.L(G(a, "top").ToUpperInvariant(), h1, ORANGE); t.SetBounds(pad, y, inner, c.U(18)); y += c.U(22);
        Label h = c.L(G(a, "head"), h2, INK); int hh = TextRenderer.MeasureText(h.Text, h2, new Size(inner, 0), tf).Height + c.U(4); hh = Math.Min(hh, c.U(130)); h.SetBounds(pad, y, inner, hh); y += hh + c.U(6);
        int bar = SystemInformation.VerticalScrollBarWidth + c.U(6), full = TextRenderer.MeasureText(body, h3, new Size(inner - bar, 0), tf).Height + c.U(14), max = Math.Max(c.U(120), Math.Min(c.U(340), Screen.PrimaryScreen.WorkingArea.Height - c.U(330)));
        c.box = new Panel { AutoScroll = true, BackColor = BG }; c.box.SetBounds(pad, y, inner, Math.Min(full, max)); Label b = c.L(body, h3, Color.FromArgb(214, 200, 188)); b.SetBounds(0, 0, inner - bar, full); c.box.Controls.Add(b); y += c.box.Height + c.U(10);
        c.b1 = new Btn(G(a, "yes"), c.k) { Strong = true, Armed = false }; c.b2 = new Btn(G(a, "no"), c.k) { Armed = false }; int bw = (inner - c.U(10)) / 2; c.b1.SetBounds(pad, y, bw, c.U(36)); c.b2.SetBounds(pad + bw + c.U(10), y, bw, c.U(36)); y += c.U(36 + 14);
        EventHandler press = delegate(object s, EventArgs e) { if (!((Btn)s).Armed) return; c.b1.Armed = c.b2.Armed = false; Helper.Say(new Dictionary<string, object> { { "event", "answer" }, { "of", id }, { "yes", s == c.b1 } }); };
        c.b1.Click += press; c.b2.Click += press; c.Controls.AddRange(new Control[] { t, h, c.box, c.b1, c.b2 }); c.Size = new Size(wide, y); c.AccessibleName = G(a, "top") + ": " + G(a, "head"); Ask = c; c.Place(); c.Up();
        c.arm = new System.Windows.Forms.Timer { Interval = 900 }; c.arm.Tick += delegate { c.arm.Stop(); c.b1.Armed = c.b2.Armed = true; c.b1.Invalidate(); c.b2.Invalidate(); }; c.arm.Start(); // a click that was on its way to something else doesn't count
      }
    }
    // While the real mouse is borrowed, a card must not be under it.
    public static List<Card> Away(int x, int y) { List<Card> l = new List<Card>(); foreach (Card c in new Card[] { Watch, Ask }) if (c != null && c.Visible && c.Bounds.Contains(x, y)) { c.Hide(); l.Add(c); } return l; }
    public static void Back(List<Card> l) { foreach (Card c in l) if (c == Watch || c == Ask) c.Up(); }
  }
  // "Ask Atlas": the one card that does take the keyboard, because the person called it. It gives it back when it closes.
  class AskBox : Form {
    static AskBox box; static IntPtr was; static string draft = ""; readonly TextBox t; readonly float k;
    int U(double v) { return (int)Math.Round(v * k); }
    AskBox() {
      Color bg = Color.FromArgb(20, 16, 14); Text = "Ask Atlas"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; BackColor = bg; KeyPreview = true;
      Rectangle r = Screen.FromPoint(Cursor.Position).WorkingArea; Location = r.Location; IntPtr h = Handle; k = Math.Max(1f, N.GetDpiForWindow(h) / 96f); int pad = U(16), wide = U(480), inner = wide - 2 * pad;
      Label top = new Label { Text = "ASK ATLAS", ForeColor = Color.FromArgb(255, 130, 40), Font = new Font("Segoe UI", 12 * k, FontStyle.Bold, GraphicsUnit.Pixel) }; top.SetBounds(pad, U(12), inner, U(20));
      t = new TextBox { Multiline = true, MaxLength = 4000, BorderStyle = BorderStyle.FixedSingle, BackColor = Color.FromArgb(34, 27, 23), ForeColor = Color.FromArgb(236, 227, 218), Font = new Font("Segoe UI", 15 * k, GraphicsUnit.Pixel), Text = draft, AccessibleName = "What should Atlas do?" }; t.SetBounds(pad, U(36), inner, U(92));
      Label tip = new Label { Text = "Enter sends. Shift+Enter: new line. Esc closes.", ForeColor = Color.FromArgb(178, 160, 146), Font = new Font("Segoe UI", 12 * k, GraphicsUnit.Pixel), TextAlign = ContentAlignment.MiddleLeft }; tip.SetBounds(pad, U(138), U(270), U(34));
      Btn no = new Btn("Close", k), go = new Btn("Send", k) { Strong = true }; go.SetBounds(wide - pad - U(80), U(138), U(80), U(34)); no.SetBounds(wide - pad - U(168), U(138), U(80), U(34)); go.Click += delegate { Done(true); }; no.Click += delegate { Done(false); };
      Controls.AddRange(new Control[] { t, top, tip, no, go }); Size = new Size(wide, U(184)); Location = new Point(r.X + (r.Width - Width) / 2, r.Y + (r.Height - Height) / 3);
    }
    protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x80; return c; } }
    protected override void OnPaint(PaintEventArgs e) { using (Pen p = new Pen(Color.FromArgb(226, 100, 20), Math.Max(1, U(1)))) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1); }
    protected override bool ProcessCmdKey(ref Message m, Keys key) { if (key == Keys.Escape) { Done(false); return true; } if (key == Keys.Enter) { Done(true); return true; } return base.ProcessCmdKey(ref m, key); }
    void Done(bool send) {
      string s = t.Text.Trim(); if (send && s.Length == 0) return; draft = send ? "" : t.Text; IntPtr back = was; box = null; Close(); if (back != IntPtr.Zero && N.IsWindow(back)) N.SetForegroundWindow(back);
      if (send) Helper.Say(new Dictionary<string, object> { { "event", "request" }, { "text", s }, { "h", back.ToInt64() } });
    }
    public static void Open() { // pressed again while it is open: it comes to the front
      if (box == null) { IntPtr f = N.GetForegroundWindow(); uint pid; N.GetWindowThreadProcessId(f, out pid); if (pid != (uint)Process.GetCurrentProcess().Id) was = f; box = new AskBox(); box.Show(); }
      N.SetForegroundWindow(box.Handle); box.Activate(); box.t.Focus(); box.t.SelectionStart = box.t.TextLength;
    }
  }
  // The microphone key: press, talk, and it is sent when the person pauses (or presses again). The microphone is open only in between, and
  // the sound goes to Atlas's own hearing on this PC, never to a file.
  static class Mic {
    [StructLayout(LayoutKind.Sequential, Pack = 2)] struct FMT { public short tag, ch; public int rate, bytes; public short align, bits, extra; }
    [StructLayout(LayoutKind.Sequential)] struct HDR { public IntPtr data; public int len, got; public IntPtr user; public int flags, loops; public IntPtr next, res; }
    [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, int dev, ref FMT f, IntPtr cb, IntPtr inst, int flags);
    [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr hdr, int size);
    [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr hdr, int size);
    [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr h, IntPtr hdr, int size);
    [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h); [DllImport("winmm.dll")] static extern int waveInReset(IntPtr h); [DllImport("winmm.dll")] static extern int waveInClose(IntPtr h);
    const int RATE = 16000, N1 = 1600; // pieces of a tenth of a second
    static int on; static volatile int want; // want: 1 = that's all, send it; 2 = never mind
    public static void Toggle() { if (Interlocked.CompareExchange(ref on, 1, 0) == 1) { want = 1; return; } want = 0; Thread t = new Thread(Run) { IsBackground = true }; t.Start(); }
    public static void Cancel() { want = 2; }
    static void Tell(string state, params object[] kv) { Dictionary<string, object> d = new Dictionary<string, object> { { "event", "mic" }, { "state", state } }; for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1]; Helper.Say(d); }
    static void Beep(int a, int b) { if (Environment.GetEnvironmentVariable("ATLAS_DESK_MIC_FILE") != null) return; try { Console.Beep(a, 60); Console.Beep(b, 70); } catch (Exception) { } }
    static void Run() {
      List<short[]> all = new List<short[]>(); bool spoke = false; string why = ""; long front = N.GetForegroundWindow().ToInt64();
      try {
        Beep(660, 880); Tell("on"); double noise = -1, top = 0; int talked = 0, loud = 0, quiet = 0, first = 0;
        foreach (short[] p in Pieces()) {
          all.Add(p); double s = 0; foreach (short v in p) s += (double)v * v; double r = Math.Sqrt(s / p.Length) / 32768; top = Math.Max(top, r);
          if (noise < 0) noise = Math.Min(r, 0.01); bool talk = r > Math.Max(0.0012, noise * 3.5); if (talk) talked++; // many microphones are faint: speech is what stands out from the room if (!talk) noise = noise * 0.9 + r * 0.1;
          if (!spoke) { loud = talk ? loud + 1 : 0; if (loud >= 2) { spoke = true; first = Math.Max(0, all.Count - 6); quiet = 0; } } else quiet = talk ? 0 : quiet + 1;
          if (want == 2) { why = "cancelled"; break; } if (want == 1) { if (!spoke && top < 0.0012) why = "cancelled"; break; }
          if (spoke && quiet >= 13) { if (talked >= 4) break; spoke = false; talked = loud = 0; } /* a click or a cough isn't speech */ if (!spoke && all.Count >= 80) { why = "nothing"; break; } if (all.Count >= 300) break; // a pause, 8 s of silence, 30 s at most
        }
        if (why == "") Tell("done", "wav", Wav(all, first), "h", front); else Tell(why, "level", Math.Round(top, 4));
      } catch (Exception e) { Tell("error", "text", e.Message); }
      Interlocked.Exchange(ref on, 0); Beep(880, 660);
    }
    static string Wav(List<short[]> all, int first) { // brought to a normal loudness: this way in has no automatic volume
      int n = 0, peak = 1; for (int i = first; i < all.Count; i++) { n += all[i].Length; foreach (short v in all[i]) peak = Math.Max(peak, Math.Abs((int)v)); } double gain = Math.Min(80, 23000.0 / peak);
      MemoryStream m = new MemoryStream(); BinaryWriter w = new BinaryWriter(m); w.Write(0x46464952); w.Write(36 + n * 2); w.Write(0x45564157); w.Write(0x20746D66); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(RATE); w.Write(RATE * 2); w.Write((short)2); w.Write((short)16); w.Write(0x61746164); w.Write(n * 2);
      for (int i = first; i < all.Count; i++) foreach (short v in all[i]) w.Write((short)(v * gain)); w.Flush(); return Convert.ToBase64String(m.ToArray());
    }
    static IEnumerable<short[]> Pieces() {
      string file = Environment.GetEnvironmentVariable("ATLAS_DESK_MIC_FILE"); // tests: a sound file instead of the microphone
      if (file != null) { byte[] b = File.ReadAllBytes(file); for (int at = 44; ; at += N1 * 2) { short[] p = new short[N1]; if (at < b.Length) Buffer.BlockCopy(b, at, p, 0, Math.Min(N1 * 2, b.Length - at)); Thread.Sleep(100); yield return p; } }
      FMT f = new FMT { tag = 1, ch = 1, rate = RATE, bytes = RATE * 2, align = 2, bits = 16 }; IntPtr h; int size = Marshal.SizeOf(typeof(HDR));
      using (AutoResetEvent ev = new AutoResetEvent(false)) {
        int bad = waveInOpen(out h, -1, ref f, ev.SafeWaitHandle.DangerousGetHandle(), IntPtr.Zero, 0x50000); if (bad != 0) throw new Exception(bad == 2 || bad == 6 ? "Windows has no microphone for me." : "The microphone didn't open (Windows error " + bad + ").");
        IntPtr[] hs = new IntPtr[6]; try {
          for (int i = 0; i < hs.Length; i++) { hs[i] = Marshal.AllocHGlobal(size); Marshal.StructureToPtr(new HDR { data = Marshal.AllocHGlobal(N1 * 2), len = N1 * 2 }, hs[i], false); waveInPrepareHeader(h, hs[i], size); waveInAddBuffer(h, hs[i], size); }
          if (waveInStart(h) != 0) throw new Exception("The microphone didn't start.");
          for (int i = 0; ; i = (i + 1) % hs.Length) {
            HDR x; for (int k = 0; ((x = (HDR)Marshal.PtrToStructure(hs[i], typeof(HDR))).flags & 1) == 0; k++) { if (k > 30) throw new Exception("The microphone gives no sound."); ev.WaitOne(100); }
            short[] p = new short[N1]; Marshal.Copy(x.data, p, 0, Math.Min(N1, x.got / 2)); waveInUnprepareHeader(h, hs[i], size); x.flags = 0; x.got = 0; Marshal.StructureToPtr(x, hs[i], false); waveInPrepareHeader(h, hs[i], size); waveInAddBuffer(h, hs[i], size); yield return p;
          }
        } finally { waveInReset(h); foreach (IntPtr q in hs) if (q != IntPtr.Zero) { waveInUnprepareHeader(h, q, size); Marshal.FreeHGlobal(((HDR)Marshal.PtrToStructure(q, typeof(HDR))).data); Marshal.FreeHGlobal(q); } waveInClose(h); }
      }
    }
  }
  class Keys2 : NativeWindow { // the shortcut keys
    public Keys2() { CreateHandle(new CreateParams { Parent = new IntPtr(-3) }); }
    protected override void WndProc(ref Message m) { if (m.Msg == 0x312 && m.WParam.ToInt32() == 3) AskBox.Open(); else if (m.Msg == 0x312 && m.WParam.ToInt32() == 4) Mic.Toggle(); else if (m.Msg == 0x312) Helper.Say(new Dictionary<string, object> { { "event", m.WParam.ToInt32() == 1 ? "stop" : "look" } }); base.WndProc(ref m); }
    public bool Add(int id, string combo) {
      uint mod = 0x4000; uint vk = 0; bool alone = false; /* keys nobody types with may be used by themselves */ foreach (string p in combo.ToLowerInvariant().Split('+')) { string k = p.Trim(); if (k == "ctrl") mod |= 2; else if (k == "alt") mod |= 1; else if (k == "shift") mod |= 4; else if (k.Length == 1) vk = (uint)char.ToUpperInvariant(k[0]); else if (k == "pause") { vk = 0x13; alone = true; } else if (k == "scrolllock") { vk = 0x91; alone = true; } else { int n; if (k.Length > 1 && k[0] == 'f' && int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 12) vk = (uint)(0x6F + n); } }
      return vk != 0 && (alone || (mod & 7) != 0) && N.RegisterHotKey(Handle, id, mod, vk);
    }
  }

  public static class Helper {
    static Keys2 keysWindow; // kept here: a window nobody refers to is cleaned up within seconds, and its shortcut keys with it
    static readonly object gate = new object(); static StreamWriter o; static Form ui; static Pointer ptr;
    static readonly JavaScriptSerializer J = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 20 };
    static AutomationElement[] els = new AutomationElement[0]; static string[] names = new string[0]; static long elsOf = 0;
    static uint ownInput = 0; // when this program itself last used the real mouse or keyboard
    public static void Say(object x) { lock (gate) { o.WriteLine(J.Serialize(x)); o.Flush(); } }

    public static void Run(string stopKey, string lookKey, string askKey, string micKey) {
      o = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)); ManualResetEvent ready = new ManualResetEvent(false); bool k1 = false, k2 = false, k3 = false, k4 = false;
      Thread t = new Thread(delegate() {
        N.SetThreadDpiAwarenessContext(new IntPtr(-4)); ui = new Form { ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None }; IntPtr x = ui.Handle; ptr = new Pointer(); x = ptr.Handle;
        Keys2 k = keysWindow = new Keys2(); k1 = k.Add(1, stopKey ?? ""); k2 = k.Add(2, lookKey ?? ""); k3 = k.Add(3, askKey ?? ""); k4 = k.Add(4, micKey ?? ""); ready.Set(); Application.Run();
      }); t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start(); ready.WaitOne();
      Thread w = new Thread(delegate() {
        N.SetThreadDpiAwarenessContext(new IntPtr(-4)); StreamReader r = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)); string line;
        Say(new Dictionary<string, object> { { "event", "ready" }, { "stopKey", k1 }, { "lookKey", k2 }, { "askKey", k3 }, { "micKey", k4 } });
        while ((line = r.ReadLine()) != null) {
          if (line.Trim().Length == 0) continue; Dictionary<string, object> q = null, a;
          try { q = J.Deserialize<Dictionary<string, object>>(line); a = Do(q); a["ok"] = !a.ContainsKey("error"); }
          catch (Exception e) { Exception i = e.InnerException ?? e; a = new Dictionary<string, object> { { "ok", false }, { "error", i is ElementNotAvailableException ? "That item is gone from the window." : i.Message } }; }
          a["id"] = q != null && q.ContainsKey("id") ? q["id"] : null; Say(a);
        }
        Environment.Exit(0);
      }); w.SetApartmentState(ApartmentState.MTA); w.Start(); w.Join();
    }

    static string S(Dictionary<string, object> q, string k) { return q.ContainsKey(k) && q[k] != null ? q[k].ToString() : ""; }
    static long I(Dictionary<string, object> q, string k) { long v; return long.TryParse(S(q, k), out v) ? v : 0; }
    static Dictionary<string, object> Sub(Dictionary<string, object> q, string k) { object v; return q.TryGetValue(k, out v) ? v as Dictionary<string, object> : null; }
    static bool B(Dictionary<string, object> q, string k) { return S(q, k) == "True"; }
    static Dictionary<string, object> R(params object[] kv) { Dictionary<string, object> d = new Dictionary<string, object>(); for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1]; return d; }

    static Dictionary<string, object> Do(Dictionary<string, object> q) {
      IntPtr h = new IntPtr(I(q, "h"));
      switch (S(q, "cmd")) {
        case "windows": return R("windows", Windows());
        case "shot": return Shot(h, (int)Math.Max(320, I(q, "width")), B(q, "sig"));
        case "frame": return Frame(h, q);
        case "tap": return Live(h, S(q, "keys"));
        case "mic": if (B(q, "cancel")) Mic.Cancel(); else Mic.Toggle(); return R();
        case "askbox": ui.BeginInvoke(new MethodInvoker(delegate { AskBox.Open(); })); return R();
        case "card": { Dictionary<string, object> w = Sub(q, "watch"), a = Sub(q, "ask"), pos = Sub(q, "at"); bool up = false; ui.Invoke(new MethodInvoker(delegate { Card.Set(w, a, pos); up = Card.Watch != null && N.IsWindowVisible(Card.Watch.Handle); })); return up || w == null ? R() : R("error", "The card couldn't be shown."); }
        case "items": return Items(h, (int)I(q, "max"));
        case "act": return Kept(h, q);
        case "key": return Key(h, S(q, "keys"));
        case "value": { AutomationElement e = El(h, q); object p; if (e.Current.IsPassword) return R("value", null); return R("value", e.TryGetCurrentPattern(ValuePattern.Pattern, out p) ? Cut(((ValuePattern)p).Current.Value, 20000) : null); }
        case "point": { int x = (int)I(q, "x"), y = (int)I(q, "y"); string l = S(q, "label"); int ms = (int)I(q, "ms"); ui.Invoke(new MethodInvoker(delegate { ptr.Glide(x, y, l, ms); })); return R(); }
        case "hide": ui.Invoke(new MethodInvoker(delegate { ptr.Hide(); })); return R();
        case "idle": { N.LASTINPUT l = new N.LASTINPUT { cb = 8 }; N.GetLastInputInfo(ref l); bool mine = ownInput != 0 && Math.Abs((long)l.t - ownInput) < 400; return R("ms", mine ? 999999L : (long)unchecked((uint)Environment.TickCount - l.t), "front", N.GetForegroundWindow().ToInt64()); }
        case "front": if (N.IsIconic(h)) N.ShowWindow(h, 9); return R("done", N.SetForegroundWindow(h));
      }
      return R("error", "Unknown command.");
    }
    static string Cut(string s, int n) { s = s ?? ""; return s.Length > n ? s.Substring(0, n) : s; }

    static bool Admin(uint pid) { // running as administrator, or not possible to tell
      IntPtr p = N.OpenProcess(0x1000, false, pid), t; if (p == IntPtr.Zero) return true;
      try { if (!N.OpenProcessToken(p, 8, out t)) return true; try { int v, got; return !N.GetTokenInformation(t, 20, out v, 4, out got) || v != 0; } finally { N.CloseHandle(t); } } finally { N.CloseHandle(p); }
    }
    static List<object> Windows() { // front to back
      List<object> l = new List<object>(); uint me = (uint)Process.GetCurrentProcess().Id;
      N.EnumWindows(delegate(IntPtr h, IntPtr x) {
        if (!N.IsWindowVisible(h) || (N.GetWindowLong(h, -20) & 0x80) != 0) return true; int cl; if (N.DwmGetWindowAttribute(h, 14, out cl, 4) == 0 && cl != 0) return true;
        StringBuilder s = new StringBuilder(400), c = new StringBuilder(200); N.GetWindowText(h, s, 400); if (s.Length == 0) return true; N.GetClassName(h, c, 200); if (c.ToString() == "Progman") return true;
        uint pid; N.GetWindowThreadProcessId(h, out pid); if (pid == me) return true; string n = ""; try { n = Process.GetProcessById((int)pid).ProcessName; } catch { }
        N.RECT r; N.GetWindowRect(h, out r); if (r.R - r.L < 60 || r.B - r.T < 40) return true;
        l.Add(R("h", h.ToInt64(), "title", s.ToString(), "proc", n, "cls", c.ToString(), "pid", pid, "min", N.IsIconic(h), "admin", Admin(pid), "x", r.L, "y", r.T, "w", r.R - r.L, "hh", r.B - r.T)); return true;
      }, IntPtr.Zero); return l;
    }

    static Dictionary<string, object> Shot(IntPtr h, int width, bool sig) {
      if (!N.IsWindow(h)) return R("error", "That window is closed."); if (N.IsIconic(h)) return R("error", "That window is minimized.");
      N.RECT r; N.GetWindowRect(h, out r); int w = r.R - r.L, hh = r.B - r.T;
      using (Bitmap b = new Bitmap(w, hh, PixelFormat.Format32bppRgb)) {
        using (Graphics g = Graphics.FromImage(b)) { IntPtr dc = g.GetHdc(); bool done = N.PrintWindow(h, dc, 2); g.ReleaseHdc(dc); if (!done) return R("error", "Windows gave no picture of that window."); }
        int tw = Math.Min(width, w), th = Math.Max(1, (int)((long)hh * tw / w));
        using (Bitmap s = new Bitmap(tw, th, PixelFormat.Format24bppRgb)) { using (Graphics g = Graphics.FromImage(s)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(b, 0, 0, tw, th); }
          using (MemoryStream m = new MemoryStream()) { s.Save(m, ImageFormat.Png); return R("png", Convert.ToBase64String(m.ToArray()), "w", tw, "hh", th, "sig", sig ? Tiny(b) : null); } }
      }
    }

    // One picture of the live feed (README 110): only the asked part of the window, straight from the screen, as raw colours. Atlas's own cards
    // aren't in it. Only while that window is in front, so nothing else is ever in the picture.
    static Dictionary<string, object> Frame(IntPtr h, Dictionary<string, object> q) {
      if (!N.IsWindow(h)) return R("error", "That window is closed."); IntPtr f = N.GetForegroundWindow(); StringBuilder t = new StringBuilder(400); N.GetWindowText(h, t, 400); if (f != h) return R("front", false, "title", t.ToString());
      N.RECT r; N.GetWindowRect(h, out r); int x = r.L + (int)I(q, "x"), y = r.T + (int)I(q, "y"), w = Math.Min((int)I(q, "w"), r.R - x), hh = Math.Min((int)I(q, "hh"), r.B - y); if (w < 8 || hh < 8) return R("error", "The window changed its size.");
      int tw = Math.Min(w, (int)Math.Max(32, I(q, "width"))), th = Math.Max(1, (int)((long)hh * tw / w));
      using (Bitmap s = new Bitmap(tw, th, PixelFormat.Format24bppRgb)) {
        using (Graphics g = Graphics.FromImage(s)) { IntPtr dc = g.GetHdc(), sc = N.GetDC(IntPtr.Zero); N.SetStretchBltMode(dc, 4); N.StretchBlt(dc, 0, 0, tw, th, sc, x, y, w, hh, 0x00CC0020); N.ReleaseDC(IntPtr.Zero, sc); g.ReleaseHdc(dc); }
        BitmapData d = s.LockBits(new Rectangle(0, 0, tw, th), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); byte[] o2 = new byte[tw * th * 3]; for (int i = 0; i < th; i++) Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)i * d.Stride), o2, i * tw * 3, tw * 3); s.UnlockBits(d);
        return R("front", N.GetForegroundWindow() == h, "title", t.ToString(), "bgr", Convert.ToBase64String(o2), "w", tw, "hh", th, "ww", r.R - r.L, "wh", r.B - r.T);
      }
    }
    // A key of the live feed: only arrows, and only when that window is in front already. It never pulls a window to the front.
    static Dictionary<string, object> Live(IntPtr h, string key) {
      ushort vk; if (!Regex.IsMatch(key, "^(up|down|left|right)$") || !KEYS.TryGetValue(key, out vk)) return R("error", "That key isn't on the list."); if (N.GetForegroundWindow() != h) return R("front", false);
      Send(K(vk, 0, 0)); Thread.Sleep(35); Send(K(vk, 0, 2)); return R("front", true); // held for a moment: some games look at the keys only once per picture
    }

    static string Tiny(Bitmap b) { // 64 x 36 greys, only to see whether anything changed
      const int W = 64, H = 36; byte[] o2 = new byte[W * H];
      using (Bitmap s = new Bitmap(W, H, PixelFormat.Format24bppRgb)) { using (Graphics g = Graphics.FromImage(s)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.DrawImage(b, 0, 0, W, H); } for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { Color c = s.GetPixel(x, y); o2[y * W + x] = (byte)((c.R * 3 + c.G * 6 + c.B) / 10); } }
      return Convert.ToBase64String(o2);
    }

    static Dictionary<string, object> Items(IntPtr h, int max) {
      if (!N.IsWindow(h)) return R("error", "That window is closed."); if (max < 1) max = 150;
      CacheRequest c = new CacheRequest { TreeScope = TreeScope.Element, AutomationElementMode = AutomationElementMode.Full, TreeFilter = Automation.ControlViewCondition };
      foreach (AutomationProperty p in new AutomationProperty[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsEnabledProperty, AutomationElement.IsOffscreenProperty, AutomationElement.IsPasswordProperty, AutomationElement.HelpTextProperty, AutomationElement.AutomationIdProperty, AutomationElement.IsValuePatternAvailableProperty, ValuePattern.ValueProperty }) c.Add(p);
      List<object> l = new List<object>(); List<AutomationElement> keep = new List<AutomationElement>(); List<string> nm = new List<string>(); string url = ""; bool page = false, pw = false; Exception err = null; bool full = false;
      Thread t = new Thread(delegate() { // UI Automation can hang on a window that doesn't answer
        try {
          N.SetThreadDpiAwarenessContext(new IntPtr(-4));
          using (c.Activate()) {
            AutomationElement root = AutomationElement.FromHandle(h); Queue<AutomationElement> todo = new Queue<AutomationElement>(); todo.Enqueue(root); int seen = 0; TreeWalker tw = TreeWalker.ControlViewWalker;
            while (todo.Count > 0 && seen < 4000 && !full) {
              AutomationElement parent = todo.Dequeue(); AutomationElement e = tw.GetFirstChild(parent, c);
              while (e != null) {
                seen++; string type = e.Cached.ControlType.ProgrammaticName.Replace("ControlType.", ""), name = e.Cached.Name ?? ""; System.Windows.Rect b = e.Cached.BoundingRectangle; if (name.Length == 0) name = e.Cached.HelpText ?? "";
                if (e.Cached.IsPassword) pw = true;
                object v = e.GetCachedPropertyValue(ValuePattern.ValueProperty, true); string val = v == AutomationElement.NotSupported || e.Cached.IsPassword ? null : v as string;
                if (type == "Edit" && url.Length == 0 && name.IndexOf("ddress", StringComparison.Ordinal) >= 0) url = val ?? "";
                if (type == "Document" && !page && val != null && val.IndexOf("://", StringComparison.Ordinal) > 0) { url = val; page = true; } // the first one is the page itself, the others are ads and frames inside it
                bool can = type == "Button" || type == "Edit" || type == "Hyperlink" || type == "MenuItem" || type == "ListItem" || type == "TabItem" || type == "CheckBox" || type == "RadioButton" || type == "ComboBox" || type == "TreeItem" || type == "SplitButton" || type == "Document" || type == "DataItem" || type == "Slider";
                if (!e.Cached.IsOffscreen && !b.IsEmpty && b.Width > 1 && b.Height > 1 && (can || (type == "Text" && name.Length > 1)) && (name.Length > 0 || type == "Edit" || type == "Document")) {
                  if (l.Count >= max) { full = true; break; }
                  l.Add(R("i", l.Count, "type", type, "name", Cut(name, 160), "value", type == "Edit" || type == "ComboBox" || type == "Document" ? Cut(val, 400) : null, "can", can && e.Cached.IsEnabled, "pw", e.Cached.IsPassword, "x", (int)b.X, "y", (int)b.Y, "w", (int)b.Width, "hh", (int)b.Height)); keep.Add(e); nm.Add(name);
                }
                todo.Enqueue(e); e = tw.GetNextSibling(e, c);
              }
            }
          }
        } catch (Exception x) { err = x; }
      }); t.IsBackground = true; t.SetApartmentState(ApartmentState.MTA); t.Start();
      if (!t.Join(12000) && l.Count == 0) return R("error", "That window didn't answer."); if (err != null && l.Count == 0) return R("error", "That window can't be read: " + err.Message);
      lock (keep) { els = keep.ToArray(); names = nm.ToArray(); elsOf = h.ToInt64(); }
      object[] outl; lock (l) outl = l.ToArray(); return R("items", outl, "url", url, "password", pw, "more", full);
    }
    // The item from the last list, only if it is still the same one.
    static AutomationElement El(IntPtr h, Dictionary<string, object> q) {
      int i = (int)I(q, "i"); if (elsOf != h.ToInt64() || i < 0 || i >= els.Length) throw new Exception("The list is old.");
      AutomationElement e = els[i]; string n = e.Current.Name; if (string.IsNullOrEmpty(n)) n = e.Current.HelpText ?? ""; if (n != names[i]) throw new Exception("That item changed meanwhile."); return e;
    }
    // Some programs jump to the front when a button is used this way. The person's own window gets its place back.
    static Dictionary<string, object> Kept(IntPtr h, Dictionary<string, object> q) {
      IntPtr was = N.GetForegroundWindow(); Dictionary<string, object> r;
      try { r = Act(h, q); } finally {
        if (!B(q, "borrow") && was != IntPtr.Zero && was != h) { Thread.Sleep(60); if (N.GetForegroundWindow() == h) { N.SetForegroundWindow(was); Thread.Sleep(30); } }
        N.LASTINPUT l = new N.LASTINPUT { cb = 8 }; N.GetLastInputInfo(ref l); if (unchecked((uint)Environment.TickCount - l.t) < 1500) ownInput = l.t; // Windows counts the jump as input
      }
      r["front"] = N.GetForegroundWindow() == was; return r;
    }
    static Dictionary<string, object> Act(IntPtr h, Dictionary<string, object> q) {
      AutomationElement e = El(h, q); object p; bool borrow = B(q, "borrow"); string text = S(q, "text");
      if (e.Current.IsPassword) return R("error", "That is a password field."); if (!e.Current.IsEnabled) return R("error", "That item is switched off right now.");
      if (S(q, "how") == "type") {
        bool add = B(q, "add"); string was = null;
        if (e.TryGetCurrentPattern(ValuePattern.Pattern, out p) && !((ValuePattern)p).Current.IsReadOnly) {
          was = ((ValuePattern)p).Current.Value ?? ""; ((ValuePattern)p).SetValue(add && was.Length > 0 ? was.TrimEnd('\r', '\n') + "\r\n" + text : text); Thread.Sleep(150);
          string now = ((ValuePattern)p).Current.Value ?? ""; if (Norm(now).Contains(Norm(text))) return R("by", "value", "was", Cut(was, 20000));
          return R("error", "The text didn't stay in the field.");
        }
        if (!borrow) return R("need", "keyboard");
        Front(h); e.SetFocus(); Thread.Sleep(120); if (AutomationElement.FocusedElement == null || N.GetForegroundWindow() != h) return R("error", "The window didn't take the keyboard.");
        if (AutomationElement.FocusedElement.Current.IsPassword) return R("error", "That is a password field.");
        if (add) Tap(0x23, true); else Tap(0x41, true); Type(text); return R("by", "keyboard");
      }
      if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); return R("by", "invoke"); }
      if (e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { ((TogglePattern)p).Toggle(); return R("by", "toggle"); }
      if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { ((SelectionItemPattern)p).Select(); return R("by", "select"); }
      if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) { ExpandCollapsePattern x = (ExpandCollapsePattern)p; if (x.Current.ExpandCollapseState == ExpandCollapseState.Expanded) x.Collapse(); else x.Expand(); return R("by", "expand"); }
      if (!borrow) return R("need", "mouse");
      Front(h); System.Windows.Rect b = e.Current.BoundingRectangle; int cx = (int)(b.X + b.Width / 2), cy = (int)(b.Y + b.Height / 2); if (N.GetForegroundWindow() != h) return R("error", "The window didn't come to the front.");
      List<Card> away = null; ui.Invoke(new MethodInvoker(delegate { away = Card.Away(cx, cy); }));
      N.POINT old; N.GetCursorPos(out old); N.SetCursorPos(cx, cy); Thread.Sleep(40);
      N.INPUT[] m = { new N.INPUT(), new N.INPUT() }; m[0].u.m.flags = 2; m[1].u.m.flags = 4; N.SendInput(2, m, Marshal.SizeOf(typeof(N.INPUT))); Thread.Sleep(60); N.SetCursorPos(old.X, old.Y); ui.Invoke(new MethodInvoker(delegate { Card.Back(away); })); ownInput = (uint)Environment.TickCount; return R("by", "mouse");
    }
    static string Norm(string s) { return (s ?? "").Replace("\r\n", "\n").Replace("\r", "\n").Trim(); }
    static void Front(IntPtr h) { if (N.IsIconic(h)) N.ShowWindow(h, 9); N.SetForegroundWindow(h); for (int i = 0; i < 20 && N.GetForegroundWindow() != h; i++) Thread.Sleep(30); }
    // As a real keyboard does it: with the place of the key on the keyboard, and arrows and the like marked as the separate keys they are.
    static N.INPUT K(ushort vk, ushort sc, uint f) { if (vk != 0 && sc == 0) { sc = (ushort)N.MapVirtualKey(vk, 0); if (vk >= 0x21 && vk <= 0x28) f |= 1; } N.INPUT i = new N.INPUT { type = 1 }; i.u.k.vk = vk; i.u.k.scan = sc; i.u.k.flags = f; return i; }
    static void Send(params N.INPUT[] a) { N.SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(N.INPUT))); ownInput = (uint)Environment.TickCount; }
    static void Tap(ushort vk, bool ctrl) { if (ctrl) Send(K(0x11, 0, 0), K(vk, 0, 0), K(vk, 0, 2), K(0x11, 0, 2)); else Send(K(vk, 0, 0), K(vk, 0, 2)); Thread.Sleep(40); }
    static void Type(string s) { foreach (char ch in s.Replace("\r\n", "\n")) { if (ch == '\n') { Send(K(0x10, 0, 0), K(0x0D, 0, 0), K(0x0D, 0, 2), K(0x10, 0, 2)); } else Send(K(0, ch, 4), K(0, ch, 6)); Thread.Sleep(4); } }
    // Only these keys exist for him. No Windows key, no Alt, nothing that closes or starts a program.
    static readonly Dictionary<string, ushort> KEYS = new Dictionary<string, ushort> { { "enter", 0x0D }, { "tab", 0x09 }, { "esc", 0x1B }, { "up", 0x26 }, { "down", 0x28 }, { "left", 0x25 }, { "right", 0x27 }, { "home", 0x24 }, { "end", 0x23 }, { "pageup", 0x21 }, { "pagedown", 0x22 }, { "ctrl+a", 0x41 }, { "ctrl+b", 0x42 }, { "ctrl+i", 0x49 }, { "ctrl+u", 0x55 }, { "ctrl+z", 0x5A }, { "ctrl+y", 0x59 }, { "ctrl+s", 0x53 }, { "ctrl+f", 0x46 }, { "ctrl+home", 0x24 }, { "ctrl+end", 0x23 } };
    static Dictionary<string, object> Key(IntPtr h, string keys) {
      ushort vk; keys = keys.ToLowerInvariant(); if (!KEYS.TryGetValue(keys, out vk)) return R("error", "That key isn't on the list."); Front(h); if (N.GetForegroundWindow() != h) return R("error", "The window didn't take the keyboard.");
      if (AutomationElement.FocusedElement != null && AutomationElement.FocusedElement.Current.IsPassword) return R("error", "That is a password field."); Tap(vk, keys.StartsWith("ctrl+")); return R("by", "keyboard");
    }
  }
}
