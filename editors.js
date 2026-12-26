'use strict'
;(()=>{
  $('bootUndo').onclick=()=>$('stock').onchange()
  $('bootCopy').onclick=guard(async()=>{
    const file=$('stock').files[0]
    download('boot-copy.img',await BootCheck.edit(file,$('cmdline').value,$('boardName').value))
  })
  let scan=0
  $('rec1').onchange=$('rec2').onchange=guard(async()=>{
    const id=++scan,seen=new Set(),rows=[]
    $('recoveries').textContent=''
    for(const n of [1,2]){
      const f=$('rec'+n).files[0];if(!f)continue
      if(f.size>128*1048576)throw Error('Для проверки выбери образ до 128 МиБ')
      const h=await BootCheck.inspect(f)
      if(!h.ramdisk)throw Error('В образе '+n+' не найден ramdisk')
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))
      const key=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')
      if(seen.has(key))throw Error('Выбран один и тот же образ дважды')
      seen.add(key);rows.push(n+' • '+f.name+' • v'+h.version+' • SHA-256 '+key)
    }
    if(id===scan)$('recoveries').textContent=rows.join('\n')
  })
  let dirty=false,eol='\n',bom=false
  $('editor').oninput=()=>dirty=true
  function discard(){return !dirty||confirm('Закрыть несохранённый текст?')}
  $('textFile').onchange=guard(async()=>{
    const f=$('textFile').files[0];if(!f||!discard())return
    if(f.size>2*1048576)throw Error('Файл больше 2 МиБ')
    const bytes=new Uint8Array(await f.arrayBuffer())
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    if(text.includes('\0'))throw Error('Нужен текстовый файл UTF-8')
    bom=bytes[0]===239&&bytes[1]===187&&bytes[2]===191
    eol=text.includes('\r\n')?'\r\n':'\n'
    $('textName').value=f.name;$('editor').value=text;dirty=false
  })
  $('textNew').onclick=()=>{
    if(!discard())return
    $('textFile').value='';$('editor').value='';$('textName').value='notes.txt';dirty=false;bom=false;eol='\n'
  }
  $('textSave').onclick=guard(()=>{
    const name=$('textName').value.trim()
    if(!name||/[\\/:*?"<>|]/.test(name))throw Error('Проверь имя файла')
    download(name,(bom?'\uFEFF':'')+$('editor').value.replace(/\n/g,eol));dirty=false
  })
  $('palette').onchange=()=>{
    const [bg,ink]={dark:['#101217','#eef1f7'],lime:['#0e1912','#b7fc7a'],amber:['#211811','#ffce84'],light:['#faf6e9','#22232b']}[$('palette').value]
    Object.assign($('editor').style,{background:bg,color:ink})
  }
  $('themeSave').onclick=guard(()=>{
    let png=''
    if(logo){
      const c=document.createElement('canvas'),s=Math.min(1,256/Math.max(logo.width,logo.height))
      c.width=Math.max(1,Math.round(logo.width*s));c.height=Math.max(1,Math.round(logo.height*s))
      c.getContext('2d').drawImage(logo,0,0,c.width,c.height);png=c.toDataURL('image/png')
    }
    const {title,subtitle,bg,ink,accent,radius}=m
    download('Veyra-theme.json',JSON.stringify({version:1,title,subtitle,bg,ink,accent,radius,png},null,2))
  })
  $('themeOpen').onchange=guard(async()=>{
    const f=$('themeOpen').files[0];if(!f)return
    if(f.size>524288)throw Error('Тема больше 512 КиБ')
    const {version,title,subtitle,bg,ink,accent,radius,png}=JSON.parse(await f.text())
    if(version!==1||typeof title!=='string'||title.length>26||typeof subtitle!=='string'||subtitle.length>42||
      !Number.isInteger(radius)||radius<0||radius>40||![bg,ink,accent].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))||
      typeof png!=='string'||(png&&!/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(png)))throw Error('Некорректная тема')
    let bitmap=null
    if(png){
      const bytes=Uint8Array.from(atob(png.split(',')[1]),x=>x.charCodeAt(0)),head=new DataView(bytes.buffer)
      if(head.getUint32(16)>256||head.getUint32(20)>256)throw Error('Логотип больше 256 пикселей')
      bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
    }
    logo=bitmap;$('logo').value='';Object.assign(m,{title,subtitle,bg,ink,accent,radius});sync()
  })
})()
