const fs=require('node:fs'),volume=require('./image')
const read=p=>fs.readFileSync(p)
const efi=read('EFI/BOOT/BOOTAA64.EFI'),theme=read('EFI/BOOT/MENU.BIN')
let html=read('studio.html').toString()
for(const src of ['theme.js','image.js','gpt.js','boot-check.js']){
  html=html.replace('<script src="'+src+'"></script>',()=>'<script>\n'+read(src)+'\n</script>')
}
fs.writeFileSync('Veyra.html',html.replace('__BINARY__',efi.toString('base64')))
fs.writeFileSync('Veyra-ARM64.img',volume(efi,theme))
