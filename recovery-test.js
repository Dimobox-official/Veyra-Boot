'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {run,validateBoot}=require('./recovery')
async function test(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'Veyra-mock-'))
 process.env.LOCALAPPDATA=root
 const local=['one.img','two.img'].map((name,i)=>{
   const b=Buffer.alloc(16384)
   b.write('ANDROID!');b.writeUInt32LE(1024,8);b.writeUInt32LE(128,16);b.writeUInt32LE(2048,36);b[2050]=i
   const dest=path.join(root,name);fs.writeFileSync(dest,b);return dest
 })
 const calls=[],store=new Map()
 const mock={
   adb(args){
     calls.push(args)
     if(args[0]==='get-serialno')return 'SIM'
     if(args[3]==='getprop')return 'mock'
     if(args[3]==='stat')return '16384'
     if(args[3]?.startsWith('if '))return store.size?'exists':'free'
     if(args[2]==='push')store.set(args[4],fs.readFileSync(args[3]))
     if(args[2]==='pull')fs.writeFileSync(args[4],store.get(args[3]))
     return ''
   },
   fastboot(args){
     calls.push(args)
     if(args[0]==='devices')return 'SIM fastboot'
     if(args[2]==='getvar')return args[3]+': '+({product:'mock',unlocked:'yes','is-userspace':'no'}[args[3]])
     if(args[2]==='boot')assert.equal(fs.readFileSync(args[3])[2050],1)
     return ''
   }
 }
 const answers=[...local,'STORE mock','BOOTLOADER mock','RAM recovery2.img']
 const ask=async()=>answers.shift()
 await run(ask,mock,'S');await run(ask,mock,'V');await run(ask,mock,'2')
 assert(calls.some(args=>args[2]==='boot'))
 assert(!calls.some(args=>args.includes('flash')||args.includes('erase')))
 assert.throws(()=>validateBoot('wrong','yes','no','mock'))
 assert.throws(()=>validateBoot('mock','no','no','mock'))
 assert.throws(()=>validateBoot('mock','yes','yes','mock'))
 store.get('/sdcard/Veyra/recovery.img')[2050]=5
 await assert.rejects(run(ask,mock,'1'),/изменился/)
 console.log('Mock recovery pairing, RAM selection and rejection OK')
}
test().catch(err=>{console.error(err);process.exitCode=1})
