param([string]$Zig='zig')
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    New-Item -ItemType Directory -Force 'EFI/BOOT' | Out-Null
    & $Zig build-exe boot.zig -target aarch64-uefi-msvc -O ReleaseSmall -fstrip '-femit-bin=EFI/BOOT/BOOTAA64.EFI'
    if ($LASTEXITCODE) {throw 'EFI build failed'}
    & $Zig build-exe boot.zig -target thumb-uefi-msvc '-mcpu=cortex_a7+soft_float+strict_align-neon' -O ReleaseSmall -fstrip '-femit-bin=EFI/BOOT/BOOTARM.EFI'
    if ($LASTEXITCODE) {throw 'ARM32 build failed'}
    node thumb.js EFI/BOOT/BOOTARM.EFI
    if ($LASTEXITCODE) {throw 'ARM32 PE header failed'}
    & $Zig test boot.zig
    if ($LASTEXITCODE) {throw 'Zig tests failed'}
    node pack.js
    if ($LASTEXITCODE) {throw 'Packaging failed'}
    node test.js
    if ($LASTEXITCODE) {throw 'Tests failed'}
} finally { Pop-Location }
