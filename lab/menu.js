'use strict'
const path=require('node:path')
const {spawn}=require('node:child_process')
const {start}=require('./run')
function menuArgs(exe){
 return ['-machine','virt','-cpu','cortex-a72','-m','256','-bios','firmware/Veyra-virt.bin',
  '-L',path.join(path.dirname(exe),'share'),'-device','ramfb','-global','virtio-mmio.force-legacy=false',
  '-fw_cfg','name=opt/veyra/lab,string=1','-drive','if=none,id=veyra,file=Veyra-ARM64.img,format=raw,readonly=on',
  '-device','virtio-blk-device,drive=veyra','-serial','stdio','-monitor','none','-nic','none']
}
if(require.main===module){
 const [exe,...files]=process.argv.slice(2)
 if(!exe)throw Error('Provide the full path to qemu-system-aarch64')
 console.log('Use this terminal: T tools, W/S select, Enter choose, Enter confirm. Select Linux Files to open copies.')
 const vm=spawn(exe,menuArgs(exe),{cwd:path.resolve(__dirname,'..'),windowsHide:true,stdio:['inherit','pipe','inherit']})
 let tail='',requested=false
 vm.stdout.on('data',data=>{
   tail=(tail+data).slice(-4096)
   const mode=tail.match(/VEYRA_OPEN_(LINUX|FILES|EDITOR)\r\n/)
   if(mode)requested=mode[1]
   process.stdout.write(data)
 })
 vm.on('close',code=>{
   if(code===0&&requested)start(exe,files,requested)
   else process.exitCode=code??1
 })
}
module.exports=menuArgs
