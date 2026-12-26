param(
    [string]$Qemu = 'qemu-system-aarch64.exe'
)
$ErrorActionPreference='Stop'
$exe=(Get-Command $Qemu -CommandType Application -ErrorAction Stop).Source
$share=Join-Path (Split-Path -Parent $exe) 'share'
$rom=Join-Path $PSScriptRoot 'Veyra-virt.bin'
$image=Join-Path (Split-Path -Parent $PSScriptRoot) 'Veyra-ARM64.img'
if(!(Test-Path -LiteralPath $rom -PathType Leaf)){throw 'Build firmware first or extract the QEMU release archive.'}
if(!(Test-Path -LiteralPath $image -PathType Leaf)){throw 'Missing Veyra-ARM64.img'}
Write-Host 'QEMU only. Focus this terminal for input. W/S select, A/D page, Enter start, R rescan, P pause, Q exit menu. Close the VM window to stop.'
& $exe -machine virt -cpu cortex-a72 -m 256 -bios $rom -L $share -device ramfb -global 'virtio-mmio.force-legacy=false' -drive ('if=none,id=veyra,file='+$image.Replace(',',',,')+',format=raw,readonly=on') -device 'virtio-blk-device,drive=veyra' -serial stdio -net none
if($LASTEXITCODE){throw 'QEMU stopped with an error'}
