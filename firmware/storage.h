#pragma once
#include "board.h"
#define MAX_VOLUMES 16
#define MAX_PARTS 256
typedef struct {Disk *disk;u64 start,length;} Part;
extern Part parts[MAX_PARTS];
extern unsigned part_count;
typedef struct {
    Disk *disk;
    u64 base;
    u32 count,fat,root,root_size,data,clusters,root32;
    u8 spc;
    bool fat32;
} Volume;
typedef struct {Volume *vol;u32 cluster,size;} File;
extern Volume volumes[MAX_VOLUMES];
extern unsigned volume_count;
u32 crc32(const void *,size_t);
void discover(Disk *);
bool lookup(Volume *,const u16 *,File *);
bool readfile(File *,u32,void *,u32);
