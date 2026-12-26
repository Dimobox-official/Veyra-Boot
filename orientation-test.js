'use strict'
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict'),path=require('node:path')
const url=f=>require('node:url').pathToFileURL(path.resolve(f)).href
const sizes=[[320,568],[360,640],[390,844],[412,915],[480,854],[720,1280],[1080,2400]]
;(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true})
 try{
 const p=await b.newPage({isMobile:true,hasTouch:true,viewport:{width:480,height:854}})
 p.setDefaultTimeout(5000)
 const errors=[]
 p.on('pageerror',err=>errors.push(String(err)))
 async function resize(width,height){
   await p.setViewportSize({width,height})
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
 }
 await p.goto(url('Veyra-CRO-U00.html'))
 for(const [w,h] of sizes){
   for(const [width,height] of [[w,h],[h,w],[w,h]]){
     await resize(width,height)
     const wide=width>height,box=await p.locator('#box').boundingBox()
     const description=width+'x'+height
     assert(box.x>=0&&box.y>=0&&box.x+box.width<=width&&box.y+box.height<=height,'bounds '+description)
     assert.equal(await p.locator('canvas').getAttribute('width'),wide?'720':'360',description)
     assert((wide?box.height/384:box.height/720)*80>=44,'touch size '+description)
     for(const [i,name] of ['Android','Windows 11','Выход'].entries()){
       const x=box.x+box.width*(wide?.75:.5),y=box.y+box.height*((wide?60:340)+92*i)/(wide?384:720)
       await p.touchscreen.tap(x,y);await p.touchscreen.tap(x,y)
       assert((await p.innerText('#notice')).includes(name),'tap '+name+' '+description)
       assert(await p.evaluate(()=>['stamp','notice'].every(id=>{
         const e=document.getElementById(id)
         return e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1
       })),'text clipped '+description)
     }
     if(w===480 && process.env.VEYRA_PREVIEWS){
       const x=box.x+box.width*(wide?.75:.5),y=box.y+box.height*(wide?60/384:340/720)
       await p.touchscreen.tap(x,y)
       await p.screenshot({path:path.join(process.env.VEYRA_PREVIEWS,'demo-'+width+'.png')})
     }
     await p.touchscreen.tap(box.x+box.width*(wide?.75:.5),box.y+box.height*(wide?330/384:610/720))
     await p.waitForSelector('#moreTools')
     const rows=p.locator('#moreTools .grid button')
     assert.deepEqual((await rows.allInnerTexts()).slice(0,3).map(x=>x.split('\n')[0]),['Recovery','Fastboot','EDL'])
     await rows.first().tap()
     assert.match(await p.innerText('#moreTools'),/Recovery 2/)
     await p.tap('#moreTools .back')
     await rows.last().tap()
     await p.tap('#moreTools .back')
   }
 }
 await p.goto(url('Veyra.html'))
 await p.setInputFiles('#openImages','Veyra-ARM64.img')
 await p.waitForFunction(()=>document.querySelector('#sources button'))
 await p.locator('nav button').nth(2).tap()
 await p.fill('#capacity','24');await p.tap('#blank')
 await p.waitForSelector('#panel')
 for(const [w,h] of sizes){
   for(const [width,height] of [[w,h],[h,w]]){
     await resize(width,height)
     for(let i=0;i<6;i++){
       await p.locator('nav button').nth(i).tap()
       const state=await p.evaluate(index=>{
         const active=document.querySelectorAll('article')[index]
         const clipped=[...active.querySelectorAll('button,label.file,input:not([hidden]),textarea,select')].filter(el=>{
           if(!el.getClientRects().length||el.closest('.scroll,#sources,#strip'))return false
           const r=el.getBoundingClientRect()
           return r.left<-.5||r.right>document.documentElement.clientWidth+.5
         }).map(e=>e.id||e.textContent)
         return [document.documentElement.scrollWidth,active.hidden,clipped]
       },i)
       assert.deepEqual(state,[width,false,[]],width+'x'+height+' tab '+(i+1)+' '+JSON.stringify(state))
       if(i===0&&w===480){
         const canvas=p.locator('canvas')
         await canvas.scrollIntoViewIfNeeded()
         const box=await canvas.boundingBox(),wide=width>height
         await p.touchscreen.tap(box.x+6+(box.width-12)*(wide?.75:.5),box.y+6+(box.height-12)*(wide?330/384:610/720))
         await p.locator('#moreTools .grid button').nth(3).tap()
         assert(await p.isVisible('#manager'))
       }
     }
     await p.tap('.entry button');await p.tap('#crumbs button')
     assert((await p.innerText('#listing')).includes('EFI'))
   }
 }
 assert.deepEqual(errors,[])
 console.log('Touch and rotation passed: 7 sizes, portrait / landscape / portrait, 3 cards, 6 Studio tabs, explorer and populated disk panel.')
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
