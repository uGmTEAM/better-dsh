param(
    [switch]$Restore
)

$ErrorActionPreference = 'Stop'

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BetterDshCursorRestore {
    [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint action, uint param, IntPtr data, uint flags);
}
"@

if ($Restore) {
    [BetterDshCursorRestore]::SystemParametersInfo(0x0057, 0, [IntPtr]::Zero, 0) | Out-Null
}

@{ ok = $true; restored = [bool]$Restore } | ConvertTo-Json -Compress
