'use strict'
// Desktop controller. No flash, erase, unlock or partition modifications.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createHash}=require('node:crypto')
const {createInterface}=require('node:readline/promises')
const {inspect}=require('./boot-check')
const dir='/sdcard/Veyra'
const names=['recovery.img','recovery2.img']
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const check=(v,m)=>{if(!v)throw Error(m)}
async function examine(file){
  const st=fs.lstatSync(file)
  check(st.isFile()&&st.size>0&&st.size<=128*1048576,'Нужен обычный образ до 128 МиБ')
  const b=fs.readFileSync(file)
  const info=await inspect(new Blob([b]))
  check(info.ramdisk>0,'В образе не найден ramdisk')
  return {bytes:st.size,version:info.version,sha256:createHash('sha256').update(b).digest('hex')}
}
function validatePair(pair){
  check(pair.length===2&&pair[0].sha256!==pair[1].sha256,'Нужны разные образы')
}
function validateBoot(product,unlocked,userspace,expected){
  check(product===expected,'Идентификаторы Android и Fastboot не совпали')
  check(unlocked==='yes','Загрузчик не подтвердил разрешение временной загрузки')
  check(userspace==='no','Не подтверждён режим загрузчика Fastboot')
}
async function run(ask,tools,mode){
  const serial=tools.adb(['get-serialno'])
  check(/^[A-Za-z0-9._:-]+$/.test(serial)&&serial!=='unknown','Подключи ровно один авторизованный телефон')
  const adb=(...args)=>tools.adb(['-s',serial,...args])
  const product=adb('shell','getprop','ro.product.device')
  check(/^[A-Za-z0-9_.-]+$/.test(product),'Не удалось определить устройство')
  const confirm=async s=>check((await ask('Для подтверждения введи '+s+' > ')).trim()===s,'Отменено')
  console.log('Android • '+product)
  if(!mode){
    console.log('0  Штатное Recovery\n1  Файл recovery.img\n2  Файл recovery2.img\nS  Сохранить два файла на телефон\nV  Проверить файлы\nEnter  Выйти')
    mode=(await ask('Выбор > ')).trim().toUpperCase()
  }
  if(!mode)return
  if(mode==='0'){
    await confirm('RECOVERY '+product)
    adb('reboot','recovery');return
  }
  check(['S','1','2','V'].includes(mode),'Неизвестный пункт')
  const base=path.join(process.env.LOCALAPPDATA||os.homedir(),'Veyra','recovery')
  const key=createHash('sha256').update(serial+'\0'+product).digest('hex')
  const manifest=path.join(base,key+'.json')
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-rec-'))
  const targets=names.map(n=>dir+'/'+n)
  try{
    if(mode==='S'){
      const pair=[]
      for(let i=0;i<2;i++){
        const src=(await ask('Локальный путь к '+names[i]+' > ')).trim().replace(/^"|"$/g,'')
        const item=await examine(src)
        pair.push({file:path.resolve(src),...item})
        console.log(names[i],item)
      }
      validatePair(pair)
      for(const dst of targets){
        check(adb('shell','if [ -e '+dst+' ]; then echo exists; else echo free; fi')==='free','Файл уже есть. Перезапись запрещена: '+dst)
      }
      console.log('Выбирай только доверенные образы для точной модели. Совместимость по заголовку не определяется.')
      await confirm('STORE '+product)
      adb('shell','mkdir','-p',dir)
      for(let i=0;i<2;i++){
        adb('push',pair[i].file,targets[i])
        const back=path.join(temp,names[i])
        adb('pull',targets[i],back)
        check((await examine(back)).sha256===pair[i].sha256,'Копия не совпала. Запуск отменён.')
      }
      fs.mkdirSync(base,{recursive:true})
      fs.writeFileSync(manifest,JSON.stringify(pair.map(r=>r.sha256)))
      console.log('Оба файла сохранены и проверены. Установленное Recovery не изменено.')
      return
    }
    check(fs.existsSync(manifest),'Нет локальной записи о паре образов. Используй S на этом ПК.')
    const pins=JSON.parse(fs.readFileSync(manifest,'utf8'))
    const indices=mode==='V'?[0,1]:[Number(mode)-1]
    for(const i of indices){
      const local=path.join(temp,names[i])
      const count=Number(adb('shell','stat','-c','%s',targets[i]))
      check(Number.isSafeInteger(count)&&count>0&&count<=128*1048576,'Размер файла не подтверждён')
      adb('pull',targets[i],local)
      const info=await examine(local)
      check(info.sha256===pins[i],'Образ изменился. Запуск запрещён.')
      console.log(names[i],info)
      if(mode==='V')continue
      tools.fastboot(['--version'])
      console.log('Только для устройств с документированной поддержкой fastboot boot. Телефон перезагрузится. Возможно, потребуется ручной выход из Fastboot. Само Recovery может изменять данные.')
      await confirm('BOOTLOADER '+product)
      adb('reboot','bootloader')
      let ready=false
      for(let j=0;j<30;j++){
        await pause(1000)
        if(tools.fastboot(['devices']).split(/\r?\n/).some(line=>line.split(/\s+/)[0]===serial)){ready=true;break}
      }
      check(ready,'Устройство не найдено под тем же серийным номером. Образ не передан.')
      const fb=(...args)=>tools.fastboot(['-s',serial,...args])
      function variable(name){
        const line=fb('getvar',name).split(/\r?\n/).map(s=>s.trim()).find(s=>s.startsWith(name+':'))
        return line?.slice(name.length+1).trim()
      }
      validateBoot(variable('product'),variable('unlocked'),variable('is-userspace'),product)
      await confirm('RAM '+names[i])
      check((await examine(local)).sha256===pins[i],'Файл изменился')
      console.log(fb('boot',local))
    }
  }finally{
    for(const name of names){
      const file=path.join(temp,name)
      if(fs.existsSync(file))fs.unlinkSync(file)
    }
    fs.rmdirSync(temp)
  }
}
function exec(name,args){
  const tool=process.env.VEYRA_PLATFORM_TOOLS?path.resolve(process.env.VEYRA_PLATFORM_TOOLS,name+'.exe'):name
  const result=require('node:child_process').spawnSync(tool,args,{windowsHide:true,encoding:'utf8',timeout:90000})
  if(result.error)throw result.error
  check(result.status===0,result.stderr||'Ошибка '+name)
  return (result.stdout+(name==='fastboot'?'\n'+result.stderr:'')).trim()
}
if(require.main===module){
  const rl=createInterface({input:process.stdin,output:process.stdout})
  run(q=>rl.question(q),{adb:a=>exec('adb',a),fastboot:a=>exec('fastboot',a)})
    .catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>rl.close())
}
module.exports={examine,validatePair,validateBoot,run}
