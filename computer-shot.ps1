param(
    [Parameter(Mandatory = $true)][string]$Path,
    [int]$X = 0,
    [int]$Y = 0,
    [int]$Width = 0,
    [int]$Height = 0,
    [switch]$All
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BetterDshShot {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[BetterDshShot]::SetProcessDPIAware() | Out-Null

try {
    $bounds = if ($All) {
        [System.Windows.Forms.SystemInformation]::VirtualScreen
    } else {
        [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    }
    if ($Width -le 0 -or $Height -le 0) {
        $X = $bounds.Left
        $Y = $bounds.Top
        $Width = $bounds.Width
        $Height = $bounds.Height
    } else {
        $X = [Math]::Max($bounds.Left, [Math]::Min($X, $bounds.Right - 1))
        $Y = [Math]::Max($bounds.Top, [Math]::Min($Y, $bounds.Bottom - 1))
        $Width = [Math]::Min($Width, $bounds.Right - $X)
        $Height = [Math]::Min($Height, $bounds.Bottom - $Y)
    }

    $directory = [System.IO.Path]::GetDirectoryName($Path)
    if ($directory) { [System.IO.Directory]::CreateDirectory($directory) | Out-Null }

    $bitmap = New-Object System.Drawing.Bitmap $Width, $Height
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($X, $Y, 0, 0, $bitmap.Size)
    $graphics.Dispose()
    $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()

    @{ ok = $true; path = $Path; x = $X; y = $Y; width = $Width; height = $Height } | ConvertTo-Json -Compress
} catch {
    @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
    exit 1
}
