const std = @import("std");
const U = std.os.uefi;
const P = U.protocol;
const wide = std.unicode.utf8ToUtf16LeStringLiteral;
const arm32 = @sizeOf(usize) == 4;

const Candidate = struct { path: [:0]const u16, label: []const u8 };
const known = blk: {
    @setEvalBranchQuota(20000);
    break :blk [_]Candidate{
        .{ .path = wide("\\EFI\\Android\\boot.efi"), .label = "ANDROID" },
        .{ .path = wide("\\EFI\\Microsoft\\Boot\\bootmgfw.efi"), .label = "WINDOWS" },
        .{ .path = wide(if (arm32) "\\EFI\\Android\\bootarm.efi" else "\\EFI\\Android\\bootaa64.efi"), .label = "ANDROID" },
        .{ .path = wide("\\EFI\\Droid1\\boot.efi"), .label = "ANDROID 1" },
        .{ .path = wide("\\EFI\\Droid2\\boot.efi"), .label = "ANDROID 2" },
        .{ .path = wide("\\EFI\\Veyra\\Recovery1.efi"), .label = "RECOVERY 1" },
        .{ .path = wide("\\EFI\\Veyra\\Recovery2.efi"), .label = "RECOVERY 2" },
        .{ .path = wide("\\EFI\\ubuntu\\shimaa64.efi"), .label = "UBUNTU SHIM" },
        .{ .path = wide("\\EFI\\ubuntu\\grubaa64.efi"), .label = "UBUNTU GRUB" },
        .{ .path = wide("\\EFI\\debian\\grubaa64.efi"), .label = "DEBIAN GRUB" },
        .{ .path = wide("\\EFI\\fedora\\grubaa64.efi"), .label = "FEDORA GRUB" },
        .{ .path = wide("\\EFI\\systemd\\systemd-bootaa64.efi"), .label = "SYSTEMD" },
    };
};

fn isApplication(root: *const P.File, path: [:0]const u16) bool {
    var file: *const P.File = undefined;
    if (root.open(&file, path.ptr, 1, 0) != .success) return false;
    defer _ = file.close();
    var dos: [64]u8 = undefined;
    var len: usize = dos.len;
    if (file.read(&len, &dos) != .success or len != dos.len or !std.mem.eql(u8, dos[0..2], "MZ")) return false;
    const offset = std.mem.readInt(u32, dos[60..64], .little);
    if (offset < 64 or offset > 1048576 or file.setPosition(offset) != .success) return false;
    var pe: [94]u8 = undefined;
    len = pe.len;
    if (file.read(&len, &pe) != .success or len != pe.len) return false;
    return std.mem.eql(u8, pe[0..4], "PE\x00\x00") and
        std.mem.readInt(u16, pe[4..6], .little) == (if (arm32) @as(u16, 0x1c2) else 0xaa64) and
        std.mem.readInt(u16, pe[20..22], .little) >= 70 and
        std.mem.readInt(u16, pe[24..26], .little) == (if (arm32) @as(u16, 0x10b) else 0x20b) and
        std.mem.readInt(u16, pe[92..94], .little) == 10;
}
fn equal(a: []const u16, b: []const u16) bool {
    if (a.len != b.len) return false;
    for (a, b) |x, y| if (std.ascii.toLower(@intCast(x)) != std.ascii.toLower(@intCast(y))) return false;
    return true;
}
pub const Item = struct {
    dev: U.Handle,
    path: [:0]const u16,
    label: []const u8,
    volume: usize,
    configured: ?usize,
};
pub const List = struct {
    found: [32]Item = undefined,
    count: usize = 0,
    android: usize = 0,
    ntfs: usize = 0,
    vendor: usize = 0,
    fn signatures(self: *List) void {
        self.android = 0;
        self.ntfs = 0;
        self.vendor = 0;
        const bs = U.system_table.boot_services.?;
        var len: usize = 0;
        var parts: [*]U.Handle = undefined;
        if (bs.locateHandleBuffer(.by_protocol, &P.BlockIo.guid, null, &len, &parts) != .success) return;
        defer _ = bs.freePool(@ptrCast(@alignCast(parts)));
        const scratch = U.pool_allocator.alignedAlloc(u8, 4096, 4096) catch return;
        defer U.pool_allocator.free(scratch);
        for (parts[0..@min(len, 1024)]) |part| {
            const io = bs.openProtocolSt(P.BlockIo, part) catch continue;
            const m = io.media;
            if (!m.media_present or !m.logical_partition or m.io_align > 4096 or
                (m.block_size != 512 and m.block_size != 4096)) continue;
            if (io.readBlocks(m.media_id, 0, m.block_size, scratch.ptr) != .success) continue;
            if (std.mem.eql(u8, scratch[0..8], "ANDROID!")) self.android += 1 else if (std.mem.eql(u8, scratch[0..8], "VNDRBOOT")) self.vendor += 1 else if (std.mem.eql(u8, scratch[3..11], "NTFS    ")) self.ntfs += 1;
        }
    }
    fn scan(self: *List, dev: U.Handle, volume: usize, paths: [2][:0]const u16, manual: bool) void {
        const bs = U.system_table.boot_services.?;
        const fs = bs.openProtocolSt(P.SimpleFileSystem, dev) catch return;
        var root: *const P.File = undefined;
        if (fs.openVolume(&root) != .success) return;
        defer _ = root.close();
        if (manual) {
            for (paths, 0..) |path, i| {
                if (volume != 0 and (equal(path, wide("\\EFI\\BOOT\\TARGET1.EFI")) or equal(path, wide("\\EFI\\BOOT\\TARGET2.EFI")))) continue;
                if (i == 1 and equal(paths[0], path)) continue;
                if (self.count == self.found.len or !isApplication(root, path)) continue;
                var label: []const u8 = if (i == 0) "SYSTEM 1" else "SYSTEM 2";
                for (known) |k| {
                    if (equal(k.path, path)) {
                        label = k.label;
                        break;
                    }
                }
                self.found[self.count] = .{ .dev = dev, .path = path, .label = label, .volume = volume, .configured = i };
                self.count += 1;
            }
        } else {
            for (known) |k| {
                if (equal(k.path, paths[0]) or equal(k.path, paths[1])) continue;
                if (self.count == self.found.len or !isApplication(root, k.path)) continue;
                self.found[self.count] = .{ .dev = dev, .path = k.path, .label = k.label, .volume = volume, .configured = null };
                self.count += 1;
            }
        }
    }
    pub fn refresh(self: *List, home: U.Handle, paths: [2][:0]const u16) void {
        self.count = 0;
        self.signatures();
        const bs = U.system_table.boot_services.?;
        var len: usize = 0;
        var handles: [*]U.Handle = undefined;
        const ok = bs.locateHandleBuffer(.by_protocol, &P.SimpleFileSystem.guid, null, &len, &handles) == .success;
        defer if (ok) {
            _ = bs.freePool(@ptrCast(@alignCast(handles)));
        };
        for ([_]bool{ true, false }) |manual| {
            self.scan(home, 0, paths, manual);
            if (ok) for (handles[0..len], 1..) |dev, i| {
                if (dev != home) self.scan(dev, i, paths, manual);
            };
        }
    }
};
