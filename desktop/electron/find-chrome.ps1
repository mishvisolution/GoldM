Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class GoldmWin {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

$script:bestHwnd = [IntPtr]::Zero
$script:best = $null
$script:bestArea = 0
$callback = [GoldmWin+EnumProc]{
  param($hwnd, $lparam)
  if (-not [GoldmWin]::IsWindowVisible($hwnd)) { return $true }
  $builder = New-Object System.Text.StringBuilder 512
  [void][GoldmWin]::GetWindowText($hwnd, $builder, $builder.Capacity)
  if ([string]::IsNullOrWhiteSpace($builder.ToString())) { return $true }
  $processId = [uint32]0
  [void][GoldmWin]::GetWindowThreadProcessId($hwnd, [ref]$processId)
  $proc = Get-Process -Id $processId -ErrorAction SilentlyContinue
  if (-not $proc -or $proc.ProcessName -ne 'chrome') { return $true }
  $rect = New-Object GoldmWin+RECT
  [void][GoldmWin]::GetWindowRect($hwnd, [ref]$rect)
  $width = $rect.Right - $rect.Left
  $height = $rect.Bottom - $rect.Top
  if ($width -lt 300 -or $height -lt 200) { return $true }
  $area = $width * $height
  if ($area -gt $script:bestArea) {
    $script:bestArea = $area
    $script:bestHwnd = $hwnd
    $script:best = "{0},{1},{2},{3}" -f $rect.Left, $rect.Top, $width, $height
  }
  return $true
}
[void][GoldmWin]::EnumWindows($callback, [IntPtr]::Zero)
if ($script:best) {
  Write-Output $script:best
}
