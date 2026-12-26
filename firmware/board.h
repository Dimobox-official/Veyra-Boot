#pragma once

typedef __UINT8_TYPE__ u8;
typedef __UINT16_TYPE__ u16;
typedef __UINT32_TYPE__ u32;
typedef __UINT64_TYPE__ u64;
typedef __SIZE_TYPE__ size_t;
typedef __UINTPTR_TYPE__ uintptr_t;
typedef _Bool bool;
#define true 1
#define false 0
typedef struct { u64 blocks; uintptr_t transport; } Disk;
#define WIDTH 360
#define HEIGHT 720
#define MAX_DISKS 4
extern u32 pixels[HEIGHT][WIDTH];
void print(const char *);
void number(u64);
int input(void);
u64 micros(void);
bool init_display(void);
bool linux_launcher(void);
void power(u32);
unsigned init_disks(Disk *);
bool read_sector(Disk *, u64 lba, void *dest);
void *memcpy(void *,const void *,size_t);
void *memset(void *,int,size_t);
int memcmp(const void *,const void *,size_t);
static inline u16 get16(const u8 *p){return p[0]|((u16)p[1]<<8);}
static inline u32 get32(const u8 *p){return get16(p)|((u32)get16(p+2)<<16);}
static inline u64 get64(const u8 *p){return get32(p)|((u64)get32(p+4)<<32);}
