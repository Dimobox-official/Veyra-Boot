// QEMU virt ROM entry. Secondary CPUs stay parked.
.section .entry,"ax"
.global _start
_start:
    msr daifset, #15
    mrs x0, mpidr_el1
    and x0, x0, #0xff
    cbnz x0, 4f
    ldr x0, =0x48000000
    mov sp, x0
    mrs x0, cpacr_el1
    orr x0, x0, #(3 << 20)
    msr cpacr_el1, x0
    isb
    ldr x0, =__romdata
    ldr x1, =__data
    ldr x2, =__enddata
1:  cmp x1, x2
    b.hs 2f
    ldp x3, x4, [x0], #16
    stp x3, x4, [x1], #16
    b 1b
2:  ldr x1, =__bss
    ldr x2, =__end
3:  cmp x1, x2
    b.hs 5f
    stp xzr, xzr, [x1], #16
    b 3b
5:  bl map_virt
    bl firmware_main
4:  wfe
    b 4b
