'use strict'
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib')
const GPT=require('./gpt')
function recovery(text,gz){
 const cpio=[],pad=b=>{cpio.push(b,Buffer.alloc((4-b.length%4)%4))}
 function record(name,data,mode){
   const b=Buffer.from(data)
   const hex=x=>x.toString(16).padStart(8,'0')
   pad(Buffer.from('070701'+[1,mode,0,0,1,0,b.length,0,0,0,0,name.length+1,0].map(hex).join('')+name+'\0'))
   pad(b)
 }
 record('etc/recovery.fstab',text,0o100644)
 record('link','../etc',0o120777)
 record('TRAILER!!!','',0)
 const ram=gz?zlib.gzipSync(Buffer.concat(cpio)):Buffer.concat(cpio)
 const image=Buffer.alloc(4096+Math.ceil(ram.length/2048)*2048)
 image.write('ANDROID!');image.writeUInt32LE(512,8);image.writeUInt32LE(ram.length,16);image.writeUInt32LE(2048,36)
 ram.copy(image,4096);return image
}
function zip(name,str){
 const buf=Buffer.from(str),raw=zlib.deflateRawSync(buf),n=Buffer.from(name)
 const h=Buffer.alloc(30),c=Buffer.alloc(46),end=Buffer.alloc(22)
 h.writeUInt32LE(0x04034b50);h.writeUInt16LE(8,8);h.writeUInt32LE(GPT.crc(buf),14)
 h.writeUInt32LE(raw.length,18);h.writeUInt32LE(buf.length,22);h.writeUInt16LE(n.length,26)
 c.writeUInt32LE(0x02014b50);h.copy(c,6,4)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10)
 end.writeUInt32LE(c.length+n.length,12);end.writeUInt32LE(30+n.length+raw.length,16)
 return Buffer.concat([h,n,raw,c,n,end])
}
;(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true})
 try{
 const p=await b.newPage({viewport:{width:480,height:854}})
 p.setDefaultTimeout(4500)
 const errors=[]
 p.on('pageerror',e=>errors.push(String(e)))
 p.on('dialog',d=>d.accept())
 await p.goto(require('node:url').pathToFileURL(path.resolve('Veyra.html')).href)
 await p.click('#filesTab')
 const file=(name,buffer)=>({name,buffer,mimeType:'application/octet-stream'})
 const g=await GPT.create(12,512)
 g.edit(-1,'data',g.first,g.last,{type:'android',fs:'FAT16',label:'DATA'})
 await p.setInputFiles('#openImages',[
 file('Lineage.zip',zip('system/build.prop','example=1')),
 file('Win.zip',zip('Windows/System32/info.ini','Win')),
 file('recovery.img',recovery('first',true)),
 file('recovery2.img',recovery('second',false)),
 file('disk.img',Buffer.from(await g.export().arrayBuffer())),
 file('UEFI.img',fs.readFileSync('Veyra-ARM64.img'))])
 const source=n=>p.locator('#sources button').nth(n-1).click()
 const entry=name=>p.locator('.entry button').filter({hasText:name}).first().click()
 const info=()=>p.innerText('#fileInfo')
 await p.waitForFunction(()=>!document.querySelector('#manager').inert)
 assert.equal(await p.locator('#sources button').count(),6,await info())
 assert.match(await p.innerText('#sources'),/Android.*Lineage[\s\S]*Windows.*Win[\s\S]*Recovery 1[\s\S]*Recovery 2/)
 await entry('EFI');await entry('BOOT')
 assert.match(await p.innerText('#listing'),/BOOTAA64.EFI/)
 await source(5);await entry('data.img')
 await p.waitForFunction(()=>document.querySelectorAll('#sources button').length===7)
 await source(3);await entry('etc');await p.check('.entry input');await p.click('#copyItems')
 await source(4);await p.click('#pasteItems')
 await entry('recovery.fstab')
 assert.equal(await p.inputValue('#fileBody'),'first')
 await p.fill('#fileBody','edited');await p.click('#commitText')
 await source(1);await entry('system');await p.check('.entry input');await p.click('#cutItems')
 await source(2);await p.click('#pasteItems')
 assert.match(await p.innerText('#listing'),/build.prop/)
 await source(1);assert.match(await p.innerText('#listing'),/пуста/)
 await source(2);await entry('build.prop')
 assert.equal(await p.inputValue('#fileBody'),'example=1')
 await p.click('#cancelText')
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#zipTree')])
 await p.setInputFiles('#openImages',await download.path())
 await p.fill('#finder','build.prop')
 await entry('build.prop');assert.equal(await p.inputValue('#fileBody'),'example=1')
 await p.click('#cancelText')
 for(const [width,height] of [[320,600],[480,854],[854,480],[1024,840]]){
   await p.setViewportSize({width,height})
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
 }
 await p.setInputFiles('#openImages',file('bad.zip',zip('../bad','')))
 await p.waitForFunction(()=>document.querySelector('#fileInfo').textContent.includes('имя'))
 assert.deepEqual(errors,[])
 console.log('Explorer: FAT/GPT, Deflate ZIP, Android/Windows icons, two recovery ramdisks, copy/cut, edit, export/reopen, unsafe path rejection, 320–1024 px passed.')
 }catch(err){const p=b.contexts()[0]?.pages()[0];if(p)console.error((await p.innerText('#manager')).slice(0,900));throw err}
 finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
