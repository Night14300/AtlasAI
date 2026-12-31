# For keys_test.js: "held" says which of three keys some program holds; "press N" presses ctrl+alt+shift+F8 or F9, "idle" the ms since the last input.
Add-Type @'
using System;using System.Runtime.InteropServices;public class HK{[DllImport("user32.dll")]public static extern bool RegisterHotKey(IntPtr h,int id,uint m,uint v);[DllImport("user32.dll")]public static extern bool UnregisterHotKey(IntPtr h,int id);
[DllImport("user32.dll")]static extern void keybd_event(byte v,byte s,uint f,UIntPtr e);[StructLayout(LayoutKind.Sequential)]struct L{public uint cb,t;}[DllImport("user32.dll")]static extern bool GetLastInputInfo(ref L l);
public static uint Idle(){L l=new L();l.cb=8;GetLastInputInfo(ref l);return (uint)Environment.TickCount-l.t;}
public static void Press(byte k){byte[] a={0x11,0x12,0x10,k};foreach(byte b in a)keybd_event(b,0,0,UIntPtr.Zero);for(int i=3;i>=0;i--)keybd_event(a[i],0,2,UIntPtr.Zero);}}
'@
while($null -ne ($l=[Console]::In.ReadLine())){
  if($l -eq 'idle'){$o=[HK]::Idle()}elseif($l -match '^press (\d+)$'){[HK]::Press([byte]$Matches[1]);$o='pressed'}
  else{$r=@();foreach($v in 0x77,0x78,0x7A){$ok=[HK]::RegisterHotKey([IntPtr]::Zero,1,7,$v);if($ok){[void][HK]::UnregisterHotKey([IntPtr]::Zero,1)};$r+=(-not $ok)};$o=$r -join ','}
  [Console]::Out.WriteLine($o);[Console]::Out.Flush()}
