'use strict'
;(()=>{
  let disk,current,right,layout,load=0
  const types={windows:'Windows / данные',android:'Android',linux:'Linux',efi:'EFI',other:'Другой'}
  const colors={windows:'#78caff',android:'#b7fc7a',linux:'#ffc68e',efi:'#c7b1ff',other:'#8ddbd6',free:'#9aa3b5'}
  const unit=1048576
  const mib=r=>(r.end-r.start+1)*disk.sector/unit
  const pretty=n=>Number(n.toFixed(4))
  const message=text=>$('feedback').textContent=text
  const run=fn=>async()=>{
    message('');statusText('')
    try{await fn()}catch(err){
      if($('panel').hidden)statusText(err.message)
      else message(err.message)
    }
  }
  const opts=()=>({type:$('ptype').value,fs:$('fs').value,label:$('label').value})
  const volume=()=>{
    $('label').disabled=!$('fs').value
    $('advice').textContent={
      windows:'Тип Microsoft Basic Data. Для обмена файлами подходит FAT32. Системный том Windows обычно требует NTFS. Создание NTFS здесь недоступно.',
      android:'Android Data с ext4 подходит для экспериментов с образами. Это не подготовка зашифрованного userdata для конкретного телефона.',
      linux:'Для Linux можно создать ext4 без журнала.',
      efi:'Для системного раздела UEFI обычно выбирают FAT32.',
      other:'Исходный GUID типа раздела сохранится.'
    }[$('ptype').value]
    if($('fs').value)$('advice').textContent+=' '+($('fs').value==='ext4'?'Метка до 16 байт UTF-8.':'Метка до 11 символов A–Z, 0–9, пробел, _ или -.')
  }
  function choose(r){
    current=r&&!r.free?r:null
    right=current?layout[layout.indexOf(r)+1]:null
    if(right?.free)right=null
    $('heading').textContent=current?'Изменить раздел • '+r.name:'Новый раздел'
    $('del').disabled=$('extract').disabled=!current
    $('join').disabled=!right
    $('join').textContent=right?'Объединить с «'+right.name+'»':'Нет соседнего справа'
    $('pname').value=current?.name??''
    $('ptype').value=current?.type??'windows'
    $('ptype').querySelector('[value=other]').disabled=!current
    $('start').disabled=!!current
    const step=unit/disk.sector
    const aligned=r&&r.free?Math.ceil(r.start/step)*step:0
    $('start').value=r?(aligned&&aligned<=r.end?aligned:r.start):''
    $('end').value=r?r.end:''
    $('mib').value=r?(r.end-Number($('start').value)+1)/step:''
    $('fs').value='';$('label').value=current?.label??''
    $('apply').disabled=!r
    for(const tr of $('rows').rows)tr.classList.toggle('active',tr.rowIndex-1===layout.indexOf(r))
    message('');volume()
  }
  function refresh(slot){
    layout=disk.layout()
    $('rows').replaceChildren();$('strip').replaceChildren()
    const free=layout.filter(r=>r.free)
    $('summary').textContent='GPT • '+disk.sector+' Б / сектор   ·   '+pretty(disk.bytes/unit)+' МиБ   ·   Свободно '+pretty(free.reduce((s,r)=>s+mib(r),0))+' МиБ'
    for(const r of layout){
      const size=mib(r),name=r.free?'Свободно':r.name||'Без имени'
      const tr=$('rows').insertRow(),b=document.createElement('button')
      tr.dataset.id=r.slot??'free';tr.classList.toggle('free',!!r.free)
      tr.onclick=b.onclick=()=>choose(r)
      b.style.flex=size+' 1 0%';b.style.background=colors[r.free?'free':r.type]
      b.title=name+' • '+pretty(size)+' МиБ';b.textContent=size*unit/disk.bytes>.09?name:''
      b.setAttribute('aria-label',b.title);$('strip').append(b)
      for(const s of [name,types[r.type]||'—',r.fs?r.fs+' • новый':'—',r.start,r.end,pretty(size)])tr.insertCell().textContent=s
      if(!r.free&&!r.fs)Formats.identify(disk.partition(r.slot)).then(fs=>tr.cells[2].textContent=fs).catch(()=>tr.cells[2].textContent='Ошибка')
    }
    $('undo').disabled=!disk.canUndo;$('redo').disabled=!disk.canRedo
    $('add').disabled=!free.length
    choose(layout.find(r=>slot!==undefined&&r.slot===slot)??free[0]??layout[0])
  }
  async function open(blank){
    const id=++load,sector=Number($('sector').value)
    const file=$('disk').files[0]
    if(!blank&&!file)return
    if(disk?.canUndo&&!confirm('Открыть другой диск и сбросить текущие правки?'))return
    const next=await (blank?GPT.create($('capacity').valueAsNumber,sector):GPT.open(file,sector))
    if(id!==load)return
    disk=next;$('panel').hidden=false;refresh()
    $('disk').value=''
  }
  $('disk').onchange=run(()=>open(false))
  $('blank').onclick=run(()=>open(true))
  $('undo').onclick=run(()=>{disk.undo();refresh()})
  $('redo').onclick=run(()=>{disk.redo();refresh()})
  $('add').onclick=()=>choose(layout.filter(r=>r.free).sort((a,b)=>mib(b)-mib(a))[0])
  $('mib').oninput=()=>{$('end').value=$('start').valueAsNumber+Math.round($('mib').valueAsNumber*unit/disk.sector)-1}
  $('start').oninput=$('end').oninput=()=>{$('mib').value=($('end').valueAsNumber-$('start').valueAsNumber+1)*disk.sector/unit}
  $('fs').onchange=volume
  $('ptype').onchange=()=>{
    const k=$('ptype').value
    if(!current){
      $('fs').value={windows:'FAT32',android:'ext4',linux:'ext4',efi:'FAT32'}[k]||''
      $('pname').value={windows:'Windows',android:'Android',linux:'Linux',efi:'ESP'}[k]||''
      $('label').value=$('pname').value.toUpperCase()
    }
    volume()
  }
  $('apply').onclick=run(()=>{
    const {fs}=opts(),end=$('end').valueAsNumber
    if(current&&fs&&!confirm('Создать пустой '+fs+' вместо содержимого «'+current.name+'» в копии?'))return
    if(current&&!fs&&end!==current.end&&!confirm('Изменится только граница GPT. Уменьшение может повредить файловую систему в копии. Продолжить?'))return
    const id=disk.edit(current?.slot??-1,$('pname').value,$('start').valueAsNumber,end,opts())
    refresh(id);message('Изменения подготовлены. Скачай копию, чтобы их сохранить.')
  })
  $('join').onclick=run(()=>{
    const o=opts()
    if(!o.fs)throw Error('Для объединения выбери файловую систему нового тома.')
    if(!confirm('Объединить «'+current.name+'» и «'+right.name+'» в пустой '+o.fs+'? В копии будут удалены данные обоих разделов.'))return
    const id=disk.edit(current.slot,$('pname').value,current.start,right.end,{...o,merge:true})
    refresh(id);message('Создан объединённый том в копии.')
  })
  $('del').onclick=run(()=>{
    if(!confirm('Убрать запись GPT «'+current.name+'» из копии? Байты данных не затираются.'))return
    disk.edit(current.slot,null);refresh()
  })
  $('extract').onclick=run(()=>download('Veyra-part-'+(current.slot+1)+'.img',disk.partition(current.slot)))
  $('saveDisk').onclick=run(async()=>{
    const copy=disk.export()
    await GPT.open(copy,disk.sector)
    download('Veyra-copy.img',copy);message('Обе таблицы GPT и CRC проверены. Копия передана браузеру.')
  })
})()
