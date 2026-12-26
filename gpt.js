'use strict'
// Atomic plans. All edits, including fresh filesystems, are applied to a new Blob.
const GPT=(()=>{
  const fmt=typeof module==='undefined'?Formats:require('./formats')
  const types={
    windows:'a2a0d0ebe5b9334487c068b6b72699c7',
    android:'a9dd76dcc15a1c49af42a82591580c0d',
    linux:'af3dc60f838472478e793d69d8477de4',
    efi:'28732ac11ff8d211ba4b00a0c93ec93b'
  }
  const guid=value=>Uint8Array.from(value.match(/../g),s=>parseInt(s,16))
  function check(ok,msg='Повреждённая или неподдерживаемая GPT'){if(!ok) throw Error(msg)}
  function crc(data,previous=0){
    let x=~previous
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
  async function create(mib,sector=512){
    check([512,4096].includes(sector)&&Number.isInteger(mib)&&mib>=8&&mib<=131072,'Образ от 8 до 131072 МиБ')
    const total=mib*1048576/sector,count=16384/sector,id=fmt.uuid()
    const mbr=new Uint8Array(sector),table=new Uint8Array(16384)
    mbr[450]=238;set(mbr,454,1);set(mbr,458,total-1);mbr[510]=85;mbr[511]=170
    function header(at,other,pos){
      const h=new Uint8Array(sector)
      h.set(new TextEncoder().encode('EFI PART'))
      set(h,8,65536);set(h,12,92);big(h,24,at);big(h,32,other)
      big(h,40,1048576/sector);big(h,48,total-2-count)
      h.set(id,56);big(h,72,pos);set(h,80,128);set(h,84,128);set(h,88,crc(table));set(h,16,crc(h.slice(0,92)))
      return h
    }
    return open(new Blob([mbr,header(1,total-1,2),table,fmt.zero((total-3-count*2)*sector),table,header(total-1,1,total-1-count)]),sector)
  }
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
    let table=a.data.slice(),plans=new Map()
    const undo=[],redo=[]
    const parse=t=>rows(t,a.first,a.last)
    parse(table)
    const state=()=>({table,plans})
    function commit(copy,next){
      parse(copy)
      undo.push(state());if(undo.length>32)undo.shift()
      redo.length=0;table=copy;plans=next
    }
    function restore(from,to){
      if(!from.length)return
      to.push(state())
      const prev=from.pop();table=prev.table;plans=prev.plans
    }
    const api={
      first:a.first,last:a.last,sector,bytes:file.size,
      undo:()=>restore(undo,redo),redo:()=>restore(redo,undo),
      get canUndo(){return !!undo.length},get canRedo(){return !!redo.length},
      list:()=>parse(table),
      layout(){
        let at=a.first
        const layout=[]
        for(const r of parse(table)){
          if(r.start>at)layout.push({start:at,end:r.start-1,free:true})
          const type=Object.keys(types).find(k=>same(guid(types[k]),table.slice(r.slot*128,r.slot*128+16)))||'other'
          layout.push({...r,type,fs:plans.get(r.slot)?.fs,label:plans.get(r.slot)?.label})
          at=r.end+1
        }
        if(at<=a.last)layout.push({start:at,end:a.last,free:true})
        return layout
      },
      partition(slot){
        const r=parse(table).find(r=>r.slot===slot);check(r)
        return plans.get(slot)?.blob??file.slice(r.start*sector,(r.end+1)*sector)
      },
      edit(slot,name,start,end,options={}){
        const copy=table.slice(),list=parse(copy)
        const next=new Map(plans)
        const creating=slot===-1
        if(creating){
          slot=0
          while(list.some(r=>r.slot===slot))slot++
          check(slot<copy.length/128,'Нет свободной записи')
        } else check(list.some(r=>r.slot===slot))
        const r=copy.subarray(slot*128,slot*128+128)
        if(name===null){check(!creating);r.fill(0);next.delete(slot)}
        else{
          check(name.trim()&&name.length<=36&&!name.includes('\0'),'Недопустимое имя')
          check(Number.isSafeInteger(start)&&Number.isSafeInteger(end))
          if(creating){
            r.fill(0)
            // Microsoft basic data, GUID in GPT byte order
            r.set([162,160,208,235,229,185,51,68,135,192,104,182,183,38,153,199])
            crypto.getRandomValues(r.subarray(16,32));r[23]=(r[23]&15)|64;r[24]=(r[24]&63)|128
          } else check(start===num(r,32),'Сдвиг начала без переноса данных запрещён')
          if(options.merge){
            check(!creating&&options.fs,'Слияние требует новой файловой системы')
            const right=list[list.findIndex(v=>v.slot===slot)+1]
            check(right&&right.start===num(r,40)+1&&end===right.end,'Разделы должны быть соседними')
            copy.fill(0,right.slot*128,right.slot*128+128);next.delete(right.slot)
          }
          if(options.type&&options.type!=='other'){
            check(Object.hasOwn(types,options.type))
            r.set(guid(types[options.type]))
          }
          check(start>=a.first&&end<=a.last&&start<=end,'Границы вне допустимой области')
          if(!creating&&end!==num(r,40)&&!options.fs){
            check(!next.has(slot),'После изменения размера выбери формат заново')
          }
          big(r,32,start);big(r,40,end);r.fill(0,56)
          for(let i=0;i<name.length;i++) view(r).setUint16(56+2*i,name.charCodeAt(i),true)
          if(options.fs){
            parse(copy)
            const {fs,label=''}=options
            const blob=fmt.format(fs,(end-start+1)*sector,sector,start,label)
            next.set(slot,{fs,label,blob})
          }
        }
        commit(copy,next)
        return slot
      },
      export(){
        const patches=[]
        for(const r of parse(table)){
          const plan=plans.get(r.slot)
          if(!plan)continue
          check(plan.blob.size===(r.end-r.start+1)*sector)
          patches.push([r.start*sector,plan.blob])
        }
        for(const h of [a,b]){
          const block=h.h.slice()
          set(block,88,crc(table));set(block,16,crc(block.slice(0,92)))
          patches.push([h.at*sector,block],[h.pos*sector,table])
        }
        const parts=[];let offset=0
        for(const [pos,data] of patches.sort((x,y)=>x[0]-y[0])){
          check(pos>=offset)
          parts.push(file.slice(offset,pos),data);offset=pos+(data.size??data.length)
        }
        return new Blob([...parts,file.slice(offset)])
      }
    }
    return api
  }
  return {open,create,crc}
})()
if(typeof module!=='undefined') module.exports=GPT
