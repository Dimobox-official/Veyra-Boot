param(
    [string]$Qemu='qemu-system-aarch64.exe',
    [string[]]$Images=@(),
    [switch]$Linux
)
$ErrorActionPreference='Stop'
$exe=(Get-Command $Qemu -CommandType Application -ErrorAction Stop).Source
$entry=if($Linux){'lab/run.js'}else{'lab/menu.js'}
$files=foreach($file in $Images){(Resolve-Path -LiteralPath $file -ErrorAction Stop).ProviderPath}
if(!$files){Write-Host 'No external images. A working copy of the bundled FAT image will be used.';$files=@((Join-Path $PSScriptRoot 'Veyra-ARM64.img'))}
Write-Host 'Linux tools download pinned Alpine packages on first use. Editing works on local copies.'
node (Join-Path $PSScriptRoot $entry) $exe $files
if($LASTEXITCODE){throw 'Veyra session failed'}
