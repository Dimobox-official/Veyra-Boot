const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-'))
const [exe,bios,fixture,arch]=process.argv.slice(2)
const arm=arch==='arm32'
let image=arm?'Veyra-ARM32.img':'Veyra-ARM64.img'
const extra=[]
if(fixture){
  const marker=fs.readFileSync(fixture)
  const b=require('./image')(fs.readFileSync(arm?'EFI/BOOT/BOOTARM.EFI':'EFI/BOOT/BOOTAA64.EFI'),fs.readFileSync('EFI/BOOT/MENU.BIN'),[marker],arm)
  image=path.join(dir,'test.img')
  fs.writeFileSync(image,b)
  // Second volume has only a known path, absent from the theme.
  const other=Buffer.from(require('./image')(marker,fs.readFileSync('EFI/BOOT/MENU.BIN'),[],arm))
  other.write('DROID1     ',97*512+64)
  other.write('BOOT    EFI',98*512+64)
  const secondary=path.join(dir,'secondary.img')
  fs.writeFileSync(secondary,other)
  extra.push('-drive','if=none,file='+secondary.replaceAll(',',',,')+',format=raw,readonly=on,id=other','-device','usb-storage,drive=other,bootindex=2')
}
const child=require('node:child_process').spawn(exe,[
  '-machine',arm?'virt,highmem=off':'virt','-cpu',arm?'cortex-a7':'cortex-a72','-m','768','-bios',bios,'-L',path.dirname(bios),
  '-device','ramfb','-device','qemu-xhci','-device','usb-kbd','-net','none',
  '-drive','if=none,file='+image.replaceAll(',',',,')+',format=raw,readonly=on,id=vol',
  '-device','usb-storage,drive=vol,bootindex=1',...extra,'-display','none','-serial','none','-qmp','stdio'
],{windowsHide:true,stdio:['pipe','pipe','inherit']})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let i=0
const waiting=new Map()
function qmp(execute,args={}){
  return new Promise((resolve,reject)=>{
    waiting.set(++i,{resolve,reject})
    child.stdin.write(JSON.stringify({execute,arguments:args,id:i})+'\n')
  })
}
async function shot(marker=false){
  const filename=path.join(dir,'screen.ppm')
  await qmp('screendump',{filename})
  const b=fs.readFileSync(filename)
  let count=0,y=0
  const head=b.toString('ascii',0,40).match(/^P6\s+(\d+)\s+(\d+)\s+255\s/)
  if(!head)throw Error('PPM')
  const w=Number(head[1]),h=Number(head[2])
  if(marker)return b[head[0].length]===250&&b[head[0].length+2]===199
  for(let n=head[0].length;n<b.length;n+=3){
    if(b[n]>165&&b[n]<195&&b[n+1]>240&&b[n+2]>100&&b[n+2]<135){
      y+=Math.floor((n-head[0].length)/(3*w));count++
    }
  }
  return count>2000?y/count/h:0
}
async function test(){
  await qmp('qmp_capabilities')
  let first=0
  for(let j=0;j<40&&!first;j++){await sleep(1000);first=await shot()}
  if(!first)throw Error('No default theme detected')
  await qmp('send-key',{keys:[{type:'qcode',data:'down'}]})
  await sleep(1000)
  const second=await shot()
  if(second-first<0.08)throw Error('Selection never moved')
  console.log(arm?'ARM32':'ARM64','UEFI menu OK. Highlight moved from',first,'to',second)
  if(fixture){
    await qmp('send-key',{keys:[{type:'qcode',data:'ret'}]})
    await sleep(900)
    if(!await shot(true))throw Error('Child did not run')
    await sleep(3000)
    if(Math.abs(await shot()-second)>.01)throw Error('Menu did not resume')
    console.log('Cross-volume autodetection, EFI chainload and return OK')
  }
  await qmp('quit')
}
console.log(dir)
const timer=setTimeout(()=>{child.kill();process.exitCode=1},120000)
child.on('exit',code=>{clearTimeout(timer);if(code)process.exitCode=1})
require('node:readline').createInterface({input:child.stdout}).on('line',line=>{
  const msg=JSON.parse(line)
  if(msg.QMP)test().catch(err=>{console.error(err);process.exitCode=1;child.kill()})
  else if(msg.id){
    const cb=waiting.get(msg.id);waiting.delete(msg.id)
    if(msg.error)cb.reject(msg.error);else cb.resolve(msg.return)
  }
})

