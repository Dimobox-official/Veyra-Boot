'use strict'
;(()=>{
 const sources=[],history=[],checked=new Set(),counts={recovery:0,firmware:0}
 const manager=$('manager'),msg=s=>$('fileInfo').textContent=s
 const base=p=>p.split('/').pop(),parent=p=>p.slice(0,p.lastIndexOf('/')+1)
 const size=n=>n<1024?n+' Б':n<1048576?(n/1024).toFixed(1)+' КиБ':(n/1048576).toFixed(1)+' МиБ'
 const labels={android:'Android',windows:'Windows',recovery:'Recovery',multi:'Android + Windows',other:'Источник'}
 const paths={
   android:'M3 17a9 9 0 0 1 4-7L5 6l1.5-.8L9 9a11 11 0 0 1 6 0l2.5-3.8L19 6l-2 4a9 9 0 0 1 4 7Zm4-3a1 1 0 1 0 2 0 1 1 0 1 0-2 0m8 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
   windows:'M2 3h9v9H2zm11 0h9v9h-9zM2 14h9v8H2zm11 0h9v8h-9z',
   multi:'M2 3h9v18H2zM13 3h9v8h-9zm0 10h9v8h-9z',
   recovery:'M3 4v7h7L7 8a7 7 0 1 1-1 7H3A10 10 0 1 0 5 6zM11 8v3H8v2h3v3h2v-3h3v-2h-3V8z',
   other:'M2 4h20v7H2zm0 9h20v7H2zm3-7v2h2V6zm0 9v2h2v-2z',
   folder:'M2 5h8l2 2h10v13H2z',file:'M5 2h9l5 5v15H5zm9 1v5h5zM8 12h8v-1H8zm0 4h8v-1H8z'
 }
 let current,clip,visible=[],busy=false,editing
 function icon(key,n=34){
   const el=document.createElementNS('http://www.w3.org/2000/svg','svg')
   for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:n,height:n,'aria-hidden':'true'}))el.setAttribute(k,v)
   const p=document.createElementNS(el.namespaceURI,'path')
   p.setAttribute('d',paths[key]);p.setAttribute('fill-rule','evenodd')
   p.setAttribute('fill',({android:'#91ec82',windows:'#6bbcff',folder:'#ffc465',recovery:'#d2adff',multi:'#85e2d7'})[key]||'#b7c3d6')
   el.append(p);return el
 }
 function run(fn){return async()=>{
   if(busy)return
   if(editing){msg('Сначала сохрани или закрой открытый текст.');$('inlineEdit').scrollIntoView();return}
   busy=true;manager.inert=true;msg('')
   try{await fn()}catch(err){msg(err.message)}finally{busy=false;manager.inert=false}
 }}
 function button(node,text,fn,detail,key){
   const b=document.createElement('button'),title=document.createElement('span')
   title.textContent=text
   if(detail){const s=document.createElement('small');s.textContent=detail;title.append(s)}
   if(key)b.append(icon(key,node.className==='entry'?24:34))
   b.append(title);b.onclick=run(fn);node.append(b);return b
 }
 function add(data){
   const rec=data.kind==='recovery'
   const title=(rec?'Recovery ':'Прошивка ')+(++counts[rec?'recovery':'firmware'])
   current={...data,title,dir:'',dirty:false}
   sources.push(current)
 }
 function focus(src){
   current=src;$('finder').value='';checked.clear();render()
   $('sources').querySelector('.selected')?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 async function load(files){
   if(!files.length)throw Error('Выбери хотя бы один файл.')
   const errors=[]
   for(const f of files){
     try{add(await Archive.open(f,f.name))}
     catch(e){errors.push(f.name+' • '+e.message)}
   }
   focus(current);msg(errors.join('\n'))
 }
 function pick(id,fn){
   $(id).onchange=run(async()=>{const files=Array.from($(id).files);$(id).value='';if(files.length)await fn(files)})
 }
 pick('openImages',load)
 $('browseRecovery').onclick=run(()=>{$('filesTab').click();return load([$('rec1').files[0],$('rec2').files[0]].filter(Boolean))})
 pick('openFolder',files=>{
   const tree=new Map(),name=files[0].webkitRelativePath.split('/')[0]
   for(const f of files)Archive.put(tree,f.webkitRelativePath.slice(name.length+1),f)
   add({name,tree,format:'Папка',kind:Archive.detect(tree)});focus(current)
 })
 $('emptyTree').onclick=run(()=>{add({name:'Новый проект',kind:'other',format:'Папка',tree:new Map()});focus(current)})
 function commit(...changes){
   history.push(changes.map(([s])=>[s,s.tree,s.dirty]))
   if(history.length>12)history.shift()
   for(const [s,t] of changes){s.tree=t;s.dirty=true}
   if(changes.some(([s])=>s===clip?.src))clip=null
   focus(current)
 }
 $('undoFiles').onclick=run(()=>{
   for(const [s,t,d] of history.pop()){s.tree=t;s.dirty=d}
   clip=null;focus(current)
 })
 $('closeTree').onclick=run(()=>{
   if(current.dirty&&!confirm('Закрыть рабочую копию? Несохранённые изменения пропадут.'))return
   sources.splice(sources.indexOf(current),1);history.length=0;clip=null;focus(sources.at(-1))
 })
 function pathName(text){
   const n=prompt(text)
   if(!n)return
   if(n.includes('/'))throw Error('Введи одно имя без пути')
   const p=Archive.valid(current.dir+n)
   if(current.tree.has(p))throw Error('Такое имя уже занято')
   return p
 }
 $('makeDir').onclick=run(()=>{const p=pathName('Имя папки');if(!p)return
   const t=new Map(current.tree);Archive.put(t,p);commit([current,t]);go(p+'/')
 })
 pick('importFiles',files=>{
   const t=new Map(current.tree)
   for(const f of files)Archive.put(t,current.dir+f.name,f)
   commit([current,t])
 })
 function edit(p,text){
   editing=p;$('inlineEdit').hidden=false;$('editing').textContent=p
   $('fileBody').value=text;$('fileBody').focus();$('inlineEdit').scrollIntoView({block:'center'})
 }
 $('cancelText').onclick=()=>{editing=null;$('inlineEdit').hidden=true}
 $('commitText').onclick=()=>{
   const p=editing,t=new Map(current.tree)
   if(!t.has(p)&&t.size>=20000){msg('Слишком много объектов');return}
   t.set(p,new Blob([$('fileBody').value]))
   $('cancelText').click();commit([current,t]);msg('Текст сохранён в рабочей копии • UTF-8 / LF')
 }
 $('makeText').onclick=run(()=>{const p=pathName('Имя файла с расширением');if(p)edit(p,'')})
 function go(dir){current.dir=dir;focus(current)}
 async function open(path,item){
   if(!item){go(path+'/');return}
   const file=await Archive.materialize(item)
   if(/\.(img|bin|raw|zip|apk|cpio|cpio\.gz)$/i.test(path)){
     add(await Archive.open(file,base(path)));focus(current);return
   }
   if(file.size<=2*1048576){
     try{
       const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
       if(!text.includes('\0')){edit(path,text);return}
     }catch{}
   }
   checked.clear();checked.add(path);render();msg('Двоичный или большой файл. Выбери «Скачать».')
 }
 function gather(){
   const roots=[...checked].filter(p=>{
     let dir=parent(p)
     while(dir){if(checked.has(dir.slice(0,-1)))return false;dir=parent(dir.slice(0,-1))}
     return true
   })
   const set=new Set(roots),items=[]
   for(const [p,v] of current.tree){
     let root=p
     while(root&&!set.has(root))root=parent(root).slice(0,-1)
     if(root)items.push([p,v,root])
   }
   return {src:current,roots,items}
 }
 async function move({src,roots,items,cut},rename){
   const t=new Map(current.tree),s=src===current?t:new Map(src.tree)
   if(src===current&&roots.some(p=>current.dir.startsWith(p+'/')))throw Error('Нельзя вставить папку внутрь себя')
   const targets=new Set()
   for(const root of roots){
     const newPath=rename||current.dir+base(root)
     if(t.has(newPath)||targets.has(newPath))throw Error('Имя занято • '+newPath)
     targets.add(newPath)
   }
   for(const [p,v,root] of items){
     if(cut&&src!==current&&v&&!(v instanceof Blob))await Archive.materialize(v)
     Archive.put(t,(rename||current.dir+base(root))+p.slice(root.length),v)
     if(cut)s.delete(p)
   }
   const changes=[[current,t]]
   if(cut&&src!==current)changes.push([src,s])
   if(!rename)clip=null
   commit(...changes);msg((cut?'Перенесено':'Скопировано')+' • '+items.length)
 }
 for(const action of ['copy','cut'])$(action+'Items').onclick=run(()=>{
   clip={...gather(),cut:action==='cut'};checked.clear();render()
 })
 $('pasteItems').onclick=run(()=>move(clip))
 $('renameItem').onclick=run(()=>{
   const {src,roots,items}=gather(),p=pathName('Новое имя')
   if(p)return move({src,roots,items,cut:true},parent(roots[0])+base(p))
 })
 $('removeItems').onclick=run(()=>{
   const {items}=gather()
   if(!confirm('Удалить из рабочей копии объекты в количестве '+items.length+'?'))return
   const t=new Map(current.tree)
   for(const [p] of items)t.delete(p)
   commit([current,t])
 })
 $('saveItem').onclick=run(async()=>{
   const {items}=gather()
   if(items.length===1&&items[0][1])download(base(items[0][0]),await Archive.materialize(items[0][1]))
   else download('Veyra-selected.zip',await Archive.zip(new Map(items.map(([p,v])=>[p.slice(current.dir.length),v]))))
 })
 $('zipTree').onclick=run(async()=>download(current.title+'.zip',await Archive.zip(current.tree)))
 $('checkAll').onclick=run(()=>{if(checked.size===visible.length)checked.clear();else visible.forEach(k=>checked.add(k));render()})
 function controls(){
   const n=checked.size
   $('selection').textContent='Выбрано '+n+' из '+visible.length+(clip?'   •   '+(clip.cut?'Перенести':'Копировать')+' из «'+clip.src.title+'» • '+clip.roots.length:'')
   for(const id of ['copyItems','cutItems','removeItems','saveItem'])$(id).disabled=!n
   $('pasteItems').disabled=!clip;$('renameItem').disabled=n!==1
   $('checkAll').textContent=n&&n===visible.length?'Снять выделение':'Выбрать все'
   $('undoFiles').disabled=!history.length
 }
 function render(){
   const tabs=$('sources'),list=$('listing'),crumbs=$('crumbs')
   tabs.replaceChildren();list.replaceChildren();crumbs.replaceChildren()
   $('workspace').hidden=!current
   if(!current)return
   for(const s of sources){
     const b=button(tabs,s.title+(s.dirty?' •':''),()=>focus(s),labels[s.kind]+' · '+s.name,s.kind)
     b.title=s.name;b.classList.toggle('selected',s===current)
   }
   const {tree,dir}=current
   while(current.dir&&!tree.has(current.dir.slice(0,-1)))current.dir=parent(current.dir.slice(0,-1))
   button(crumbs,current.title+' /',()=>go(''))
   let path=''
   for(const part of current.dir.split('/').filter(Boolean)){
     const sub=path+=part+'/'
     button(crumbs,part+' /',()=>go(sub))
   }
   const query=$('finder').value.toLowerCase(),sort=$('order').value
   visible=[...tree.keys()].filter(k=>query?k.toLowerCase().includes(query):parent(k)===current.dir)
   const ext=p=>p.split('.').pop()
   visible.sort((a,b)=>Number(!!tree.get(a))-Number(!!tree.get(b))||
     (sort==='size'?(tree.get(b)?.size||0)-(tree.get(a)?.size||0):sort==='ext'?ext(a).localeCompare(ext(b)):0)||a.localeCompare(b,'ru'))
   let cursor=0
   function page(){
     const stop=Math.min(cursor+100,visible.length)
     for(;cursor<stop;cursor++){
       const p=visible[cursor],item=tree.get(p)
       const row=document.createElement('div'),c=document.createElement('input')
       row.className='entry';c.type='checkbox';c.checked=checked.has(p);c.setAttribute('aria-label',p)
       c.onchange=()=>{c.checked?checked.add(p):checked.delete(p);controls()}
       row.append(c);list.append(row)
       const k=item?(/recovery.*\.img$/i.test(p)?'recovery':'file'):'folder'
       button(row,query?p:base(p),()=>open(p,item),item?size(item.size):'Папка',k).title=p
     }
     if(cursor<visible.length){const more=button(list,'Ещё 100',()=>{more.remove();page()})}
   }
   page();list.scrollTop=0;controls()
   if(!visible.length)list.textContent=query?'Совпадений нет':'Папка пуста'
   msg(current.format+' · '+current.name+' · '+tree.size+' объектов')
 }
 $('finder').oninput=$('order').onchange=()=>{checked.clear();render()}
 window.addEventListener('beforeunload',event=>{
   if(editing||sources.some(s=>s.dirty)){event.preventDefault();event.returnValue=''}
 })
})()
