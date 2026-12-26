'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const GPT=require('./gpt')
const BootCheck=require('./boot-check')
const Formats=require('./formats')
function sample(size){
  const b=Buffer.alloc(size*256)
  b[450]=238;b[510]=85;b[511]=170
  for(const [at,other,pos] of [[1,255,2],[255,1,255-16384/size]]){
    const h=b.subarray(at*size,at*size+92)
    h.write('EFI PART');h.writeUInt32LE(65536,8);h.writeUInt32LE(92,12)
    for(const [i,n] of [[24,at],[32,other],[40,34],[48,222],[72,pos],[80,128],[84,128]])h.writeUInt32LE(n,i)
    h[56]=1
    h.writeUInt32LE(GPT.crc(Buffer.alloc(16384)),88);h.writeUInt32LE(GPT.crc(h),16)
  }
  return b
}
async function test(){
  for(let v=0;v<=4;v++){
    const b=Buffer.alloc(16384)
    b.write('ANDROID!');b.writeUInt32LE(1024,8);b.writeUInt32LE(v,40)
    if(v<3)b.writeUInt32LE(2048,36)
    if(v)b.writeUInt32LE([0,1648,1660,1580,1584][v],v<3?1644:20)
    b.write('AVBf',b.length-64)
    const r=await BootCheck.inspect(new Blob([b]))
    assert.equal(r.version,v);assert(r.footer)
    await assert.rejects(BootCheck.edit(new Blob([b]),'test'))
    b.fill(0,b.length-64)
    const changed=await BootCheck.edit(new Blob([b]),'a'.repeat(700),v<3?'board':'')
    const reread=await BootCheck.inspect(changed)
    assert.equal(reread.cmdline,'a'.repeat(700))
    assert.deepEqual(Buffer.from(await changed.slice(r.page).arrayBuffer()),b.subarray(r.page))
    await assert.rejects(BootCheck.edit(new Blob([b]),'b'.repeat(1536)))
    await assert.rejects(BootCheck.inspect(new Blob([b.subarray(0,2000)])))
    b.writeUInt32LE(0,8)
    await assert.rejects(BootCheck.inspect(new Blob([b])))
  }
  for(const name of ['Veyra-ARM64.img','EFI/BOOT/BOOTAA64.EFI']){
    await assert.rejects(BootCheck.inspect(new Blob([fs.readFileSync(name)])))
  }
  for(const [soc,family] of [['sm7150','Qualcomm'],['mt6893','MediaTek'],['kirin990','HiSilicon'],['exynos2100','Samsung'],['ums512','Unisoc']]){
    const p=BootCheck.phone({properties:{'ro.board.platform':soc}})
    assert(p.family.includes(family))
    assert.equal(p.port,'нет проверенного порта Veyra')
  }
  console.log('Android boot v0-v4, truncated, non-boot and five SoC identification tests passed.')
  assert.equal(GPT.crc(Buffer.from('123456789')),0xcbf43926)
  for(const sector of [512,4096]){
    const g=await GPT.create(128,sector),unit=1048576/sector
    const left=g.edit(-1,'Android',unit,33*unit-1,{type:'android',fs:'ext4',label:'Android'})
    const right=g.edit(-1,'Windows',33*unit,65*unit-1,{type:'windows',fs:'FAT16',label:'WINDOWS'})
    const original=g.export()
    const reopened=await GPT.open(original,sector)
    assert.equal(reopened.layout()[0].type,'android')
    assert.equal(await Formats.identify(reopened.partition(left)),'ext4')
    assert.equal(await Formats.identify(reopened.partition(right)),'FAT16')
    const merge={type:'linux',fs:'ext4',merge:true}
    assert.throws(()=>g.edit(left,'bad',unit,65*unit-1,{...merge,fs:'FAT16',label:'X'.repeat(12)}))
    assert.equal(g.list().length,2)
    g.edit(left,'Linux',unit,65*unit-1,merge)
    assert.equal(g.list().length,1)
    assert.equal(g.partition(left).size,64*1048576)
    assert.equal((await GPT.open(g.export(),sector)).layout()[0].type,'linux')
    g.undo();assert.equal(g.list().length,2)
    g.redo();assert.equal(g.list().length,1)
    g.edit(left,null);assert.equal(g.list().length,0)
    g.undo();assert.equal(g.list().length,1)
    assert.equal((await GPT.open(original,sector)).list().length,2)
    g.edit(-1,'gap',66*unit,g.last,{type:'efi'})
    assert.throws(()=>g.edit(left,'bad',unit,g.last,merge))
    assert.equal(g.list().length,2)
    assert.equal(await Formats.identify(Formats.format('FAT32',320*1048576,sector,unit,'ESP')),'FAT32')
    assert.throws(()=>Formats.format('FAT32',2*1048576,sector,unit))
  }
  console.log('New GPT, format, merge, rollback, undo/redo and reopen passed.')
  for(const s of [512,4096]){
    const source=sample(s),file=new Blob([source]),g=await GPT.open(file,s)
    g.edit(-1,'ОС',34,60);g.edit(-1,'data',61,100)
    assert.throws(()=>g.edit(0,'os',34,61))
    assert.throws(()=>g.edit(0,'os',35,55))
    assert.throws(()=>g.edit(-1,'bad',101,223))
    g.edit(0,'Тест',34,55);g.edit(1,null)
    const result=g.export()
    assert.equal(result.size,file.size)
    assert.deepEqual((await GPT.open(result,s)).list(),[{slot:0,name:'Тест',start:34,end:55}])
    assert.equal((await GPT.open(file,s)).list().length,0)
    for(const at of [s+16,2*s,255*s-1,255*s+16]){
      const broken=Buffer.from(source);broken[at]^=1
      await assert.rejects(GPT.open(new Blob([broken]),s))
    }
  }
  const b=fs.readFileSync('Veyra-ARM64.img')
  assert.equal(b.length,4194304);assert.equal(b.readUInt16LE(510),0xaa55)
  assert.deepEqual(b.subarray(512,33*512),b.subarray(33*512,65*512))
  const sector=n=>(95+n)*512
  for(const [i,file] of [[2,'BOOTAA64.EFI'],[3,'MENU.BIN']]){
    const entry=sector(3)+32*i
    assert.equal(b.toString('ascii',entry,entry+11),file.split('.')[0].padEnd(8)+file.split('.')[1])
    let n=b.readUInt16LE(entry+26),parts=[]
    while(n!==65535){
      assert(n>=4&&n<8097&&parts.length<8097)
      parts.push(b.subarray(sector(n),sector(n)+512));n=b.readUInt16LE(512+n*2)
    }
    assert.deepEqual(Buffer.concat(parts).subarray(0,b.readUInt32LE(entry+28)),fs.readFileSync('EFI/BOOT/'+file))
  }
  console.log('GPT 512/4096, CRC, overlap, FAT16 and payload checks passed.')
}
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1})
module.exports=sample
