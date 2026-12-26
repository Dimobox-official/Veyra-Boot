#include "storage.h"
Volume volumes[MAX_VOLUMES];
unsigned volume_count;
Part parts[MAX_PARTS];
unsigned part_count;

void *memcpy(void *d,const void *s,size_t n){
    u8 *p=d;const u8 *q=s;
    while(n--)*p++=*q++;
    return d;
}
void *memset(void *d,int v,size_t n){
    u8 *p=d;while(n--)*p++=v;return d;
}
int memcmp(const void *d,const void *s,size_t n){
    const u8 *a=d,*b=s;
    for(size_t i=0;i<n;i++)if(a[i]!=b[i])return a[i]-b[i];
    return 0;
}
void number(u64 v){
    char s[22];unsigned i=21;s[i]=0;
    do{s[--i]='0'+v%10;v/=10;}while(v);
    print(s+i);
}
u32 crc32(const void *data,size_t len){
    const u8 *p=data;
    u32 c=~0u;
    while(len--){
        c^=*p++;
        for(int i=0;i<8;i++)c=(c>>1)^((0-(c&1))&0xedb88320);
    }
    return ~c;
}
static void probe(Disk *d,u64 start,u64 length){
    u8 s[512];
    if(!read_sector(d,start,s))return;
    if(!memcmp(s,"ANDROID!",8)){
        print("Android boot header v");number(get32(s+40));print(" (inventory only)\r\n");return;
    }
    if(!memcmp(s,"VNDRBOOT",8)){print("Android vendor boot\r\n");return;}
    if(!memcmp(s+3,"NTFS    ",8)){print("NTFS (inventory only)\r\n");return;}
    if(get16(s+510)!=0xaa55||get16(s+11)!=512||volume_count>=MAX_VOLUMES)return;
    u32 count=get16(s+19);if(!count)count=get32(s+32);
    u32 spc=s[13],reserved=get16(s+14),fats=s[16];
    u32 fat_size=get16(s+22);if(!fat_size)fat_size=get32(s+36);
    u32 roots=(get16(s+17)+15)/16;
    u64 root=reserved+(u64)fats*fat_size,data=root+roots;
    if(count>length||!reserved||!fats||fats>2||!spc||spc>128||(spc&(spc-1))||data>=count)return;
    u32 clusters=(count-data)/spc;
    bool fat32=clusters>=65525;
    if(clusters<4085||clusters>0x0fffffee||fat32!=(roots==0)||
       (u64)fat_size*512<(u64)(clusters+2)*(fat32?4:2))return;
    volumes[volume_count++]=(Volume){d,start,count,reserved,root,roots,data,clusters,
        fat32?get32(s+44):0,spc,fat32};
    print(fat32?"FAT32":"FAT16");print(" volume ");number(volume_count);print("\r\n");
}

