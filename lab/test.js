'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{prepare}=require('./prepare'),{linuxArgs,copies}=require('./run')
const GPT=require('../gpt')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function test(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-test-'))
 const inputs=[]
 for(const [i,sector,format,role] of [[0,512,'ext4','android'],[1,4096,'FAT16','windows']]){
   const g=await GPT.create(32,sector)
   g.edit(-1,role,g.first,g.last,{type:role,fs:format,label:role.toUpperCase()})
   const name=path.join(dir,i+'.img')
   fs.writeFileSync(name,Buffer.from(await g.export().arrayBuffer()))
   inputs.push(name)
 }
 const images=copies(inputs)
 const mode=process.argv[3]||'LINUX'
 const c=spawn(process.argv[2],linuxArgs(images,prepare(),mode),{windowsHide:true})
 let log='',offset=0
 c.stdout.on('data',d=>{log+=d;process.stdout.write(d)})
 c.stderr.pipe(process.stderr)
 async function wait(s){
   for(let j=0;j<250;j++){
     const n=log.indexOf(s,offset)
     if(n>=0){offset=n+s.length;return}
     await sleep(60)
   }
   throw Error('Missing '+s)
 }
 async function send(line){
   for(const ch of line+'\n'){c.stdin.write(ch);await sleep(18)}
 }
 try{
   await wait('Type files')
   assert(log.includes('ext4 at /mnt/disk1p1')&&log.includes('vfat at /mnt/disk2p1'))
   await sleep(400)
   if(mode==='EDITOR'){
     await wait('vi: save with')
     await sleep(600)
     await send(':q!')
     await wait('veyra:/mnt')
   }
   if(mode!=='FILES')await send('files')
   await wait('files> ')
   await send('1');await wait('files> ')
   await send('f test.txt');await sleep(600)
   for(const ch of 'iVeyraTest'){c.stdin.write(ch);await sleep(60)}
   c.stdin.write('\x1b');await sleep(450);await send(':wq')
   await wait('files> ')
   for(const s of ['c 2','t','2','v','t','x 2','t','d moved','1','v']){
     await send(s);await wait('files> ')
   }
   assert(log.includes('File copied and verified.')&&log.includes('File moved and verified.'))
   await send('q');await sleep(200)
   await send('test ! -f disk1p1/test.txt && echo source-gone')
   await wait('\nsource-gone')
   await send('exit');await wait('Power down')
   const result=fs.readFileSync(images[1])
   assert(result.includes('VeyraTest'))
   assert(!fs.readFileSync(inputs[1]).includes('VeyraTest'))
   console.log('Cross-volume copy and cut passed.')
 }finally{c.kill()}
}
test().catch(err=>{console.error(err);process.exitCode=1})
