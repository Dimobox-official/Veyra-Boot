'use strict'
// Edits GPT metadata in a new Blob. No block device or filesystem writes.
const GPT=(()=>{
  function check(ok,msg='Повреждённая или неподдерживаемая GPT'){if(!ok) throw Error(msg)}
  function crc(data){
    let x=0xffffffff
    for(const b of data){
      x^=b
      for(let j=0;j<8;j++) x=(x>>>1)^((x&1)?0xedb88320:0)
    }
    return (~x)>>>0
  }
  const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength)
  const get=(a,i)=>view(a).getUint32(i,true)
  const num=(a,i)=>{const v=Number(view(a).getBigUint64(i,true));check(Number.isSafeInteger(v));return v}
  const set=(a,i,v)=>view(a).setUint32(i,v,true)
  const big=(a,i,v)=>view(a).setBigUint64(i,BigInt(v),true)
  const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
  const text=a=>new TextDecoder('utf-16le').decode(a).split('\0')[0]
  function rows(table,first,last){
    const list=[], ids=new Set()
    for(let i=0;i<table.length;i+=128){
      const r=table.subarray(i,i+128)
      if(!r.slice(0,16).some(Boolean)) continue
      const start=num(r,32),end=num(r,40),id=r.slice(16,32)
      check(id.some(Boolean)&&!ids.has(id.join()),'Ошибка GUID раздела')
      ids.add(id.join())
      check(start>=first&&end<=last&&start<=end,'Границы раздела вне допустимой области')
      list.push({slot:i/128,name:text(r.slice(56)),start,end})
    }
    list.sort((a,b)=>a.start-b.start)
    for(let i=1;i<list.length;i++) check(list[i].start>list[i-1].end,'Разделы пересекаются')
    return list
  }
  async function open(file,sector){
    const total=file.size/sector
    check([512,4096].includes(sector)&&Number.isSafeInteger(total)&&total>=12)
    const read=async(lba,len)=>new Uint8Array(await file.slice(lba*sector,lba*sector+len).arrayBuffer())
    const mbr=await read(0,512)
    check(mbr[510]===85&&mbr[511]===170&&mbr[450]===238&&[466,482,498].every(i=>!mbr[i]),'Нет защитной MBR или обнаружена гибридная разметка')
    async function header(at,other){
      const h=await read(at,sector)
      check(new TextDecoder().decode(h.slice(0,8))==='EFI PART'&&get(h,8)===65536&&get(h,12)===92)
      const sum=get(h,16);set(h,16,0)
      check(crc(h.slice(0,92))===sum,'Ошибка CRC заголовка GPT')
      check(num(h,24)===at&&num(h,32)===other&&get(h,84)===128)
      const count=get(h,80),pos=num(h,72),first=num(h,40),last=num(h,48)
      check(count>=128&&count<=4096&&first<=last&&last<total-1&&first>1)
      const n=Math.ceil(count*128/sector)
      check(at===1?pos>=2&&pos+n<=first:pos>last&&pos+n<=total-1)
      const data=await read(pos,count*128)
      check(crc(data)===get(h,88),'Ошибка CRC записей GPT')
      return {at,pos,h,data,first,last}
    }
    const a=await header(1,total-1),b=await header(total-1,1)
    check(same(a.data,b.data)&&same(a.h.slice(40,72),b.h.slice(40,72)),'Копии GPT различаются')
    let table=a.data.slice()
    const parse=t=>rows(t,a.first,a.last)
    parse(table)
    return {
      first:a.first,last:a.last,sector,
      list:()=>parse(table),
      edit(slot,name,start,end){
        const copy=table.slice(),list=parse(copy)
        const creating=slot===-1
        if(creating){
          slot=0
          while(list.some(r=>r.slot===slot))slot++
          check(slot<copy.length/128,'Нет свободной записи')
        } else check(list.some(r=>r.slot===slot))
        const r=copy.subarray(slot*128,slot*128+128)
        if(name===null){check(!creating);r.fill(0)}
        else{
          check(name.trim()&&name.length<=36&&!name.includes('\0'),'Недопустимое имя')
          check(Number.isSafeInteger(start)&&Number.isSafeInteger(end))
          if(creating){
            r.fill(0)
            // Microsoft basic data, GUID in GPT byte order
            r.set([162,160,208,235,229,185,51,68,135,192,104,182,183,38,153,199])
            crypto.getRandomValues(r.subarray(16,32));r[23]=(r[23]&15)|64;r[24]=(r[24]&63)|128
          } else check(start===num(r,32),'Сдвиг начала без переноса данных запрещён')
          big(r,32,start);big(r,40,end);r.fill(0,56)
          for(let i=0;i<name.length;i++) view(r).setUint16(56+2*i,name.charCodeAt(i),true)
        }
        parse(copy);table=copy
      },
      export(){
        const patches=[]
        for(const h of [a,b]){
          const block=h.h.slice()
          set(block,88,crc(table));set(block,16,crc(block.slice(0,92)))
          patches.push([h.at*sector,block],[h.pos*sector,table])
        }
        const parts=[];let offset=0
        for(const [pos,data] of patches.sort((x,y)=>x[0]-y[0])){
          parts.push(file.slice(offset,pos),data);offset=pos+data.length
        }
        return new Blob([...parts,file.slice(offset)])
      }
    }
  }
  return {open,crc}
})()
if(typeof module!=='undefined') module.exports=GPT
