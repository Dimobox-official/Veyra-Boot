'use strict'
// Empty filesystems only. All offsets are relative to the selected partition.
const Formats=(()=>{
  const MiB=1048576,encoder=new TextEncoder()
  const check=(v,msg)=>{if(!v)throw Error(msg)}
  const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength)
  const w=(a,p,n)=>view(a).setUint16(p,n,true),d=(a,p,n)=>view(a).setUint32(p,n,true)
  const put=(a,p,s)=>a.set(encoder.encode(s),p)
  const chunk=new Blob([new Uint8Array(MiB)])
  const large=new Blob(Array(128).fill(chunk))
  function zero(n){
    check(Number.isSafeInteger(n)&&n>=0&&n<=128*1024*MiB,'Размер пустого образа до 128 ГиБ')
    return new Blob([...Array(Math.floor(n/large.size)).fill(large),
      ...Array(Math.floor(n%large.size/MiB)).fill(chunk),chunk.slice(0,n%MiB)])
  }
  function assemble(bytes,pieces){
    let pos=0
    const parts=[]
    for(const [at,data] of pieces.sort((a,b)=>a[0]-b[0])){
      check(at>=pos,'Пересечение структур файловой системы')
      if(at>pos)parts.push(zero(at-pos))
      parts.push(data)
      pos=at+(data.size??data.byteLength)
    }
    parts.push(zero(bytes-pos))
    return new Blob(parts)
  }
  function uuid(){
    const a=crypto.getRandomValues(new Uint8Array(16))
    a[6]=a[6]&15|64;a[8]=a[8]&63|128
    return a
  }
  function fat(bytes,bps,start,label,is32){
    label=label.trim().toUpperCase()
    check(/^[A-Z0-9 _-]{0,11}$/.test(label)&&label!=='NO NAME','Метка FAT до 11 символов A–Z, 0–9, пробел, _ или -')
    const n=bytes/bps,res=is32?32:1,root=is32?0:16384/bps
    check(n<=0xffffffff&&start<=0xffffffff,'Слишком большой адрес или объём FAT')
    const width=is32?4:2
    let spc=1,fs,clusters
    for(;spc*bps<=32768;spc*=2){
      fs=Math.ceil(((n-res-root)+2*spc)*width/(bps*spc+2*width))
      clusters=Math.floor((n-res-root-2*fs)/spc)
      if(clusters<(is32?0x0ffffff0:65525))break
    }
    check(spc*bps<=32768&&clusters>=(is32?65525:4085),
      is32?'Для FAT32 выбери минимум '+(bps===512?34:258)+' МиБ':'Для FAT16 выбери от '+(bps===512?3:17)+' до 2047 МиБ')
    const bs=new Uint8Array(bps),piece=[],name=(label||'NO NAME').padEnd(11)
    bs.set([235,is32?88:60,144]);put(bs,3,'VEYRA   ')
    w(bs,11,bps);bs[13]=spc;w(bs,14,res);bs[16]=2;w(bs,17,is32?0:512)
    if(!is32&&n<=65535)w(bs,19,n);else d(bs,32,n)
    bs[21]=248;w(bs,24,63);w(bs,26,255);d(bs,28,start)
    if(is32){
      d(bs,36,fs);d(bs,44,2);w(bs,48,1);w(bs,50,6)
      const info=new Uint8Array(bps)
      d(info,0,0x41615252);d(info,484,0x61417272);d(info,488,clusters-1);d(info,492,3);d(info,508,0xaa550000)
      piece.push([bps,info],[6*bps,bs],[7*bps,info])
    }else w(bs,22,fs)
    const p=is32?64:36
    bs[p]=128;bs[p+2]=41;bs.set(uuid().subarray(0,4),p+3);put(bs,p+7,name)
    put(bs,p+18,is32?'FAT32   ':'FAT16   ');w(bs,510,0xaa55)
    const markers=new Uint8Array(3*width)
    if(is32){d(markers,0,0xffffff8);d(markers,4,0xfffffff);d(markers,8,0xfffffff)}
    else {w(markers,0,0xfff8);w(markers,2,65535)}
    piece.push([0,bs],[res*bps,markers],[(res+fs)*bps,markers])
    if(label){
      const entry=new Uint8Array(32);put(entry,0,name);entry[11]=8
      piece.push([(res+fs*2)*bps,entry])
    }
    return assemble(bytes,piece)
  }
  // 4 KiB blocks, 256-byte inodes, extents, FILETYPE, no journal.
  // Keep the superblock and GDT backups in every group.
  function ext4(bytes,label){
    const B=4096,blocks=Math.floor(bytes/B)
    check(blocks>=1024,'Минимальный размер ext4 — 4 МиБ')
    check(encoder.encode(label).length<=16&&!label.includes('\0'),'Метка ext4 до 16 байт UTF-8')
    const groups=Math.ceil(blocks/32768),per=Math.ceil(blocks/groups/8)*8
    const inodes=2048,desc=Math.ceil(groups/128),meta=1+desc+2+inodes/16
    const gdt=new Uint8Array(desc*B),sb=new Uint8Array(1024)
    const now=Math.floor(Date.now()/1000),pieces=[]
    function bitmap(limit,used){
      const b=new Uint8Array(B)
      b.fill(255,Math.ceil(limit/8))
      if(limit%8)b[limit>>3]=256-(1<<(limit%8))
      b.fill(255,0,used>>3)
      if(used%8)b[used>>3]|=(1<<(used%8))-1
      return b
    }
    for(let i=0;i<groups;i++){
      const base=i*per,span=Math.min(blocks-base,per),used=meta+(i===0?2:0),allocated=i===0?11:0
      check(span>used,'Недостаточно места в последней группе ext4')
      const at=i*32,bb=base+1+desc
      d(gdt,at,bb);d(gdt,at+4,bb+1);d(gdt,at+8,bb+2)
      w(gdt,at+12,span-used);w(gdt,at+14,inodes-allocated);w(gdt,at+16,i===0?2:0)
      pieces.push([bb*B,bitmap(span,used)],[(bb+1)*B,bitmap(inodes,allocated)])
    }
    d(sb,0,inodes*groups);d(sb,4,blocks);d(sb,12,blocks-meta*groups-2);d(sb,16,inodes*groups-11)
    d(sb,24,2);d(sb,28,2);d(sb,32,per);d(sb,36,per);d(sb,40,inodes);d(sb,48,now)
    w(sb,54,65535);w(sb,56,0xef53);w(sb,58,1);w(sb,60,1);d(sb,64,now)
    d(sb,76,1);d(sb,84,11);w(sb,88,256);d(sb,96,0x42);d(sb,100,2)
    sb.set(uuid(),104);put(sb,120,label);d(sb,264,now)
    const descriptors=new Blob([gdt])
    for(let i=0;i<groups;i++){
      w(sb,90,i)
      pieces.push([i*per*B+(i===0?1024:0),sb.slice()],[(i*per+1)*B,descriptors])
    }
    function directory(ino,mode,block,children){
      const inode=new Uint8Array(256),data=new Uint8Array(B)
      w(inode,0,mode);d(inode,4,B);for(const off of [8,12,16])d(inode,off,now)
      w(inode,26,2+children.length);d(inode,28,8);d(inode,32,0x80000)
      w(inode,40,0xf30a);w(inode,42,1);w(inode,44,4)
      w(inode,56,1);d(inode,60,block);w(inode,128,32);d(inode,144,now)
      let off=0
      const entries=[[ino,'.'],[2,'..'],...children]
      entries.forEach(([id,name],i)=>{
        const len=i===entries.length-1?B-off:Math.ceil((8+name.length)/4)*4
        d(data,off,id);w(data,off+4,len);data[off+6]=name.length;data[off+7]=2;put(data,off+8,name)
        off+=len
      })
      pieces.push([(3+desc)*B+(ino-1)*256,inode],[block*B,data])
    }
    directory(2,0o40755,meta,[[11,'lost+found']])
    directory(11,0o40700,meta+1,[])
    return assemble(bytes,pieces)
  }
  function format(fs,bytes,bps,start,label=''){
    check([512,4096].includes(bps)&&Number.isSafeInteger(bytes)&&bytes%bps===0&&bytes>0&&bytes<=128*1024*MiB,'Объём раздела для форматирования до 128 ГиБ')
    if(fs==='ext4')return ext4(bytes,label)
    if(fs==='FAT16'||fs==='FAT32')return fat(bytes,bps,start,label,fs==='FAT32')
    throw Error('Выбери файловую систему')
  }
  async function identify(blob){
    const a=new Uint8Array(await blob.slice(0,4096).arrayBuffer())
    const str=(i,n)=>String.fromCharCode(...a.slice(i,i+n))
    if(str(0,8)==='ANDROID!')return 'Android boot'
    if(str(0,8)==='VNDRBOOT')return 'Vendor boot'
    if(str(3,8)==='NTFS    ')return 'NTFS'
    if(str(3,8)==='EXFAT   ')return 'exFAT'
    if(str(82,8)==='FAT32   ')return 'FAT32'
    if(str(54,8)==='FAT16   ')return 'FAT16'
    if(a.length>=2048){
      if(view(a).getUint32(1024,true)===0xf2f52010)return 'F2FS'
      if(view(a).getUint16(1080,true)===0xef53)return view(a).getUint32(1120,true)&64?'ext4':'ext2/3/4'
    }
    return '—'
  }
  return {format,identify,zero,uuid}
})()
if(typeof module!=='undefined')module.exports=Formats
