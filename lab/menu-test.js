'use strict'
const {spawn}=require('node:child_process')
const assert=require('node:assert/strict')
const exe=process.argv[2]
const vm=spawn(exe,[...require('./menu')(exe),'-display','none'],{windowsHide:true})
let text='',offset=0
vm.stdout.on('data',d=>text+=d)
vm.stderr.pipe(process.stderr)
const sleep=n=>new Promise(r=>setTimeout(r,n))
async function wait(s){
 for(let i=0;i<200;i++){
  const n=text.indexOf(s,offset)
  if(n>=0){offset=n+s.length;return}
  await sleep(50)
 }
 throw Error('Missing '+s+' in '+text)
}
;(async()=>{
 try{
   await wait('GOP frame')
   for(const c of 'twww  '){
     vm.stdin.write(c)
     await wait('Input')
     await sleep(150)
   }
   await wait('System reset')
   await wait('Veyra firmware 0.4')
   await wait('GOP frame')
   for(const c of 'tssss  '){
     vm.stdin.write(c)
     await wait('Input')
     await sleep(150)
   }
   await wait('VEYRA_OPEN_LINUX')
   await wait('System off')
   await sleep(500)
   assert.equal(vm.exitCode,0)
   console.log('ROM restart and Linux hand-off signal + VM power off OK')
 }finally{vm.kill()}
})().catch(err=>{console.error(err);process.exitCode=1})
