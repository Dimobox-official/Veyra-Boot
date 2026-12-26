'use strict'
// Virtual tree. Only relative paths, directories and regular file contents survive import.
const Archive=(()=>{
 const MiB=1048576,utf=new TextDecoder('utf-8',{fatal:true}),enc=new TextEncoder()
 const check=(ok,msg='Повреждённый или неподдерживаемый архив')=>{if(!ok)throw Error(msg)}
 const read=async(blob,start,size)=>new Uint8Array(await blob.slice(start,start+size).arrayBuffer())
 const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
 const u16=(b,i)=>dv(b).getUint16(i,true),u32=(b,i)=>dv(b).getUint32(i,true)
 const str=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n))
 function valid(path){
   const parts=path.split('/')
   check(path.length<=1024&&parts.length<=48&&parts.every(s=>s.length&&s.length<=255&&!/[\\:*?"<>|\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[. ]$/.test(s)&&!/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(s)),'Неподдерживаемое имя или путь')
   return path
 }
 function put(tree,path,blob=null){
   const parts=valid(path).split('/')
   let p=''
   for(let i=0;i<parts.length;i++){
     p+=(i?'/':'')+parts[i]
     const value=i===parts.length-1?blob:null
     if(tree.has(p))check(value===null&&tree.get(p)===null,'Конфликт имён • '+p)
     else tree.set(p,value)
     check(tree.size<=20000,'До 20 000 объектов на источник')
   }
 }
 const materialize=async entry=>entry instanceof Blob?entry:entry.load()
 async function inflate(blob,format,max){
   const reader=blob.stream().pipeThrough(new DecompressionStream(format)).getReader()
   let total=0,chunks=[]
   try{
     while(true){
       const {done,value}=await reader.read()
       if(done)break
       total+=value.length
       check(total<=max,'Превышен лимит распаковки')
       chunks.push(value)
     }
   }finally{await reader.cancel().catch(()=>{})}
   return new Blob(chunks)
 }
 async function unzip(file){
   const tail=await read(file,Math.max(0,file.size-65557),65557)
   let i=tail.length-22
   while(i>=0&&(u32(tail,i)!==0x06054b50||i+22+u16(tail,i+20)!==tail.length))i--
   check(i>=0&&!u32(tail,i+4))
   const count=u16(tail,i+10),len=u32(tail,i+12),off=u32(tail,i+16)
   check(count<=20000&&len<=16*MiB&&off+len<=file.size-tail.length+i,'Слишком большой ZIP или ZIP64')
   const dir=await read(file,off,len),tree=new Map()
   let p=0
   for(let j=0;j<count;j++){
     check(p+46<=len&&u32(dir,p)===0x02014b50)
     const mode=u16(dir,p+10),crc=u32(dir,p+16),compressed=u32(dir,p+20),size=u32(dir,p+24)
     const n=u16(dir,p+28),at=u32(dir,p+42),flags=u16(dir,p+8)
     check(p+46+n<=len&&at+30<=off&&!(flags&1)&&[0,8].includes(mode),'Нужен ZIP без пароля, Store или Deflate')
     const name=utf.decode(dir.subarray(p+46,p+46+n))
     p+=46+n+u16(dir,p+30)+u16(dir,p+32)
     if(name.endsWith('/')){put(tree,name.slice(0,-1));continue}
     put(tree,name,{size,async load(){
       check(mode===8?size<=128*MiB&&compressed<=129*MiB:size<=256*MiB&&compressed===size,'Превышен лимит файла в ZIP')
       const h=await read(file,at,30)
       check(u32(h,0)===0x04034b50&&u16(h,8)===mode)
       const start=at+30+u16(h,26)+u16(h,28)
       check(start+compressed<=off)
       const raw=file.slice(start,start+compressed)
       const blob=mode===8?await inflate(raw,'deflate-raw',size):raw
       check(blob.size===size&&(await checksum(blob))===crc,'Ошибка CRC файла '+name)
       return blob
     }})
   }
   check(p===len)
   return tree
 }
 async function checksum(blob){
   let state=0
   for(let pos=0;pos<blob.size;pos+=MiB)state=GPT.crc(await read(blob,pos,MiB),state)
   return state
 }
 async function zip(tree){
   const chunks=[],dir=[],end=new Uint8Array(22)
   const w=(b,p,x)=>dv(b).setUint16(p,x,true),d=(b,p,x)=>dv(b).setUint32(p,x,true)
   let off=0,length=0
   check(tree.size<=20000)
   for(const [path,item] of tree){
     const name=enc.encode(valid(path)+(item?'':'/')),size=item?.size||0
     check(off+size+30+name.length<=256*MiB,'Экспорт ZIP до 256 МиБ')
     const file=item?await materialize(item):new Blob()
     const h=new Uint8Array(30),c=new Uint8Array(46)
     d(h,0,0x04034b50);w(h,4,20);w(h,6,2048);w(h,12,33)
     d(h,14,await checksum(file));d(h,18,size);d(h,22,size);w(h,26,name.length)
     d(c,0,0x02014b50);w(c,4,20);c.set(h.subarray(4),6);d(c,42,off)
     if(!item)d(c,38,16)
     chunks.push(h,name,file);dir.push(c,name)
     off+=30+name.length+size;length+=46+name.length
   }
   d(end,0,0x06054b50);w(end,8,tree.size);w(end,10,tree.size);d(end,12,length);d(end,16,off)
   return new Blob([...chunks,...dir,end],{type:'application/zip'})
 }
 async function cpio(blob){
   check(blob.size<=64*MiB,'Ramdisk больше 64 МиБ')
   if(u16(await read(blob,0,2),0)===0x8b1f)blob=await inflate(blob,'gzip',64*MiB)
   const b=await read(blob,0,blob.size),tree=new Map(),align=x=>Math.ceil(x/4)*4
   let p=0,skipped=0
   while(p+110<=b.length){
     check(str(b,p,6)==='070701','Поддерживается ramdisk newc CPIO без сжатия или gzip')
     const field=n=>{const s=str(b,p+6+n*8,8);check(/^[0-9a-f]{8}$/i.test(s));return parseInt(s,16)}
     const kind=field(1)&0xf000,size=field(6),n=field(11),a=p+110,start=align(a+n)
     check(n>0&&n<=1027&&start+size<=b.length&&!b[a+n-1])
     const name=utf.decode(b.subarray(a,a+n-1)).replace(/^\.\//,'')
     if(name==='TRAILER!!!')return {tree,skipped}
     if(name&&name!=='.'){
       if(kind===0x4000)put(tree,name)
       else if(kind===0x8000)put(tree,name,blob.slice(start,start+size))
       else skipped++
     }
     p=align(start+size)
   }
   throw Error('Нет конца CPIO')
 }
 async function fat(file,h,wide){
   const sector=u16(h,11),block=h[13],reserved=u16(h,14),copies=h[16],entries=u16(h,17)
   const sectors=u16(h,19)||u32(h,32),len=u16(h,22)||u32(h,36)
   const root=sector*(reserved+copies*len),data=root+Math.ceil(entries*32/sector)*sector
   const cluster=block*sector,unit=wide?4:2,tree=new Map(),used=new Set()
   check([512,1024,2048,4096].includes(sector)&&block&&!(block&(block-1))&&reserved&&copies&&sectors*sector<=file.size&&len&&len*sector<=32*MiB&&data<sectors*sector,'Неподдерживаемая геометрия FAT')
   const table=await read(file,reserved*sector,len*sector)
   let visited=0
   function chain(id,size){
     const parts=[]
     let bytes=0
     while(id<(wide?0xffffff8:65528)){
       const pos=data+(id-2)*cluster
       check(id>=2&&(id+1)*unit<=table.length&&pos+cluster<=sectors*sector&&!used.has(id)&&used.size<262144,'Неверная или слишком длинная цепочка FAT')
       used.add(id)
       parts.push(file.slice(pos,pos+cluster));bytes+=cluster
       id=wide?u32(table,id*4)&0xfffffff:u16(table,id*2)
     }
     check(size===undefined?bytes<=8*MiB:size<=bytes)
     return new Blob(parts).slice(0,size??bytes)
   }
   async function directory(blob,prefix){
     visited+=blob.size;check(visited<=32*MiB,'Слишком много каталогов')
     const b=await read(blob,0,blob.size)
     let suffix='',next=0,sum=0
     for(let i=0;i+32<=b.length&&b[i];i+=32){
       const a=b.subarray(i,i+32)
       if(a[0]===229){suffix='';next=0;continue}
       if(a[11]===15){
         if(a[0]&64){suffix='';next=a[0]&31;sum=a[13]}
         check(next>0&&next===(a[0]&31)&&sum===a[13])
         next--
         suffix=String.fromCharCode(...[1,3,5,7,9,14,16,18,20,22,24,28,30].map(j=>u16(a,j))).split(/[\0\uffff]/)[0]+suffix
         continue
       }
       if(suffix)check(!next&&sum===a.subarray(0,11).reduce((s,v)=>(((s&1)<<7)+(s>>1)+v)&255,0))
       const short=str(a,0,8).trimEnd(),ext=str(a,8,3).trimEnd()
       const name=suffix||short+(ext?'.'+ext:'')
       suffix='';next=0
       if(a[11]&8||short==='.'||short==='..')continue
       check(!name.includes('/'))
       const id=u16(a,26)+(wide?u16(a,20)*65536:0),size=u32(a,28),path=prefix+name
       if(a[11]&16){put(tree,path);await directory(chain(id),path+'/')}
       else put(tree,path,size?chain(id,size):new Blob())
     }
   }
   await directory(wide?chain(u32(h,44)):file.slice(root,root+entries*32),'')
   return tree
 }
 function detect(tree){
   let android=false,windows=false,recovery=false
   for(const key of tree.keys()){
     if(/(^|\/)(system\/build\.prop|build\.prop|system\/framework|android-info\.txt|EFI\/Android|META-INF\/com\/android|system\.img|vendor_boot\.img)(\/|$)/i.test(key))android=true
     if(/(^|\/)(Windows\/System32|EFI\/Microsoft\/Boot|bootmgfw\.efi|sources\/install\.(wim|esd))(\/|$)/i.test(key))windows=true
     if(/(^|\/)(recovery\.fstab|sbin\/recovery|system\/bin\/recovery|init\.recovery\.[^/]+\.rc)$/i.test(key))recovery=true
   }
   return android&&windows?'multi':windows?'windows':recovery?'recovery':android?'android':'other'
 }
 async function open(file,name){
   const h=await read(file,0,8192),type=await Formats.identify(file)
   let tree=new Map(),format=type,kind
   const sector=[512,4096].find(s=>str(h,s,8)==='EFI PART')
   if(sector){
     const g=await GPT.open(file,sector)
     for(const r of g.list()){
       const blob=g.partition(r.slot)
       const title=(r.name||'Раздел').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')
       put(tree,(r.slot+1)+' · '+title+'.img',blob)
     }
     format='GPT · открой раздел отдельно'
   }else if(str(h,0,2)==='PK'){tree=await unzip(file);format='ZIP'}
   else if(type==='Android boot'||str(h,0,6)==='070701'||/\.cpio(\.gz)?$/i.test(name)){
     let ram=file
     if(type==='Android boot'){
       const b=await BootCheck.inspect(file),start=b.page*(1+Math.ceil(b.kernel/b.page))
       check(b.ramdisk,'Нет ramdisk в образе')
       ram=file.slice(start,start+b.ramdisk)
     }
     const result=await cpio(ram);tree=result.tree
     format='CPIO'+(result.skipped?' · пропущено ссылок и спецфайлов '+result.skipped:'')
     if(type==='Android boot')kind=detect(tree)==='recovery'||/recovery/i.test(name)?'recovery':'android'
   }else if(type==='FAT16'||type==='FAT32')tree=await fat(file,h,type==='FAT32')
   else throw Error('Формат '+type+' не открывается в Studio. Для ext4, NTFS, exFAT и F2FS используй Linux Files на ПК.')
   return {name,tree,format,kind:kind||detect(tree)}
 }
 return {put,valid,materialize,zip,open,detect}
})()
