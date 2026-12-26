param([string]$Zig='zig')
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    foreach($src in "start.S","virt.c","storage.c","efi.c") {
    & $Zig cc -target aarch64-freestanding-none -nostdlib -ffreestanding -fno-stack-protector -fno-builtin -mgeneral-regs-only -fno-unwind-tables -Wall -Wextra -Werror -Os -c $src -o ([IO.Path]::ChangeExtension($src,".o"))
    if($LASTEXITCODE){throw 'compile failed'}
    }
    & $Zig build-exe -target aarch64-freestanding-none -fno-compiler-rt -O ReleaseSmall -T virt.ld start.o virt.o storage.o efi.o '-femit-bin=virt.elf'
    if($LASTEXITCODE){throw 'ROM build failed'}
    & $Zig objcopy -O binary virt.elf Veyra-virt.bin
    if($LASTEXITCODE){throw 'ROM export failed'}
}finally{Pop-Location}
