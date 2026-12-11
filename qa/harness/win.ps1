# Reports native state of the QA app's top-level windows (read-only).
# Usage: powershell -File win.ps1 [-Match "Vote Stream Studio"] [-ProfileHint qa\profiles]
param([string]$Hint = 'remote-debugging-port=9333', [string]$Action = 'list', [string]$Title = '', [int]$X = 0, [int]$Y = 0)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class QaWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
"@
$procs = Get-CimInstance Win32_Process -Filter "Name='Vote Stream Studio.exe'" | Where-Object { $_.CommandLine -like "*$Hint*" }
$pids = @($procs | ForEach-Object { [uint32]$_.ProcessId })
$fg = [QaWin]::GetForegroundWindow()
$rows = New-Object System.Collections.ArrayList
$z = 0
$cb = [QaWin+EnumProc]{ param($h, $l)
  $script:z++
  if (-not [QaWin]::IsWindowVisible($h)) { return $true }
  $p = [uint32]0; [void][QaWin]::GetWindowThreadProcessId($h, [ref]$p)
  $sb = New-Object System.Text.StringBuilder 256; [void][QaWin]::GetWindowTextW($h, $sb, 256)
  $r = New-Object QaWin+RECT; [void][QaWin]::GetWindowRect($h, [ref]$r)
  $ex = [int64][QaWin]::GetWindowLongPtr($h, -20)
  $mine = $pids -contains $p
  if ($mine -or ($sb.Length -gt 0 -and ($r.R - $r.L) -gt 200)) {
    [void]$rows.Add([pscustomobject]@{ z = $script:z; app = $mine; title = $(if ($mine) { $sb.ToString() } else { "(other app)" }); x = $r.L; y = $r.T; w = $r.R - $r.L; h = $r.B - $r.T;
      topmost = [bool]($ex -band 0x8); clickThrough = [bool]($ex -band 0x20); layered = [bool]($ex -band 0x80000); minimized = [QaWin]::IsIconic($h); foreground = ($h -eq $fg); hwnd = [int64]$h })
  }
  return $true }
[void][QaWin]::EnumWindows($cb, [IntPtr]::Zero)
if ($Action -eq 'point') {
  $pt = New-Object QaWin+POINT; $pt.X = $X; $pt.Y = $Y
  $h = [QaWin]::GetAncestor([QaWin]::WindowFromPoint($pt), 2)
  $sb = New-Object System.Text.StringBuilder 256; [void][QaWin]::GetWindowTextW($h, $sb, 256)
  $p = [uint32]0; [void][QaWin]::GetWindowThreadProcessId($h, [ref]$p)
  [pscustomobject]@{ hwnd = [int64]$h; title = $sb.ToString(); app = ($pids -contains $p) } | ConvertTo-Json -Compress
} else { $rows | Select-Object -First 25 | ConvertTo-Json -Compress }
