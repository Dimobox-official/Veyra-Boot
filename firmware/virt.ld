ENTRY(_start)
SECTIONS {
  . = 0;
  .text : { KEEP(*(.entry)) *(.text*) }
  .rodata : { *(.rodata*) }
  . = ALIGN(16);
  __romdata = .;
  .data 0x41000000 : AT(__romdata) {
    __data = .; *(.data*) *(.got*) . = ALIGN(16); __enddata = .;
  }
  .bss (NOLOAD) : {
    __bss = .; *(.bss*) *(COMMON) . = ALIGN(16); __end = .;
  }
  ASSERT(__end < 0x47e00000, "RAM exhausted")
  /DISCARD/ : { *(.comment*) *(.eh_frame*) *(.note*) }
}
