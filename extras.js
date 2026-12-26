'use strict'
function moreTools(studio,onBack){
 const panel=document.createElement('div')
 panel.id='moreTools'
 const style=document.createElement('style')
 style.textContent='#moreTools{position:fixed;inset:0;z-index:20;background:#0d1016;color:#edf2fa;text-align:left;overflow-y:auto;overscroll-behavior:contain;padding:16px;font:16px/1.4 "Segoe UI",sans-serif}#moreTools>div{max-width:780px;margin:auto}#moreTools h2{font-size:23px;margin:12px 0 18px}#moreTools button{display:block;width:100%;margin:0;text-align:left;min-height:54px;padding:12px 16px;font:600 16px "Segoe UI",sans-serif;border:1px solid #303741;border-radius:14px;background:#1a1e26;color:#edf2fa;cursor:pointer}#moreTools button:hover,#moreTools button:focus-visible{border-color:#b7fc7a}#moreTools small{display:block;color:#a6afc0;font:13px/1.4 "Segoe UI",sans-serif;margin:4px 0 0}#moreTools .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px}#moreTools button.back{color:#b7fc7a;background:none;border:0;padding:4px 0;min-height:40px}#moreTools p{color:#b7fc7a;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}'
 const target=document.createElement('div')
 panel.appendChild(style);panel.appendChild(target);panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Дополнительно')
 const previous=document.activeElement,bodyOverflow=document.body.style.overflow
 document.body.style.overflow='hidden';document.body.appendChild(panel)
 function close(){
   document.removeEventListener('keydown',key)
   document.body.style.overflow=bodyOverflow
   panel.remove();if(previous&&previous.focus)previous.focus()
   if(onBack)onBack()
 }
 function key(e){if(e.key==='Escape')close()}
 document.addEventListener('keydown',key)
 function element(tag,text,parent){
   const el=document.createElement(tag);el.textContent=text;parent.appendChild(el);return el
 }
 function show(recovery){
   target.textContent=''
   const back=element('button',recovery?'‹   Дополнительно':'‹   К загрузке',target)
   back.className='back';back.onclick=recovery?function(){show(false)}:close
   element('h2',recovery?'Recovery':'Дополнительно',target)
   const grid=element('div','',target);grid.className='grid'
   const info=element('p',studio?'Команды телефона выполняются только на ПК с ADB.':'Демо • никакие команды на телефоне не выполняются.',target)
   info.setAttribute('role','status')
   function row(title,subtitle,details,tab,id){
     const b=element('button',title,grid)
     element('small',subtitle,b)
     b.onclick=function(){
       if(details==='recovery'){show(true);return}
       if(!studio&&tab!==undefined&&window.openStudioTool){
         close();window.openStudioTool(tab,id);return
       }
       if(studio&&tab!==undefined){
         close();document.querySelectorAll('nav button')[tab].click()
         const el=document.getElementById(id)
         el.scrollIntoView({block:'center'});return
       }
       info.textContent=details;info.scrollIntoView({block:'nearest'})
     }
   }
   if(recovery){
     row('Штатное Recovery','Установлено на устройстве','На ПК в папке Veyra запусти node recovery.js и выбери 0. Требуется авторизованный ADB.')
     for(let i=1;i<=2;i++)row('Recovery '+i,i===1?'recovery.img':'recovery2.img','Для временной загрузки на ПК запусти node recovery.js и выбери '+i+'. Требуются ранее сохранённая пара образов, совместимый телефон и поддержка fastboot boot.')
     row('Открыть образы','Проверка и просмотр файлов','В Veyra.html открой вкладку «Boot и Recovery».',3,'rec1')
   }else{
     row('Recovery','Основное и два образа','recovery')
     row('Fastboot','Загрузчик • через ПК','В папке Veyra на ПК открой .\\phone.ps1 и выбери Bootloader, если доступно. Команда Fastbootd открывает другой режим.')
     row('EDL','Только совместимые Qualcomm • ПК','На поддерживаемых устройствах Qualcomm в .\\phone.ps1 есть пункт EDL. Доступность зависит от производителя. Сначала уточни способ выхода для твоей модели.')
     row('Проводник','Прошивки, архивы и разделы','Открой Veyra.html → Проводник.',5,'manager')
     row('Терминал Linux','BusyBox • QEMU на ПК','Запусти .\\Veyra.ps1 -Linux на ПК с QEMU.',4,'linuxHelp')
     row('Текстовый редактор','Открыть или создать файл','Открой Veyra.html → Редактор и Linux.',4,'editor')
     row('Диски и разделы','GPT и файловые системы','Открой Veyra.html → Разделы.',2,'storage')
     row('Boot и загрузка','Проверка и параметры ядра','Открой Veyra.html → Boot и Recovery.',3,'stock')
     row('Питание','Перезапуск и выключение • ПК','На ПК используй .\\phone.ps1 с подтверждением. В UEFI доступно управление питанием текущей машины.')
   }
   panel.scrollTop=0;back.focus()
 }
 show(false)
}
