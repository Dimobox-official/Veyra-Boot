'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const GPT=require('./gpt')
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
  assert.equal(GPT.crc(Buffer.from('123456789')),0xcbf43926)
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
