'use strict'
// LLD emits ARMNT for Thumb-2. UEFI identifies 32-bit Thumb images as ARMTHUMB_MIXED.
const fs=require('node:fs'),filename=process.argv[2]
const b=fs.readFileSync(filename)
const p=b.readUInt32LE(60)
if(b.readUInt32LE(p)!==0x4550||b.readUInt16LE(p+4)!==0x1c4||b.readUInt16LE(p+24)!==0x10b||b.readUInt16LE(p+92)!==10||!(b.readUInt32LE(p+40)&1))throw Error('Expected unsigned ARMNT Thumb EFI application')
b.writeUInt16LE(0x1c2,p+4)
fs.writeFileSync(filename,b)
