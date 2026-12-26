#pragma once
#include "storage.h"
// AArch64 UEFI ABI subset used by Veyra. Not a complete OS boot environment.
#define ERR(n) ((1ULL<<63)|(n))
#define BAD ERR(2)
#define UNSUPPORTED ERR(3)
#define MISSING ERR(14)
#define NO_MEMORY ERR(9)
#define LIMIT (8U<<20)
typedef struct { u64 signature; u32 revision,size,crc,reserved; } Header;
typedef struct { Header header; void *fn[44]; } Boot;
typedef struct {
    Header header; const u16 *vendor;u32 revision;
    void *in_handle,*in,*out_handle,*out,*err_handle,*err,*runtime;
    Boot *boot;u64 count;void *tables;
} System;
typedef struct {
    u32 revision;void *parent; System *sys; Volume *device; void *path,*reserved;
    u32 option_size;void *options,*base;u64 size;u32 code,data;void *unload;
} LoadedImage;
typedef struct {
    LoadedImage loaded;
    u64 (*entry)(void *,System *);
    bool busy;
    u8 path[212];
} Image;
typedef struct {u64 rev;void *ops[10];File file;u64 pos;Volume *vol;} Handle;
typedef struct {u64 rev;void *open;Volume *vol;} FS;
typedef struct {u32 version,w,h,format,masks[4],stride;} Info;
typedef struct {u32 count,mode;Info *info;u64 size;void *fb;u64 bytes;} Mode;
typedef struct {void *query,*set,*blt;Mode *mode;} Graphics;
static u64 unsupported(void){return UNSUPPORTED;}
static u64 ok(void){return 0;}
// One relative event for the boot menu. Times are supplied in 100 ns units.
static struct {bool allocated;u64 deadline;} event;
static u64 create_event(u32 type,u64 tpl,void *notify,void *ctx,void **result){
    (void)tpl;(void)ctx;
    if(type!=0x80000000||notify||event.allocated)return UNSUPPORTED;
    event.allocated=true;event.deadline=0;*result=&event;return 0;
}
static u64 set_timer(void *ev,u32 kind,u64 ticks){
    if(ev!=&event||!event.allocated)return BAD;
    if(kind==1||kind>2)return UNSUPPORTED;
    event.deadline=kind==2?micros()+ticks/10:0;
    return 0;
}
static u64 check_event(void *ev){
    if(ev!=&event||!event.allocated)return BAD;
    if(!event.deadline||micros()<event.deadline)return ERR(6);
    event.deadline=0;return 0;
}
static u64 close_event(void *ev){
    if(ev!=&event||!event.allocated)return BAD;
    event.allocated=false;return 0;
}
static u64 stall(u64 delay){
    u64 start=micros();while(micros()-start<delay){}return 0;
}
static u64 console_write(void *self,const u16 *s){
    (void)self;
    while(*s){char str[2]={*s<128?*s:'?',0};print(str);s++;}return 0;
}
static u64 key(void *self,u16 *state){
    (void)self;
    int c=input();
    if(c<0)return ERR(6);
    state[0]=state[1]=0;
    switch(c){
        case 'w':state[0]=1;break;
        case 's':state[0]=2;break;
        case 'd':state[0]=3;break;
        case 'a':state[0]=4;break;
        case 'q':state[0]=23;break;
        case '\n':state[1]=13;break;
        default:state[1]=c;
    }
    print("Input\r\n");return 0;
}
static u64 blt(void *self,u32 *buf,u32 op,u64 sx,u64 sy,u64 dx,u64 dy,u64 w,u64 h,u64 delta){
    (void)self;
    if(!buf||dx>=WIDTH||dy>=HEIGHT||w>WIDTH-dx||h>HEIGHT-dy)return BAD;
    if(op!=0&&op!=2)return UNSUPPORTED;
    if(!delta)delta=w*4;
    for(u64 j=0;j<h;j++){
        u32 *row=&pixels[dy+j][dx];
        if(!op){for(u64 i=0;i<w;i++)row[i]=*buf;}
        else memcpy(row,(u8 *)buf+(sy+j)*delta+sx*4,w*4);
    }
    if(!op&&w==WIDTH&&h==HEIGHT)print("GOP fill\r\n");
    if(op==2&&dy+h==HEIGHT)print("GOP frame\r\n");
    return 0;
}
static Info info={0,WIDTH,HEIGHT,1,{0},WIDTH};
static Mode mode={1,0,&info,sizeof(info),pixels,sizeof(pixels)};
static Graphics gop={unsupported,unsupported,blt,&mode};
static void *console[]={ok,console_write,unsupported,unsupported,unsupported,unsupported,ok,unsupported,unsupported,0};
static void *keyboard[]={ok,key,0};
static Boot boot;
static System system_table;
static FS fs[MAX_VOLUMES];
typedef struct {u32 id;u8 removable,present,logical,readonly,cache;u32 size,align;u64 last;} Media;
typedef struct {u64 rev;Media *media;void *reset,*read,*write,*flush;Part *part;} BlockIO;
static Media media[MAX_PARTS];
static BlockIO io[MAX_PARTS];
static u64 read_blocks(BlockIO *b,u32 id,u64 lba,u64 bytes,u8 *dst){
    if(!dst||id!=b->media->id||bytes%512||lba>=b->part->length||bytes/512>b->part->length-lba)return BAD;
    for(u64 i=0;i<bytes/512;i++)
        if(!read_sector(b->part->disk,b->part->start+lba+i,dst+i*512))return ERR(7);
    return 0;
}
static u8 paths[MAX_VOLUMES][12];
static Image images[2];

