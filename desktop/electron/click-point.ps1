param([int]$X, [int]$Y)

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class GoldmClick3 {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, IntPtr processId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, System.UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, System.UIntPtr extra);
}
"@

$point = New-Object GoldmClick3+POINT
$point.X = $X
$point.Y = $Y
$window = [GoldmClick3]::WindowFromPoint($point)
if ($window -ne [IntPtr]::Zero) {
  $root = [GoldmClick3]::GetAncestor($window, 2)
  if ($root -eq [IntPtr]::Zero) { $root = $window }
  $foreground = [GoldmClick3]::GetForegroundWindow()
  $from = [GoldmClick3]::GetWindowThreadProcessId($foreground, [IntPtr]::Zero)
  $current = [GoldmClick3]::GetCurrentThreadId()
  [GoldmClick3]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [GoldmClick3]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][GoldmClick3]::AttachThreadInput($current, $from, $true)
  [void][GoldmClick3]::SetForegroundWindow($root)
  [void][GoldmClick3]::AttachThreadInput($current, $from, $false)
}

Start-Sleep -Milliseconds 180
[void][GoldmClick3]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 120
[GoldmClick3]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 80
[GoldmClick3]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Write-Output "clicked $X $Y"
