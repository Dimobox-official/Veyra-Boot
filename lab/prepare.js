'use strict'
// Build a small ARM64 initramfs locally from pinned Alpine packages (not redistributed).
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {execFileSync}=require('node:child_process'),zlib=require('node:zlib')
const {createHash}=require('node:crypto')
const packages={
 'busybox-static-1.37.0-r34.apk':'7da9066dac6d32fd2f308b6f43940efa04c2b96efb139a9900fa322cb65b9363',
 'linux-virt-6.18.71-r0.apk':'e17336fb4cae37b378595d0853c700af8a2336707f219b94308439c8a10e73a0'
}
const root=path.join(process.env.LOCALAPPDATA||os.homedir(),'Veyra','alpine-3.23-arm64')
const hash=b=>createHash('sha256').update(b).digest('hex')
const opts={windowsHide:true,maxBuffer:120*1024*1024}
function packageFile(name){
 const file=path.join(root,name)
 if(!fs.existsSync(file)){
   console.log('Downloading verified ARM64 package',name)
   execFileSync('curl.exe',['-fLsS','--retry','2','--proto','=https','--proto-redir','=https',
     'https://dl-cdn.alpinelinux.org/alpine/v3.23/main/aarch64/'+name,'-o',file+'.part'],opts)
   if(hash(fs.readFileSync(file+'.part'))!==packages[name])throw Error('Package hash mismatch: '+name)
   fs.renameSync(file+'.part',file)
 }
 if(hash(fs.readFileSync(file))!==packages[name])throw Error('Corrupt package: '+file)
 return file
}
function prepare(){
 fs.mkdirSync(root,{recursive:true})
 const [bb,k]=Object.keys(packages).map(packageFile)
 const kernel=path.join(root,'Image'),initrd=path.join(root,'init.gz')
 const files=[],hex=n=>n.toString(16).padStart(8,'0')
 let ino=1
 function add(name,mode,body=Buffer.alloc(0)){
   const fn=Buffer.from(name+'\0')
   const header='070701'+[ino++,mode,0,0,1,0,body.length,0,0,0,0,fn.length,0].map(hex).join('')
   files.push(Buffer.from(header),fn,Buffer.alloc((4-(110+fn.length)%4)%4),body,Buffer.alloc((4-body.length%4)%4))
 }
 for(const dir of ['bin','dev','tmp','sys','proc','mnt','lib','root','etc'])add(dir,0o40755)
 function read(pkg,entry){return execFileSync('tar.exe',['-xOf',pkg,entry],opts)}
 add('bin/busybox',0o100755,read(bb,'bin/busybox.static'))
 add('bin/sh',0o120777,Buffer.from('busybox'))
 for(const [name,src] of [['init','init.sh'],['bin/files','files.sh'],['etc/profile','profile.sh']]){
   add(name,0o100755,Buffer.from(fs.readFileSync(path.join(__dirname,src),'utf8').replace(/\r/g,'')))
 }
 const version='lib/modules/6.18.71-0-virt/'
 const deps=read(k,version+'modules.dep').toString().split('\n').map(l=>l.split(':')[0])
 for(const mod of ['virtio_mmio','virtio_blk','nls_cp437','nls_iso8859-1','nls_utf8','fat','vfat','crc16','mbcache','jbd2','ext4','ntfs3','exfat','lz4hc_compress','lz4_compress','f2fs']){
   const filename=deps.find(d=>d.endsWith('/'+mod+'.ko.gz'))
   if(!filename)throw Error('Missing module '+mod)
   add('lib/'+mod+'.ko',0o100644,zlib.gunzipSync(read(k,version+filename)))
 }
 add('TRAILER!!!',0)
 const z=read(k,'boot/vmlinuz-virt')
 if(z.toString('ascii',4,8)!=='zimg'||z.toString('ascii',24,28)!=='gzip')throw Error('Unexpected kernel package')
 const off=z.readUInt32LE(8),size=z.readUInt32LE(12)
 const image=zlib.gunzipSync(z.subarray(off,off+size))
 if(image.readUInt32LE(56)!==0x644d5241)throw Error('Not ARM64 Image')
 fs.writeFileSync(kernel,image)
 fs.writeFileSync(initrd,zlib.gzipSync(Buffer.concat(files),{level:6}))
 return {kernel,initrd}
}
module.exports={prepare,root}
if(require.main===module)console.log(prepare())