// Bounded first-fit pool for EFI applications; no host allocation or virtual memory.
static u8 heap[12<<20] __attribute__((aligned(16)));
typedef struct Block {u64 size,busy;} Block;
static u64 allocate(u32 type,u64 bytes,void **result){
    (void)type;
    if(!result||!bytes||bytes>sizeof(heap)-16)return NO_MEMORY;
    bytes=(bytes+15)&~15ULL;
    for(u64 off=0;off<sizeof(heap);){
        Block *b=(Block *)(heap+off);
        if(!b->size)b->size=sizeof(heap)-off-16;
        if(!b->busy&&b->size>=bytes){
            if(b->size>=bytes+32){
                Block *split=(Block *)(heap+off+16+bytes);
                *split=(Block){b->size-bytes-16,0};b->size=bytes;
            }
            b->busy=1;*result=b+1;return 0;
        }
        off+=16+b->size;
    }
    return NO_MEMORY;
}
static u64 release(void *ptr){
    Block *prev=0;bool found=false;
    for(u64 off=0;off<sizeof(heap);){
        Block *b=(Block *)(heap+off);
        if(!b->size)break;
        off+=16+b->size;
        if(b+1==ptr&&b->busy){b->busy=0;found=true;}
        if(prev&&!prev->busy&&!b->busy)prev->size+=16+b->size;
        else prev=b;
    }
    return found?0:BAD;
}
static u64 read_handle(Handle *h,u64 *n,void *out){
    if(!h->file.vol||h->pos>h->file.size)return BAD;
    if(*n>h->file.size-h->pos)*n=h->file.size-h->pos;
    if(!readfile(&h->file,h->pos,out,*n))return ERR(7);
    h->pos+=*n;return 0;
}
static u64 position(Handle *h,u64 n){
    if(n>h->file.size)return BAD;
    h->pos=n;return 0;
}
static u64 open_file(Handle *parent,Handle **result,const u16 *path,u64 mode,u64 attr);
static u64 create_handle(Volume *vol,Handle **result,File file){
    void *p;
    if(allocate(2,sizeof(Handle),&p))return NO_MEMORY;
    Handle *h=p;
    *h=(Handle){65536,{open_file,release,unsupported,read_handle,unsupported,unsupported,position,unsupported,unsupported,unsupported},file,0,vol};
    *result=h;return 0;
}
static u64 open_file(Handle *parent,Handle **result,const u16 *path,u64 mode,u64 attr){
    (void)attr;
    File f;
    if(mode!=1)return ERR(8);
    if(!lookup(parent->vol,path,&f))return MISSING;
    return create_handle(parent->vol,result,f);
}
static u64 open_volume(FS *self,Handle **result){
    return create_handle(self->vol,result,(File){0});
}
static u64 locate(const u32 *guid,void *keyptr,void **out){
    (void)keyptr;
    if(*guid!=0x9042a9de)return MISSING;
    *out=&gop;return 0;
}
static u64 protocol(void *handle,const u32 *guid,void **out){
    if(*guid==0x964e5b21)for(unsigned i=0;i<part_count;i++)if(handle==&io[i]){
        *out=handle;return 0;
    }
    for(unsigned i=0;i<volume_count;i++)if(handle==&volumes[i]){
        if(*guid==0x964e5b22){*out=&fs[i];return 0;}
        if(*guid==0x09576e91){*out=paths[i];return 0;}
    }
    for(unsigned i=0;i<2;i++)if(handle==&images[i]&&*guid==0x5b1b31a1){
        *out=&images[i].loaded;return 0;
    }
    return UNSUPPORTED;
}
static u64 handles(u32 search,const u32 *guid,void *keyptr,u64 *count,void ***list){
    (void)keyptr;
    if(search==2&&*guid==0x964e5b21&&part_count){
        void *buf;
        if(allocate(2,part_count*sizeof(void *),&buf))return NO_MEMORY;
        *list=buf;*count=part_count;
        for(unsigned i=0;i<part_count;i++)(*list)[i]=&io[i];
        return 0;
    }
    if(search!=2||*guid!=0x964e5b22||!volume_count)return MISSING;
    void *p;
    if(allocate(2,volume_count*sizeof(void *),&p))return NO_MEMORY;
    *list=p;*count=volume_count;
    for(unsigned i=0;i<volume_count;i++)(*list)[i]=&volumes[i];
    return 0;
}