// Only accept mutually consistent primary and backup GPT metadata.
static u8 entries[256*128];
static bool gpt_header(u8 *s,u64 at,u64 other){
    if(memcmp(s,"EFI PART",8)||get32(s+8)!=65536||get32(s+12)!=92||
       get64(s+24)!=at||get64(s+32)!=other||get32(s+84)!=128)return false;
    u32 crc=get32(s+16);memset(s+16,0,4);
    return crc32(s,92)==crc;
}
static bool used(const u8 *e){
    for(int j=0;j<16;j++)if(e[j])return true;
    return false;
}
static bool gpt(Disk *d,u8 *h){
    u8 b[512],tmp[512];
    u64 end=d->blocks-1;
    if(!gpt_header(h,1,end)||!read_sector(d,end,b)||!gpt_header(b,end,1)||
       memcmp(h+40,b+40,32)||memcmp(h+80,b+80,12))return false;
    u64 start=get64(h+72),backup=get64(b+72),first=get64(h+40),last=get64(h+48);
    u32 n=get32(h+80),sectors=(n+3)/4;
    if(n<128||n>256||first>last||last>=end||start<2||start>=first||
       first-start<sectors||backup<=last||backup>=end||end-backup<sectors)return false;
    for(u32 i=0;i<sectors;i++){
        u8 *p=entries+512*i;
        if(!read_sector(d,start+i,p)||!read_sector(d,backup+i,tmp)||
           memcmp(p,tmp,(i==sectors-1 && n%4)?128*(n%4):512))return false;
    }
    if(crc32(entries,n*128)!=get32(h+88))return false;
    for(u32 i=0;i<n;i++){
        const u8 *e=entries+i*128;
        if(!used(e))continue;
        u64 lo=get64(e+32),hi=get64(e+40);
        if(lo<first||hi>last||lo>hi||!used(e+16))return false;
        for(u32 j=0;j<i;j++){
            const u8 *prev=entries+j*128;
            if(used(prev)&&(!memcmp(prev+16,e+16,16)||
                (lo<=get64(prev+40)&&hi>=get64(prev+32))))return false;
        }
    }
    for(u32 i=0;i<n;i++){
        const u8 *e=entries+i*128;
        if(!used(e))continue;
        char name[37]={0};
        for(int j=0;j<36;j++){
            u16 ch=get16(e+56+j*2);
            if(!ch)break;
            name[j]=(ch>=32&&ch<127)?ch:'?';
        }
        print("GPT ");number(i+1);print(" ");print(name);print(" LBA ");number(get64(e+32));print("\r\n");
        if(part_count<MAX_PARTS)
            parts[part_count++]=(Part){d,get64(e+32),get64(e+40)-get64(e+32)+1};
        probe(d,get64(e+32),get64(e+40)-get64(e+32)+1);
    }
    return true;
}
void discover(Disk *d){
    u8 header[512],mbr[512];
    if(!read_sector(d,0,mbr)||!read_sector(d,1,header))return;
    if(!memcmp(header,"EFI PART",8)||mbr[450]==238){
        if(!gpt(d,header))print("GPT rejected\r\n");
    }else probe(d,0,d->blocks);
}
static bool sector(Volume *v,u32 n,u8 *data){
    return n<v->count&&read_sector(v->disk,v->base+n,data);
}
static bool valid(Volume *v,u32 c){return c>=2&&c-2<v->clusters;}
static u32 next(Volume *v,u32 c){
    u8 s[512];u32 off=c*(v->fat32?4:2);
    if(!valid(v,c)||!sector(v,v->fat+off/512,s))return 0;
    return v->fat32?(get32(s+off%512)&0x0fffffff):get16(s+off%512);
}
static int upper(int c){return c>='a'&&c<='z'?c-32:c;}
static bool matches(const u8 *entry,const u16 *s,unsigned len){
    char shortname[13];unsigned p=0;
    for(unsigned i=0;i<11;i++){
        if(entry[i]==' ')continue;
        if(i==8)shortname[p++]='.';
        shortname[p++]=entry[i];
    }
    if(p!=len)return false;
    for(unsigned i=0;i<len;i++)if(upper(s[i])!=upper(shortname[i]))return false;
    return true;
}
static bool find(Volume *v,u32 dir,const u16 *s,unsigned len,u8 *out){
    bool root=!dir&&!v->fat32;
    u8 block[512],sum=0;u16 name[104]={0};int expected=-1;
    for(u32 visited=0;visited<128 && (root||valid(v,dir));visited++){
        u32 first=root?v->root:v->data+(dir-2)*v->spc;
        for(u32 j=0;j<(root?v->root_size:v->spc);j++){
            if(!sector(v,first+j,block))return false;
            for(u32 i=0;i<512;i+=32){
                const u8 *e=block+i;
                if(!e[0])return false;
                if(e[0]==0xe5){expected=-1;continue;}
                if(e[11]==15){
                    static const u8 offsets[]={1,3,5,7,9,14,16,18,20,22,24,28,30};
                    int part=e[0]&63;
                    if(e[0]&64){expected=part;sum=e[13];memset(name,0,sizeof(name));}
                    if(!part||part>8||part!=expected||sum!=e[13]){expected=-1;continue;}
                    for(int k=0;k<13;k++)name[13*(part-1)+k]=get16(e+offsets[k]);
                    expected--;continue;
                }
                bool match=matches(e,s,len);
                if(!expected&&len<104&&name[len]==0){
                    u8 checksum=0;
                    for(unsigned k=0;k<11;k++)checksum=((checksum>>1)|(checksum<<7))+e[k];
                    bool ok=sum==checksum;
                    for(unsigned k=0;k<len;k++)if(upper(s[k])!=upper(name[k]))ok=false;
                    match|=ok;
                }
                expected=-1;
                if(!(e[11]&8)&&match){memcpy(out,e,32);return true;}
            }
        }
        if(root)break;
        dir=next(v,dir);
    }
    return false;
}
bool lookup(Volume *v,const u16 *path,File *f){
    u32 dir=v->root32;
    if(*path=='\\')path++;
    for(unsigned depth=0;depth<32;depth++){
        unsigned len=0;u8 e[32];
        while(len<101&&path[len]&&path[len]!='\\')len++;
        if(!len||len>100||!find(v,dir,path,len,e))return false;
        u32 c=get16(e+26);
        if(v->fat32)c|=(u32)get16(e+20)<<16;
        if(!valid(v,c))return false;
        path+=len;
        if(!*path){
            if(e[11]&16)return false;
            *f=(File){v,c,get32(e+28)};return true;
        }
        if(!(e[11]&16))return false;
        dir=c;path++;
    }
    return false;
}
bool readfile(File *f,u32 at,void *dst,u32 n){
    u8 tmp[512],*p=dst;
    Volume *v=f->vol;u32 c=f->cluster,unit=512*v->spc;
    if(at>f->size||n>f->size-at||at>16777216||n>16777216)return false;
    while(at>=unit){c=next(v,c);at-=unit;}
    while(n){
        if(!valid(v,c)||!sector(v,v->data+(c-2)*v->spc+at/512,tmp))return false;
        u32 take=512-at%512;
        if(take>n)take=n;
        memcpy(p,tmp+at%512,take);p+=take;at+=take;n-=take;
        if(at==unit&&n){c=next(v,c);at=0;}
    }
    return true;
}
