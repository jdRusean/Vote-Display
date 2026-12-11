$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$branding=Join-Path $root 'branding'
$iconFolder=Join-Path $root 'desktop'
$png=Join-Path $branding 'Vote Stream Studio.png'
$ico=Join-Path $branding 'Vote Stream Studio.ico'
if (-not (Test-Path -LiteralPath $png) -or -not (Test-Path -LiteralPath $ico)) {
  throw 'The approved Vote Stream Studio branding files are missing.'
}
Copy-Item -LiteralPath $png -Destination (Join-Path $iconFolder 'icon.png') -Force
Copy-Item -LiteralPath $ico -Destination (Join-Path $iconFolder 'icon.ico') -Force

# Reuse the exact 256-pixel PNG frame from the approved Windows icon for the UI.
$bytes=[IO.File]::ReadAllBytes($ico)
$count=[BitConverter]::ToUInt16($bytes,4)
for ($index=0;$index -lt $count;$index++) {
  $entry=6+16*$index
  if ($bytes[$entry] -ne 0 -or $bytes[$entry+1] -ne 0) {continue}
  $length=[BitConverter]::ToUInt32($bytes,$entry+8)
  $offset=[BitConverter]::ToUInt32($bytes,$entry+12)
  $frame=[byte[]]::new($length)
  [Array]::Copy($bytes,$offset,$frame,0,$length)
  [IO.File]::WriteAllBytes((Join-Path $root 'public\icon.png'),$frame)
  Write-Output 'Approved logo applied to desktop and UI icons.'
  exit 0
}
throw 'The approved Windows icon has no 256-pixel PNG frame.'
