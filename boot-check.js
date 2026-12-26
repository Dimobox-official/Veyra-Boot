'use strict'
// Offline inspection only. No raw device path, flash API, or positive install flag.
const BootCheck=(()=>{
  function phone(report){
    const p=report?.properties||{}
    const val=k=>typeof p[k]==='string'?p[k].trim().slice(0,100):''
    const id=val('ro.product.device')
    const soc=['ro.soc.manufacturer','ro.soc.model','ro.board.platform','ro.boot.hardware'].map(val).join(' ').toLowerCase()
    const families=[
      ['Qualcomm / Snapdragon',/\b(qualcomm|qcom|msm\d+|sdm\d+|sm\d+|snapdragon|atoll)\b/],
      ['MediaTek',/\b(mediatek|mtk|mt\d+\w*|dimensity)\b/],
      ['HiSilicon / Kirin',/\b(hisilicon|kirin\w*|hi36\w*)\b/],
      ['Samsung / Exynos',/\b(exynos\w*|s5e\d+\w*|universal\d+)\b/],
      ['Unisoc / Spreadtrum',/\b(unisoc|sprd|spreadtrum|ums\d+\w*|sc98\w*)\b/]
    ]
    const match=families.filter(([,test])=>test.test(soc))
    const slot=val('ro.boot.slot_suffix')
    return {
      model:val('ro.product.model')||'не указана',id:id||'неизвестно',
      android:val('ro.build.version.release')||'неизвестно',
      lineage:val('ro.lineage.version')||val('ro.lineage.build.version')||'не определена',
      build:val('ro.build.display.id')||val('ro.build.version.incremental')||'неизвестно',
      family:match.length===1?match[0][0]:'не определено',
      platform:val('ro.board.platform')||'не указана',
      arch:val('ro.product.cpu.abilist')||'неизвестно',
      slot:['_a','_b'].includes(slot)?'boot'+slot:'не определён',
      locked:val('ro.boot.flash.locked')||'неизвестно',
      verified:val('ro.boot.verifiedbootstate')||'неизвестно',
      port:/\bCRO-U00\b/i.test(id+' '+val('ro.product.model'))?'CRO-U00 • 480 × 854 • ARM32 • аппаратного порта нет':id==='sweet'?'sweet • аппаратный порт Veyra отсутствует':'нет проверенного порта Veyra'
    }
  }
  async function inspect(file){
    const bytes=new Uint8Array(await file.slice(0,65536).arrayBuffer())
    const head=new DataView(bytes.buffer)
    const u32=i=>head.getUint32(i,true)
    const ascii=(at,n)=>String.fromCharCode(...bytes.slice(at,at+n))
    const reject=msg=>{throw Error(msg)}
    if(ascii(0,8)==='VNDRBOOT')reject('Это vendor_boot, отдельный раздел Android.')
    if(ascii(0,2)==='MZ')reject('Обнаружен исполняемый файл PE/EFI. В boot его записывать нельзя.')
    if(ascii(54,5)==='FAT16'||ascii(82,5)==='FAT32')reject('Это том FAT. Он не подходит для записи в boot.')
    if(bytes.length<44||ascii(0,8)!=='ANDROID!')reject('Нет заголовка Android boot image. Образ не подходит.')
    const version=u32(40)
    if(version>4)reject('Неизвестная версия заголовка Android.')
    const size=[1632,1648,1660,1580,1584][version]
    if(bytes.length<size)reject('Заголовок обрезан.')
    const modern=version>=3,page=modern?4096:u32(36)
    if(page<2048||page>65536||(page&(page-1)))reject('Некорректный размер страницы.')
    if(version>0&&u32(modern?20:1644)!==size)reject('Размер заголовка не соответствует его версии.')
    const kernel=u32(8),ramdisk=u32(modern?12:16)
    if(!kernel)reject('Отсутствует ядро. Проверь, не выбран ли init_boot.')
    const align=n=>Math.ceil(n/page)*page
    let min=page+align(kernel)+align(ramdisk)
    if(!modern){
      min+=align(u32(24))
      if(version>=1&&u32(1632)){
        const offset=Number(head.getBigUint64(1636,true))
        if(!Number.isSafeInteger(offset)||offset<min||offset%page)reject('Некорректное смещение recovery_dtbo.')
        min=offset+align(u32(1632))
      }
      if(version===2)min+=align(u32(1648))
    }
    if(version===4)min+=u32(1580)
    if(min>file.size)reject('Образ обрезан или заголовок повреждён.')
    const tail=new Uint8Array(await file.slice(-64).arrayBuffer())
    const footer=String.fromCharCode(...tail.slice(0,4))==='AVBf'
    const readz=(i,n)=>ascii(i,n).split('\0')[0]
    const cmdline=modern?readz(44,1536):readz(64,512)+readz(608,1024)
    const signed=footer||(version===4&&u32(1580)>0)
    return {version,page,kernel,ramdisk,footer,signed,cmdline,board:modern?'':readz(48,16),size:file.size}
  }
  async function edit(file,cmdline,board=''){
    const h=await inspect(file),old=h.version<3
    if(h.signed)throw Error('Обнаружена подпись или AVB. Доступен только просмотр.')
    if(!/^[\x20-\x7e]{0,1535}$/.test(cmdline)||!/^[\x20-\x7e]{0,15}$/.test(board))throw Error('Нужен печатный ASCII. До 1535 символов строки и 15 символов платы.')
    const page=new Uint8Array(await file.slice(0,h.page).arrayBuffer())
    const write=(offset,n,s)=>{page.fill(0,offset,offset+n);page.set(new TextEncoder().encode(s),offset)}
    if(old){
      write(48,16,board);write(64,512,cmdline.slice(0,512));write(608,1024,cmdline.slice(512))
    }else write(44,1536,cmdline)
    const out=new Blob([page,file.slice(h.page)])
    const check=await inspect(out)
    if(check.cmdline!==cmdline||out.size!==file.size||check.board!==(old?board:''))throw Error('Ошибка проверки заголовка')
    return out
  }
  return {phone,inspect,edit}
})()
if(typeof module!=='undefined')module.exports=BootCheck
