#include "services.h"

u32 pixels[HEIGHT][WIDTH] __attribute__((aligned(4096)));
static Disk disks[MAX_DISKS];
static struct {Header header;void *fn[14];} runtime;
static u8 raw[LIMIT], area[2][LIMIT] __attribute__((aligned(4096)));

static bool relocate(u8 *base,u32 size,u32 rva,u32 len,u64 delta){
    if(rva>size||len>size-rva)return false;
    while(len){
        if(len<8)return false;
        u32 page=get32(base+rva),block=get32(base+rva+4);
        if(block<8||block>len||block%2)return false;
        for(u32 j=8;j<block;j+=2){
            u16 fix=get16(base+rva+j);
            if(!(fix>>12))continue;
            u64 off=(u64)page+(fix&4095);
            if(fix>>12!=10||off+8>size)return false;
            u64 value=get64(base+off)+delta;
            memcpy(base+off,&value,8);
        }
        len-=block;rva+=block;
    }
    return true;
}
static bool load_pe(unsigned slot,File *f){
    u32 len=f->size;
    if(len<256||len>LIMIT||!readfile(f,0,raw,len)||get16(raw)!=0x5a4d)return false;
    u32 off=get32(raw+60);
    if(off>len-184||get32(raw+off)!=0x4550||get16(raw+off+4)!=0xaa64)return false;
    u32 num=get16(raw+off+6),opts=get16(raw+off+20);
    const u8 *opt=raw+off+24;
    if(!num||num>96||opts<160||off+24+opts+num*40>len||
       get16(opt)!=0x20b||get16(opt+68)!=10)return false;
    u32 size=get32(opt+56),head=get32(opt+60),entry=get32(opt+16);
    if(size>LIMIT||size<4096||head>len||head>size||entry>=size||entry%4)return false;
    u8 *base=area[slot];
    memset(base,0,size);memcpy(base,raw,head);
    bool executable=false;
    for(u32 i=0;i<num;i++){
        const u8 *s=opt+opts+40*i;
        u32 va=get32(s+12),bytes=get32(s+16),pos=get32(s+20);
        if(va>=size||bytes>size-va||pos>len||bytes>len-pos||get32(s+8)>size-va)return false;
        if(entry>=va&&entry-va<bytes&&(get32(s+36)&0x20000000))executable=true;
        memcpy(base+va,raw+pos,bytes);
    }
    if(!executable||!relocate(base,size,get32(opt+152),get32(opt+156),(u64)base-get64(opt+24)))return false;
    __asm__ volatile("dsb sy; ic iallu; dsb sy; isb":::"memory");
    Image *im=&images[slot];
    im->loaded=(LoadedImage){.revision=0x1000,.parent=slot?&images[0]:0,.sys=&system_table,
        .device=f->vol,.path=im->path,.base=base,.size=size,.code=1,.data=2,.unload=unsupported};
    im->entry=(void *)(base+entry);
    return true;
}
static u64 launch(Image *im,u64 *size,u16 **exit_data){
    (void)size;(void)exit_data;
    if((im!=images&&im!=images+1)||im->busy||!im->entry)return BAD;
    im->busy=true;
    print("StartImage ");number(im-images);print("\r\n");
    u64 status=im->entry(im,&system_table);
    print("ReturnImage ");number(im-images);print(" status ");number(status);print("\r\n");
    im->busy=false;im->entry=0;
    return status;
}
static u64 load(u8 policy,void *parent,const u8 *path,void *src,u64 bytes,Image **out){
    (void)policy;(void)bytes;
    if(parent!=images||src||!path||!out||images[1].busy)return UNSUPPORTED;
    unsigned id=path[4];
    if(id>=volume_count||memcmp(path,paths[id],6)||path[6]!=4||path[7]!=4)return BAD;
    u32 len=get16(path+8);
    if(len<6||len>206||len%2||get16(path+6+len-2))return BAD;
    File f;
    if(!lookup(&volumes[id],(const u16 *)(path+10),&f))return MISSING;
    memcpy(images[1].path,path+6,len+4);
    if(!load_pe(1,&f))return ERR(1);
    *out=images+1;return 0;
}
static void seal(Header *h,u64 signature,u32 size){
    *h=(Header){signature,0x2000a,size,0,0};
    h->crc=crc32(h,size);
}
static void setup(void){
    for(int i=0;i<44;i++)boot.fn[i]=unsupported;
    boot.fn[5]=allocate;boot.fn[6]=release;boot.fn[16]=protocol;boot.fn[17]=0;
    boot.fn[7]=create_event;boot.fn[8]=set_timer;
    boot.fn[11]=close_event;boot.fn[12]=check_event;
    boot.fn[22]=load;boot.fn[23]=launch;boot.fn[28]=stall;boot.fn[29]=ok;
    boot.fn[32]=protocol;boot.fn[36]=handles;boot.fn[37]=locate;
    seal(&boot.header,0x56524553544f4f42ULL,sizeof(boot));
    for(unsigned i=0;i<14;i++)runtime.fn[i]=unsupported;
    runtime.fn[10]=power;
    seal(&runtime.header,0x56524553544e5552ULL,sizeof(runtime));
    system_table=(System){.vendor=linux_launcher()?(const u16*)u"Veyra Lab":(const u16*)u"Veyra",.revision=4,.runtime=&runtime,.in_handle=keyboard,.in=keyboard,
        .out_handle=console,.out=console,.err_handle=console,.err=console,.boot=&boot};
    seal(&system_table.header,0x5453595320494249ULL,sizeof(system_table));
    for(unsigned i=0;i<part_count;i++){
        media[i]=(Media){i+1,0,1,1,1,0,512,1,parts[i].length-1};
        io[i]=(BlockIO){65536,&media[i],unsupported,read_blocks,unsupported,unsupported,&parts[i]};
    }
    for(unsigned i=0;i<volume_count;i++){
        fs[i]=(FS){65536,open_volume,&volumes[i]};
        u8 path[]={1,1,6,0,i,0,0x7f,0xff,4,0};
        memcpy(paths[i],path,sizeof(path));
    }
}
void firmware_main(void){
    print("Veyra firmware 0.4 / virt ARM64\r\n");
    if(!init_display()){print("ramfb unavailable\r\n");return;}
    unsigned n=init_disks(disks);
    print("VirtIO disks: ");number(n);print("\r\n");
    for(unsigned i=0;i<n;i++)discover(&disks[i]);
    setup();
    const u16 file[]=u"\\EFI\\BOOT\\BOOTAA64.EFI";
    for(unsigned i=0;i<volume_count;i++){
        File f;
        if(!lookup(&volumes[i],file,&f))continue;
        u8 *p=images[0].path;
        p[0]=4;p[1]=4;p[2]=sizeof(file)+4;
        memcpy(p+4,file,sizeof(file));
        memcpy(p+4+sizeof(file),paths[i]+6,4);
        if(load_pe(0,&f)){launch(images,0,0);return;}
        print("Rejected boot file\r\n");
    }
    print("No compatible EFI loader\r\n");
}
