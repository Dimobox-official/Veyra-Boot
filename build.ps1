param([string]$Zig='zig')
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    New-Item -ItemType Directory -Force 'EFI/BOOT' | Out-Null
    & $Zig build-exe boot.zig -target aarch64-uefi-msvc -O ReleaseSmall -fstrip '-femit-bin=EFI/BOOT/BOOTAA64.EFI'
    if ($LASTEXITCODE) {throw 'EFI build failed'}
    & $Zig test boot.zig
    if ($LASTEXITCODE) {throw 'Zig tests failed'}
    node pack.js
    if ($LASTEXITCODE) {throw 'Packaging failed'}
    node test.js
    if ($LASTEXITCODE) {throw 'Tests failed'}
} finally { Pop-Location }
