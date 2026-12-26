'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process')
const {prepare}=require('./prepare')
const workRoot=path.join(process.env.LOCALAPPDATA||os.homedir(),'Veyra','sessions')
function copies(files){
  if(files.length>8)throw Error('At most eight disk images per session')
  const originals=files.map(file=>{
    const absolute=path.resolve(file)
    if(!/\.(img|raw|bin)$/i.test(absolute)||/^\\\\/.test(absolute)||!fs.lstatSync(absolute).isFile())throw Error('Local .img, .bin and .raw files only')
    return absolute
  })
  fs.mkdirSync(workRoot,{recursive:true})
  const dir=fs.mkdtempSync(path.join(workRoot,'work-'))
  console.log('Working copies:',dir)
  return originals.map((file,i)=>{
    const drive='disk'+(i+1)
    const dest=path.join(dir,drive+'.img')
    fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL)
    console.log(drive, '<-',path.basename(file))
    return dest
  })
}
function linuxArgs(files,boot,mode='LINUX'){
  if(!['LINUX','FILES','EDITOR'].includes(mode))throw Error('Unknown Linux mode')
  const args=['-machine','virt','-cpu','cortex-a72','-m','256','-nic','none','-display','none','-monitor','none',
    '-serial','stdio','-kernel',boot.kernel,'-initrd',boot.initrd,'-append','console=ttyAMA0 rdinit=/init loglevel=4 panic=-1 veyra.mode='+mode,'-no-reboot']
  files.forEach((file,i)=>{
    const fd=fs.openSync(file,'r'),head=Buffer.alloc(8192)
    try{fs.readSync(fd,head)}finally{fs.closeSync(fd)}
    const wide=head.toString('ascii',4096,4104)==='EFI PART'||(head.readUInt16LE(11)===4096&&
      (head.toString('ascii',54,57)==='FAT'||head.toString('ascii',82,85)==='FAT'))
    args.push('-drive','if=none,file='+file.replaceAll(',',',,')+',format=raw,id=d'+i,
      '-device','virtio-blk-device,drive=d'+i+',serial=Veyra'+(i+1)+(wide?',logical_block_size=4096,physical_block_size=4096':''))
  })
  return args
}
function start(exe,files,mode){
  const boot=prepare(),images=copies(files)
  console.log('Starting isolated Linux VM. Use "files" to browse, "exit" to finish.')
  const child=spawn(exe,linuxArgs(images,boot,mode),{stdio:'inherit',windowsHide:true})
  child.on('exit',code=>{process.exitCode=code??1})
  child.on('error',e=>{console.error(e.message);process.exitCode=1})
}
module.exports={start,linuxArgs,copies}
if(require.main===module)start(process.argv[2]||'qemu-system-aarch64',process.argv.slice(3))
