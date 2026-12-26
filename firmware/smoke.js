'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process'),assert=require('node:assert/strict')
const {crc}=require('../gpt'),volume=require('../image')
const [exe,fixture]=process.argv.slice(2)
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-rom-'))
function makeDisk(){
  const theme=fs.readFileSync('EFI/BOOT/MENU.BIN')
  assert.equal(theme[5],5)
  const fat=volume(fs.readFileSync('EFI/BOOT/BOOTAA64.EFI'),theme,[fs.readFileSync(fixture)])
  const count=16384,disk=Buffer.alloc(512*count),table=Buffer.alloc(16384)
  disk[450]=238;disk[510]=85;disk[511]=170;disk.writeUInt32LE(1,454);disk.writeUInt32LE(count-1,458)
  for(const [i,name,lo,hi] of [[0,'esp',2048,10239],[1,'boot_a',10240,12287],[2,'vendor_boot_a',12288,14335],[3,'win',14336,15359]]){
    const e=table.subarray(i*128,i*128+128)
    Buffer.from(i?'a2a0d0ebe5b9334487c068b6b72699c7':'28732ac11ff8d211ba4b00a0c93ec93b','hex').copy(e)
    e[16]=1+i;e.writeBigUInt64LE(BigInt(lo),32);e.writeBigUInt64LE(BigInt(hi),40)
    e.write(name,56,'utf16le')
  }
  for(const [at,other,part] of [[1,count-1,2],[count-1,1,count-33]]){
    const h=disk.subarray(512*at,512*at+92)
    h.write('EFI PART');h.writeUInt32LE(65536,8);h.writeUInt32LE(92,12)
    for(const [i,n] of [[24,at],[32,other],[40,34],[48,count-34],[72,part],[80,128],[84,128]])h.writeUInt32LE(n,i)
    h[56]=9;h.writeUInt32LE(crc(table),88);h.writeUInt32LE(crc(h),16)
    table.copy(disk,part*512)
  }
  disk.set(fat,2048*512)
  disk.write('ANDROID!',10240*512);disk.writeUInt32LE(4,10240*512+40)
  disk.write('VNDRBOOT',12288*512);disk.write('NTFS    ',14336*512+3)
  return disk
}
async function run(bad){
  const disk=makeDisk()
  if(bad)disk[1024]^=1
  const file=path.join(dir,bad?'invalid.img':'mock.img')
  fs.writeFileSync(file,disk)
  const child=spawn(exe,['-M','virt','-cpu','cortex-a72','-m','256','-bios','firmware/Veyra-virt.bin',
    '-L',path.join(path.dirname(exe),'share'),'-device','ramfb','-global','virtio-mmio.force-legacy=false',
    '-drive','if=none,id=d,file='+file.replaceAll(',',',,')+',format=raw,readonly=on',
    '-device','virtio-blk-device,drive=d','-serial','stdio','-display','none','-net','none'],{windowsHide:true})
  let log=''
  child.stdout.on('data',data=>{log+=data;process.stdout.write(data)})
  child.stderr.on('data',data=>process.stderr.write(data))
  const sleep=n=>new Promise(r=>setTimeout(r,n))
  const wait=async token=>{
    for(let i=0;i<200;i++){
      if(log.includes(token))return
      await sleep(50)
    }
    throw Error('Missing '+token)
  }
  try{
    if(bad){
      await wait('No compatible EFI loader')
      assert(log.includes('GPT rejected')&&!log.includes('StartImage'));return
    }
    await wait('GOP frame')
    assert(log.includes('Android boot header v4')&&log.includes('Android vendor boot')&&log.includes('NTFS'))
    await sleep(2000)
    child.stdin.write('s') // Move to Exit. The deadline must restart, still targeting the default.
    await wait('Input')
    const start=Date.now()
    await wait('StartImage 1')
    const delay=Date.now()-start
    assert(delay>4500&&delay<8500,'Idle timer delay '+delay)
    await wait('ReturnImage 1 status 0')
    await sleep(350)
    child.stdin.write('q')
    await wait('ReturnImage 0 status 0')
    console.log('Default loaded after idle for '+delay+' ms. Menu returned.')
  }finally{child.kill()}
}
run(true).then(()=>run(false)).catch(e=>{console.error(e);process.exitCode=1})
