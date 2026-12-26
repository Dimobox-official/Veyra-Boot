'use strict'
const Veyra = (() => {
  const defaults = {
    title:'Veyra Boot', names:['Android','Windows 11'], paths:['\\EFI\\Android\\boot.efi','\\EFI\\Microsoft\\Boot\\bootmgfw.efi'],
    types:['android','windows'], accent:'#b7fc7a', bg:'#0d1016', ink:'#f1f4fa',
    timeout:5, selected:0, radius:20, logo:'', subtitle:'ВЫБОР СИСТЕМЫ'
  }
  function draw(canvas, model, active, logo) {
    canvas.width=360; canvas.height=720
    const c=canvas.getContext('2d'), {bg,ink,accent,radius}=model
    const contrast=h=>parseInt(h.slice(1,3),16)*.299+parseInt(h.slice(3,5),16)*.587+parseInt(h.slice(5,7),16)*.114>146?'#0c1015':'#ffffff'
    function rect(x,y,w,h,r,fill) {
      c.beginPath(); c.roundRect(x,y,w,h,r); c.fillStyle=fill; c.fill()
    }
    function text(s,x,y,size,color,weight=500,align='left',max=310) {
      c.font=weight+' '+size+'px "Segoe UI", Arial, sans-serif'
      c.textAlign=align; c.fillStyle=color; c.fillText(s,x,y,max)
    }
    function line(points,col,width=2) {
      c.beginPath(); c.lineJoin='round'; c.lineCap='round'; c.lineWidth=width; c.strokeStyle=col
      points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y)); c.stroke()
    }
    function circle(x,y,r,col){ c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fillStyle=col; c.fill() }
    rect(0,0,360,720,0,bg)
    text('UEFI',25,38,12,ink+'aa',700)
    circle(273,34,3,accent); text(model.arch||'ARM64',335,38,12,ink+'aa',700,'right')
    if(logo) {
      const k=104/Math.max(logo.width,logo.height)
      c.drawImage(logo,180-logo.width*k/2,135-logo.height*k/2,logo.width*k,logo.height*k)
    } else {
      function polygon(points,fill){
        c.beginPath()
        for(const [x,y] of points)c.lineTo(x,y)
        c.closePath(); c.fillStyle=fill; c.fill()
      }
      polygon([[125,98],[153,98],[181,148],[166,173]],ink)
      polygon([[209,98],[237,98],[193,174],[170,174]],accent)
      polygon([[181,98],[200,98],[181,131],[171,114]],accent)
    }
    text(model.title,180,228,38,ink,700,'center')
    text(model.subtitle,180,256,12,ink+'a0',600,'center')
    for(let i=0;i<3;i++){
      const y=300+i*92, on=active===i, color=on?contrast(accent):ink, type=model.types[i]
      rect(24,y,312,80,radius,on?accent:ink+'10')
      c.save(); c.translate(62,y+40)
      if(type==='windows'){
        for(const x of [-12,1]) for(const j of [-12,1]) rect(x,j,11,11,1,color)
      } else if(type==='android'){
        line([[-10,-11],[-6,-4]],color,1.8);line([[10,-11],[6,-4]],color,1.8)
        c.beginPath();c.arc(0,8,15,Math.PI,2*Math.PI);c.fillStyle=color;c.fill()
        for(const x of [-6,6]) circle(x,2,1.6,on?accent:bg)
      } else if(i===2){
        line([[-4,-9],[-13,0],[-4,9]],color,2.4);line([[-12,0],[10,0],[10,-10]],color,2.4)
      } else {
        line([[-10,-8],[-1,0],[-10,8]],color,2.6);line([[2,8],[11,8]],color,2.6)
      }
      c.restore()
      text(i===2?'Выход':model.names[i],96,y+37,19,color,700,'left',190)
      text(i===2?'Вернуться в UEFI':(i===model.selected?'По умолчанию':'Вторая система'),96,y+56,12,color+'ac',500)
      if(on) line([[301,y+34],[307,y+40],[301,y+46]],color,2.5)
    }
    rect(24,576,312,68,radius,accent+'20')
    text('Дополнительно',180,616,18,accent,650,'center')
    for(let i=0;i<3;i++)circle(52+i*7,610,2,accent)
    text(model.timeout?'После '+model.timeout+' с бездействия  ·  P отключает':'Автозапуск выключен',180,668,12,ink+'90',500,'center')
  }
  function encode(canvas,m,logo) {
    const bytes=new Uint8Array(256+360*720*12)
    bytes.set([86,89,82,49,m.selected,m.timeout,1])
    if(![0,1].includes(m.selected)||!Number.isInteger(m.timeout)||m.timeout<0||m.timeout>60) throw Error('Проверь таймер и систему по умолчанию')
    if(m.paths[0].toLowerCase()===m.paths[1].toLowerCase()) throw Error('Пути должны отличаться')
    for(let i=0;i<2;i++){
      const p=m.paths[i]
      if(p.length>100||!/^\\EFI\\(?:[a-zA-Z0-9_-]+\\)*[a-zA-Z0-9_-]+\.efi$/i.test(p)||!p.startsWith('\\EFI\\')||/^\\EFI\\BOOT\\BOOT(AA64|ARM|X64)\.EFI$/i.test(p)) throw Error('Путь '+(i+1)+' должен вести к другому .efi в \\EFI\\ без пробелов')
      bytes.set(new TextEncoder().encode(p),16+104*i)
    }
    let off=256
    for(let i=0;i<3;i++){
      draw(canvas,m,i,logo)
      const data=canvas.getContext('2d').getImageData(0,0,360,720).data
      let last=-1,n=0
      function flush(){ bytes[off++]=n; bytes[off++]=n>>8; bytes[off++]=last; bytes[off++]=last>>8 }
      for(let j=0;j<data.length;j+=4){
        const v=((data[j]&248)<<8)|((data[j+1]&252)<<3)|(data[j+2]>>3)
        if(v!==last||n===65535){if(n) flush(); n=0; last=v}
        n++
      }
      flush()
    }
    return bytes.slice(0,off)
  }
  return {defaults,draw,encode}
})()
if(typeof module!=='undefined') module.exports=Veyra
