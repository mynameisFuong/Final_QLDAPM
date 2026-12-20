$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class JournalWindows {
  public delegate bool Callback(IntPtr handle, IntPtr parameter);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Callback callback, IntPtr parameter);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr handle);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr handle, StringBuilder text, int length);
}
'@
$processes = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^AirServer' })
$processIds = @($processes | ForEach-Object { $_.Id })
$windows = [System.Collections.Generic.List[object]]::new()
$callback = [JournalWindows+Callback]{ param($handle, $parameter)
  [uint32]$ownerId = 0
  [void][JournalWindows]::GetWindowThreadProcessId($handle, [ref]$ownerId)
  if (($processIds -contains $ownerId) -and [JournalWindows]::IsWindowVisible($handle)) {
    $text = [System.Text.StringBuilder]::new(512)
    [void][JournalWindows]::GetWindowText($handle, $text, 512)
    if ($text.Length -gt 0) {
      $windows.Add(@{ title = $text.ToString(); minimized = [JournalWindows]::IsIconic($handle) })
    }
  }
  return $true
}
[void][JournalWindows]::EnumWindows($callback, [IntPtr]::Zero)
@{ running = ($processes.Count -gt 0); windows = @($windows.ToArray()) } | ConvertTo-Json -Compress -Depth 4
