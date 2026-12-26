'use strict'
// FAT16 volume. Keep the FAT length fixed and scale the cluster size.
function volume(efi,theme,targets=[],arm32=false) {
  const files=[[arm32?'BOOTARM EFI':'BOOTAA64EFI',efi,2],['MENU    BIN',theme,3]]
  for(let i=0;i<2;i++){
    if(!targets[i])continue
    const data=targets[i]
    if(data.length===efi.length&&data.every((v,n)=>v===efi[n]))throw Error('Нельзя запускать меню из самого себя')
    files.push(['TARGET'+(i+1)+' EFI',data,4+i])
    theme=new Uint8Array(theme)
    const pos=16+104*i
    theme.fill(0,pos,pos+101)
    theme.set(new TextEncoder().encode('\\EFI\\BOOT\\TARGET'+(i+1)+'.EFI'),pos)
    files[1][1]=theme
  }
  for(const [name,data] of files){
    if(name==='MENU    BIN')continue
    const pe=new DataView(data.buffer,data.byteOffset,data.byteLength)
    const offset=data.length>=64?pe.getUint32(60,true):0
    if(offset<64||offset+94>data.length||pe.getUint16(0,true)!==0x5a4d||pe.getUint32(offset,true)!==17744||pe.getUint16(offset+4,true)!==(arm32?0x1c2:0xaa64)||pe.getUint16(offset+24,true)!==(arm32?0x10b:0x20b)||pe.getUint16(offset+92,true)!==10) throw Error('Нужен EFI '+(arm32?'ARM32':'ARM64')+' • '+name)
  }
  let spc=1
  while(files.reduce((n,f)=>n+Math.ceil(f[1].length/(512*spc)),2)>8192-Math.ceil(97/spc))spc*=2
  if(spc>32)throw Error('Образ больше 128 МиБ')
  const sectors=8192*spc,b=new Uint8Array(sectors*512), d=new DataView(b.buffer)
  const put=(p,s)=>b.set(new TextEncoder().encode(s),p)
  const u16=(p,v)=>d.setUint16(p,v,true), u32=(p,v)=>d.setUint32(p,v,true)
  b.set([235,60,144]); put(3,'VEYRA   ')
  u16(11,512); b[13]=spc;u16(14,1); b[16]=2; u16(17,512)
  if(sectors<65536)u16(19,sectors);else u32(32,sectors)
  b[21]=248;u16(22,32);u16(24,32);u16(26,64);b[36]=128;b[38]=41
  u32(39,0x56595231);put(43,'VEYRA      ');put(54,'FAT16   ');u16(510,0xaa55)
  const root=65*512, sector=n=>(97+(n-2)*spc)*512
  function entry(at,name,cluster,attr=16,len=0){
    put(at,name.padEnd(11)); b[at+11]=attr; u16(at+26,cluster);u32(at+28,len)
    for(const i of [16,18,24]) u16(at+i,0x5821)
  }
  function fat(n,v){for(const i of [1,33]) u16(512*i+n*2,v)}
  fat(0,0xfff8);fat(1,65535)
  entry(root,'VEYRA',0,8);entry(root+32,'EFI',2)
  for(const n of [2,3]){
    fat(n,65535);entry(sector(n),'.',n);entry(sector(n)+32,'..',n===2?0:2)
  }
  entry(sector(2)+64,'BOOT',3)
  let next=4
  let index=2
  for(const [name,data] of files){
    entry(sector(3)+32*index++,name,next,32,data.length)
    const end=next+Math.ceil(data.length/(512*spc))
    b.set(data,sector(next))
    while(next<end){fat(next,next+1===end?65535:next+1);next++}
  }
  return b
}
if(typeof module!=='undefined') module.exports=volume

