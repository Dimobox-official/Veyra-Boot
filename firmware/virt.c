// QEMU virt only. All platform MMIO is kept out of the filesystem and EFI layers.
#include "board.h"
#define REG(type,addr) (*(volatile type *)(uintptr_t)(addr))
#define UART 0x09000000
#define CFG 0x09020000
#define barrier() __asm__ volatile ("dsb sy" ::: "memory")
#define be32 __builtin_bswap32
#define be64 __builtin_bswap64

// Identity mapping, 4 KiB granule, EL1. Normal non-cacheable RAM for coherent DMA.
static u64 l1[512] __attribute__((aligned(4096)));
static u64 l2[512] __attribute__((aligned(4096)));
void map_virt(void){
    for(unsigned i=0;i<512;i++)
        l2[i]=((u64)i<<21) | (i<32 ? 0x781 : 0x605);
    l1[0]=(u64)l2|3;
    l1[1]=0x40000701;
    __asm__ volatile(
        "dsb sy; msr mair_el1,%0; msr tcr_el1,%1; msr ttbr0_el1,%2; isb;"
        "tlbi vmalle1; dsb sy; isb; mrs x9,sctlr_el1; orr x9,x9,#1;"
        "msr sctlr_el1,x9; isb"
        ::"r"(0x0444ULL),"r"(0x803019ULL),"r"((u64)l1):"x9","memory");
}

void print(const char *s){
    while(*s){
        while(REG(u32,UART+24)&32){}
        REG(u32,UART)=(u8)*s++;
    }
}
int input(void){return REG(u32,UART+24)&16 ? -1 : (int)(REG(u32,UART)&255);}
u64 micros(void){
    u64 t, hz;
    __asm__ volatile("isb; mrs %0, cntpct_el0; mrs %1, cntfrq_el0":"=r"(t),"=r"(hz));
    return (t/hz)*1000000+((t%hz)*1000000)/hz;
}
static void cfg_read(u8 *out,unsigned n){while(n--)*out++=REG(u8,CFG);}
bool linux_launcher(void){
    u8 entry[64];
    REG(u16,CFG+8)=__builtin_bswap16(0x19);
    cfg_read(entry,4);
    u32 count=be32(get32(entry));
    for(unsigned i=0;i<count && i<512;i++){
        cfg_read(entry,sizeof(entry));
        if(!memcmp(entry+8,"opt/veyra/lab",14))return true;
    }
    return false;
}
void power(u32 kind){
    print(kind==2?"System off\r\n":"System reset\r\n");
    // QEMU virt exposes PSCI through HVC when virtualization is disabled.
    register u64 function __asm__("x0")=kind==2?0x84000008u:0x84000009u;
    __asm__ volatile ("hvc #0":"+r"(function)::"memory");
    for(;;)__asm__ volatile("wfe");
}
bool init_display(void){
    u8 entry[64];
    REG(u16,CFG+8)=__builtin_bswap16(0x19);
    cfg_read(entry,4);
    u32 count=be32(get32(entry));
    for(unsigned i=0;i<count && i<512;i++){
        cfg_read(entry,sizeof(entry));
        if(memcmp(entry+8,"etc/ramfb",10))continue;
        struct __attribute__((packed)) {
            u64 addr; u32 format,flags,width,height,stride;
        } fb={be64((u64)pixels),be32(0x34325258),0,be32(WIDTH),be32(HEIGHT),be32(WIDTH*4)};
        volatile struct {u32 ctrl,size;u64 addr;} req={
            be32(((u32)__builtin_bswap16(get16(entry+4))<<16)|0x18),be32(sizeof(fb)),be64((u64)&fb)
        };
        barrier();
        REG(u64,CFG+16)=be64((u64)&req);
        barrier();
        return req.ctrl==0;
    }
    return false;
}

// Modern VirtIO MMIO. One outstanding read at a time per disk.
struct Desc {u64 addr;u32 bytes;u16 flags,next;};
struct Queue {
    struct Desc desc[8] __attribute__((aligned(16)));
    struct {u16 flags,index,ring[8],unused;} avail;
    volatile struct {u16 flags,index;u32 ring[16];u16 unused;} used;
    struct {u32 type,reserved;u64 sector;} header;
    u8 buffer[512];
    volatile u8 status;
    uintptr_t base;
    bool stopped;
};
static struct Queue queues[MAX_DISKS];
#define V(offset) REG(u32,base+(offset))
static void queue_ptr(uintptr_t base,unsigned offset,void *ptr){
    V(offset)=(u32)(uintptr_t)ptr;
    V(offset+4)=(u32)((u64)ptr>>32);
}
unsigned init_disks(Disk *disks){
    unsigned n=0;
    for(uintptr_t base=0x0a000000;base<0x0a004000 && n<MAX_DISKS;base+=0x200){
        if(V(0)!=0x74726976 || V(4)!=2 || V(8)!=2)continue;
        V(0x70)=0;barrier();
        if(V(0x70)!=0)continue;
        V(0x70)=1; V(0x70)=3;
        V(0x14)=1;
        if(!(V(0x10)&1))continue;
        V(0x24)=0; V(0x20)=0;
        V(0x24)=1; V(0x20)=1;
        V(0x70)=11;
        if(!(V(0x70)&8))continue;
        V(0x30)=0;
        if(V(0x34)<8)continue;
        struct Queue *q=&queues[n];
        q->base=base;
        V(0x38)=8;
        queue_ptr(base,0x80,q->desc);
        queue_ptr(base,0x90,&q->avail);
        queue_ptr(base,0xa0,(void*)&q->used);
        V(0x44)=1; V(0x70)=15;
        disks[n++]=(Disk){((u64)V(0x104)<<32)|V(0x100),(uintptr_t)q};
    }
    return n;
}
bool read_sector(Disk *disk,u64 lba,void *dest){
    struct Queue *q=(void *)disk->transport;
    if(lba>=disk->blocks||q->stopped)return false;
    uintptr_t base=q->base;
    q->header.sector=lba;
    q->status=0xff;
    q->desc[0]=(struct Desc){(u64)&q->header,16,1,1};
    q->desc[1]=(struct Desc){(u64)q->buffer,512,3,2};
    q->desc[2]=(struct Desc){(u64)&q->status,1,2,0};
    q->avail.ring[q->avail.index%8]=0;
    barrier();q->avail.index++;barrier();
    V(0x50)=0;
    u64 deadline=micros()+1000000;
    while(q->used.index!=q->avail.index){
        if(micros()>deadline){q->stopped=true;return false;}
    }
    barrier();
    V(0x64)=V(0x60);
    if(q->status)return false;
    memcpy(dest,q->buffer,512);
    return true;
}
