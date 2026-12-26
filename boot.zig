const std = @import("std");
const U = std.os.uefi;
const P = U.protocol;
const G = P.GraphicsOutput;
const Pixel = G.BltPixel;
const wide = std.unicode.utf8ToUtf16LeStringLiteral;
const pool = U.pool_allocator;
const List = @import("detect.zig").List;
const fallback = @embedFile("EFI/BOOT/MENU.BIN");
const letters = [_]u64{ 0x0e11131519110e, 0x040c040404040e, 0x0e11010204081f, 0x1e01010e01011e, 0x02060a121f0202, 0x1f10101e01011e, 0x0e10101e11110e, 0x1f010204080808, 0x0e11110e11110e, 0x0e11110f01010e, 0x0e11111f111111, 0x1e11111e11111e, 0x0f10101010100f, 0x1e11111111111e, 0x1f10101e10101f, 0x1f10101e101010, 0x0f10101711110f, 0x1111111f111111, 0x0e04040404040e, 0x0702020212120c, 0x11121418141211, 0x1010101010101f, 0x111b1515111111, 0x11191513111111, 0x0e11111111110e, 0x1e11111e101010, 0x0e11111115120d, 0x1e11111e141211, 0x0f10100e01011e, 0x1f040404040404, 0x1111111111110e, 0x11111111110a04, 0x1111111515150a, 0x11110a040a1111, 0x11110a04040404, 0x1f01020408101f };
fn printLabel(pixels: []Pixel, x: usize, y: usize, line: []const u8, color: Pixel, scale: usize) void {
    for (line, 0..) |c, i| {
        const idx: usize = switch (c) {
            '0'...'9' => c - '0',
            'A'...'Z' => c - 'A' + 10,
            else => continue,
        };
        for (0..7) |r| for (0..5) |k| {
            if ((letters[idx] >> @intCast((6 - r) * 8 + 4 - k)) & 1 == 0) continue;
            for (0..scale) |j| {
                const pos = (y + r * scale + j) * W + x + (6 * i + k) * scale;
                @memset(pixels[pos..][0..scale], color);
            }
        };
    }
}
fn systemIcon(pixels: []Pixel, top: usize, label: []const u8, ink: Pixel) bool {
    const mask: [12]u16 = if (std.mem.startsWith(u8, label, "ANDROID"))
        .{ 0, 0x204, 0x108, 0x1f8, 0x3fc, 0x7fe, 0xfff, 0xdef, 0xfff, 0xfff, 0, 0 }
    else if (std.mem.eql(u8, label, "WINDOWS"))
        .{ 0xf9f, 0xf9f, 0xf9f, 0xf9f, 0xf9f, 0, 0, 0xf9f, 0xf9f, 0xf9f, 0xf9f, 0xf9f }
    else if (std.mem.startsWith(u8, label, "RECOVERY"))
        .{ 0x0f0, 0x3fc, 0x606, 0x666, 0xc63, 0xdfb, 0xdfb, 0xc63, 0x666, 0x606, 0x3fc, 0x0f0 }
    else
        return false;
    for (mask, 0..) |bits, r| {
        for (0..12) |col| {
            if (bits & (@as(u16, 0x800) >> @intCast(col)) == 0) continue;
            for (0..3) |dy| {
                const start = (top + 22 + r * 3 + dy) * W + 47 + col * 3;
                @memset(pixels[start .. start + 3], ink);
            }
        }
    }
    return true;
}
fn cards(pixels: []Pixel, list: *const List, page: usize, focus: usize) void {
    for (0..2) |row| {
        const top = 300 + 92 * row;
        const index = page * 2 + row;
        const empty = index >= list.count;
        const fill = pixels[(top + 5) * W + 180];
        const ink = if (@as(usize, fill.red) * 3 + @as(usize, fill.green) * 6 + fill.blue > 1400) rgb(0x1082) else rgb(0xffff);
        const item = if (empty) null else list.found[index];
        const configured = if (item) |it| it.configured else null;
        const keep = configured != null and configured.? == row;
        for (top + 8..top + 72) |y| {
            if (!keep) @memset(pixels[y * W + 42 .. y * W + 290], fill);
            if (y >= top + 42 and y < top + 65) @memset(pixels[y * W + 90 .. y * W + 290], fill);
        }
        if (empty) {
            printLabel(pixels, 52, top + 30, if (list.count == 0 and row == 0) "RESCAN" else "NO EFI", ink, 3);
        } else {
            const it = item.?;
            const x: usize = if (keep or systemIcon(pixels, top, it.label, ink)) 96 else 52;
            if (!keep) printLabel(pixels, x, top + 16, it.label, ink, 3);
            var buf: [24]u8 = undefined;
            const msg = std.fmt.bufPrint(&buf, "VOL {d}  {d} OF {d}", .{ it.volume, index + 1, list.count }) catch "EFI";
            printLabel(pixels, x, top + 46, msg, ink, 2);
        }
    }
    _ = focus;
    if (list.android + list.vendor + list.ntfs != 0) {
        var buf: [36]u8 = undefined;
        const msg = std.fmt.bufPrint(&buf, "BOOT {d}  VND {d}  NTFS {d}", .{ list.android, list.vendor, list.ntfs }) catch return;
        if (msg.len <= 29) {
            const bg = pixels[0];
            const color = if (@as(usize, bg.red) + bg.green + bg.blue > 380) rgb(0x1082) else rgb(0xffff);
            printLabel(pixels, (W - msg.len * 12) / 2, 689, msg, color, 2);
        }
    }
}
const W = 360;
const H = 720;
var bs: *U.tables.BootServices = undefined;

fn locate(comptime T: type) ?*T {
    var p: ?*anyopaque = null;
    if (bs.locateProtocol(&T.guid, null, &p) != .success) return null;
    return @ptrCast(@alignCast(p));
}
fn say(comptime message: []const u8) void {
    if (U.system_table.con_out) |out| {
        _ = out.clearScreen();
        _ = out.outputString(wide(message));
    }
}
fn readTheme(dev: U.Handle, buf: []u8) ![]u8 {
    const fs = try bs.openProtocolSt(P.SimpleFileSystem, dev);
    var root: *const P.File = undefined;
    try fs.openVolume(&root).err();
    defer _ = root.close();
    var file: *const P.File = undefined;
    try root.open(&file, wide("\\EFI\\BOOT\\MENU.BIN"), 1, 0).err();
    defer _ = file.close();
    var n = buf.len;
    try file.read(&n, buf.ptr).err();
    if (n >= buf.len) return error.TooLarge;
    return buf[0..n];
}
fn word(b: []const u8) usize {
    return std.mem.readInt(u16, b[0..2], .little);
}
const Theme = struct {
    frames: [3][]const u8 = undefined,
    paths: [2][101:0]u16 = undefined,
    selected: usize = 0,
    seconds: usize = 0,
    more: bool = false,
    fn parse(t: *Theme, b: []const u8) !void {
        if (b.len < 256 or !std.mem.eql(u8, b[0..4], "VYR1") or b[4] > 1 or b[5] > 60) return error.Header;
        t.selected = b[4];
        t.seconds = b[5];
        t.more = b[6] == 1;
        for (0..2) |i| {
            const start = 16 + 104 * i;
            const path = std.mem.sliceTo(b[start..][0..101], 0);
            if (path.len > 100 or !std.mem.startsWith(u8, path, "\\EFI\\") or !std.ascii.endsWithIgnoreCase(path, ".efi") or std.mem.indexOf(u8, path, "..") != null or std.ascii.eqlIgnoreCase(path, "\\EFI\\BOOT\\BOOTAA64.EFI") or std.ascii.eqlIgnoreCase(path, "\\EFI\\BOOT\\BOOTARM.EFI") or std.ascii.eqlIgnoreCase(path, "\\EFI\\BOOT\\BOOTX64.EFI")) return error.Path;
            for (path, 0..) |c, j| {
                if (!std.ascii.isAlphanumeric(c) and std.mem.indexOfScalar(u8, "\\_.-", c) == null) return error.Path;
                t.paths[i][j] = c;
            }
            t.paths[i][path.len] = 0;
        }
        var pos: usize = 256;
        for (&t.frames) |*frame| {
            const start = pos;
            var count: usize = 0;
            while (count < W * H) {
                if (pos + 4 > b.len or word(b[pos..]) == 0) return error.Short;
                count += word(b[pos..]);
                pos += 4;
            }
            if (count != W * H) return error.Long;
            frame.* = b[start..pos];
        }
        if (pos != b.len) return error.Trailing;
    }
};
fn rgb(v: usize) Pixel {
    return .{ .red = @intCast((v >> 11) * 255 / 31), .green = @intCast((v >> 5 & 63) * 255 / 63), .blue = @intCast((v & 31) * 255 / 31), .reserved = 0 };
}
fn decode(frame: []const u8, dest: []Pixel) void {
    var i: usize = 0;
    var n: usize = 0;
    while (i < frame.len) : (i += 4) {
        const length = word(frame[i..]);
        @memset(dest[n..][0..length], rgb(word(frame[i + 2 ..])));
        n += length;
    }
}
const Point = struct { x: i32, y: i32, wide_screen: bool = false };
const Action = union(enum) { tap: usize, prev, next, cancel };
const Finger = struct {
    down: bool = false,
    start: ?Point = null,
    last: ?Point = null,
    moved: bool = false,
    fn update(f: *Finger, down: bool, pt: ?Point) ?Action {
        if (down) {
            if (!f.down) {
                f.start = pt;
                f.moved = false;
            }
            f.down = true;
            f.last = pt;
            if (f.start) |start| {
                if (pt) |p| {
                    if (@abs(start.x - p.x) > 14 or @abs(start.y - p.y) > 14) f.moved = true;
                } else f.moved = true;
            }
            return null;
        }
        if (!f.down) return null;
        f.down = false;
        const start = f.start orelse return .cancel;
        const end = f.last orelse return .cancel;
        const dx = start.x - end.x;
        const dy = start.y - end.y;
        const travel = if (@abs(dx) > @abs(dy)) dx else dy;
        if (@abs(travel) >= 45) return if (travel > 0) .next else .prev;
        if (f.moved) return .cancel;
        const hit = card(start) orelse return .cancel;
        if (card(end) != hit) return .cancel;
        return .{ .tap = hit };
    }
    fn card(raw: Point) ?usize {
        const pt = if (raw.wide_screen) landscape(@intCast(raw.x), @intCast(raw.y)) orelse return null else raw;
        if (pt.x < 24 or pt.x >= 336 or pt.y < 0) return null;
        if (pt.y < 64) return 4;
        const y: usize = @intCast(pt.y);
        for (0..4) |i| if (y >= 300 + 92 * i and y < 380 + 92 * i) return i;
        return null;
    }
};
// Keep the theme binary unchanged. Render two columns from the portrait frame.
fn landscape(x: usize, y: usize) ?Point {
    if (x < W) {
        if (y >= 288 and y < 320) return null;
        return .{ .x = @intCast(x), .y = @intCast(if (y < 288) y else y + 336) };
    }
    if (y < 8 or y >= 376) return null;
    return .{ .x = @intCast(x - W), .y = @intCast(y + 280) };
}
fn fitted(sw: usize, sh: usize) !struct { w: usize, h: usize, x: usize, y: usize } {
    if (sw > sh) {
        const units: usize = @min(sw / 15, sh / 8, 288);
        if (units < 16) return error.Small;
        const w = units * 15;
        const h = units * 8;
        return .{ .w = w, .h = h, .x = (sw - w) / 2, .y = (sh - h) / 2 };
    }
    const w: usize = @min(sw, sh / 2, 2160);
    if (w < 120) return error.Small;
    return .{ .w = w, .h = w * 2, .x = (sw - w) / 2, .y = (sh - 2 * w) / 2 };
}
const Screen = struct {
    g: *G,
    sw: usize,
    sh: usize,
    x: usize,
    y: usize,
    w: usize,
    h: usize,
    fn init(g: *G) !Screen {
        const sw: usize = g.mode.info.horizontal_resolution;
        const sh: usize = g.mode.info.vertical_resolution;
        const box = try fitted(sw, sh);
        return .{ .g = g, .sw = sw, .sh = sh, .x = box.x, .y = box.y, .w = box.w, .h = box.h };
    }
    fn resized(s: Screen) bool {
        return s.sw != s.g.mode.info.horizontal_resolution or s.sh != s.g.mode.info.vertical_resolution;
    }
    fn draw(s: Screen, frame: []const u8, list: *const List, page: usize, focus: usize, idle: ?usize, seconds: usize, more: bool) !void {
        const src = try pool.alloc(Pixel, W * H);
        defer pool.free(src);
        decode(frame, src);
        cards(src, list, page, focus);
        if (!more) {
            for (576..645) |r| @memset(src[r * W + 24 .. r * W + 336], rgb(0x2105));
            printLabel(src, 108, 599, "T  TOOLS", rgb(0xffff), 3);
        }
        for (650..687) |y| @memset(src[y * W ..][0..W], src[0]);
        const bg = src[0];
        const ink = if (@as(usize, bg.red) + bg.green + bg.blue > 380) rgb(0x1082) else rgb(0xffff);
        var buffer: [32]u8 = undefined;
        const msg = if (idle) |i| try std.fmt.bufPrint(&buffer, "IDLE {d} S   BOOT {d}", .{ seconds, i + 1 }) else "AUTO OFF";
        printLabel(src, (W - msg.len * 12) / 2, 658, msg, ink, 2);
        printLabel(src, 138, 26, "T TOOLS", ink, 2);
        if (@sizeOf(usize) == 4) {
            for (16..50) |row| @memset(src[row * W + 280 .. row * W + 350], bg);
            printLabel(src, 282, 26, "ARM32", ink, 2);
        }
        try s.present(src);
    }
    fn present(s: Screen, src: []Pixel) !void {
        try s.g.blt(src.ptr, .blt_video_fill, 0, 0, 0, 0, s.g.mode.info.horizontal_resolution, s.g.mode.info.vertical_resolution, 0).err();
        const strip = try pool.alloc(Pixel, s.w * 32);
        defer pool.free(strip);
        var y: usize = 0;
        while (y < s.h) : (y += 32) {
            const rows = @min(32, s.h - y);
            for (0..rows) |j| {
                if (s.w > s.h) {
                    const sy = (y + j) * 384 / s.h;
                    for (0..s.w) |x| {
                        const pt = landscape(x * 720 / s.w, sy);
                        strip[j * s.w + x] = if (pt) |q| src[@intCast(q.y * 360 + q.x)] else src[0];
                    }
                } else {
                    const base = ((y + j) * H / s.h) * W;
                    for (0..s.w) |x| strip[j * s.w + x] = src[base + x * W / s.w];
                }
            }
            try s.g.blt(strip.ptr, .blt_buffer_to_video, 0, 0, s.x, s.y + y, s.w, rows, 0).err();
        }
    }
    fn bar(s: Screen, n: usize, total: usize) void {
        var c = [_]Pixel{rgb(0xffff)};
        _ = s.g.blt(&c, .blt_video_fill, 0, 0, s.x, s.y + s.h - 4, @max(1, s.w * n / total), 4, 0);
    }
    fn point(s: Screen, p: *P.AbsolutePointer, st: P.AbsolutePointer.State) ?Point {
        const m = p.mode;
        const max: u64 = 0xffffffff;
        if (m.absolute_max_x <= m.absolute_min_x or m.absolute_max_y <= m.absolute_min_y or m.absolute_max_x > max or m.absolute_max_y > max or st.current_x > m.absolute_max_x or st.current_y > m.absolute_max_y or st.current_x < m.absolute_min_x or st.current_y < m.absolute_min_y) return null;
        const x = (st.current_x - m.absolute_min_x) * (s.g.mode.info.horizontal_resolution - 1) / (m.absolute_max_x - m.absolute_min_x);
        const y = (st.current_y - m.absolute_min_y) * (s.g.mode.info.vertical_resolution - 1) / (m.absolute_max_y - m.absolute_min_y);
        if (x < s.x or y < s.y or x >= s.x + s.w or y >= s.y + s.h) return null;
        if (s.w > s.h) return .{ .x = @intCast((x - s.x) * 720 / s.w), .y = @intCast((y - s.y) * 384 / s.h), .wide_screen = true };
        return .{ .x = @intCast((x - s.x) * W / s.w), .y = @intCast((y - s.y) * H / s.h) };
    }
};

fn toolsMenu(initial: Screen, frame: []const u8, input: ?*P.SimpleTextInput, touch: ?*P.AbsolutePointer, finger: *Finger, list: *const List) !void {
    var s = initial;
    const lab = std.mem.eql(u16, std.mem.span(U.system_table.firmware_vendor), wide("Veyra Lab"));
    const labels = [_][]const u8{ "RECOVERY", "FASTBOOT  PC", "EDL  PC", "FILES", "LINUX TERMINAL", "TEXT EDITOR", "RESTART", "POWER OFF", "BACK" };
    const recovery = [_][]const u8{ "RECOVERY 1", "RECOVERY 2", "STOCK  PC" };
    const src = try pool.alloc(Pixel, W * H);
    defer pool.free(src);
    var selected: usize = 0;
    var confirm = false;
    var sub = false;
    var notice: ?[]const u8 = null;
    while (true) {
        const count: usize = if (sub) 3 else labels.len;
        const page = selected / 3;
        decode(frame, src);
        @memset(src[270 * W ..], src[0]);
        for (0..4) |i| {
            const on = selected % 3 == i;
            const y = 300 + i * 92;
            const action = page * 3 + i;
            const label = if (i == 3) (if (sub) "BACK" else switch (page) {
                0 => "NEXT  1 OF 3",
                1 => "NEXT  2 OF 3",
                else => "TOP   3 OF 3",
            }) else if (sub) recovery[i] else if (!lab and action >= 3 and action <= 5) switch (action) {
                3 => "FILES  PC",
                4 => "TERMINAL  PC",
                else => "EDITOR  PC",
            } else labels[action];
            for (y..y + (if (i == 3) @as(usize, 68) else 80)) |row| @memset(src[row * W + 24 .. row * W + 336], if (on) rgb(0xb7ef) else rgb(0x2105));
            const line = if (on and notice != null) notice.? else if (confirm and on) "CONFIRM" else label;
            const scale: usize = if (line.len > 16) 2 else 3;
            printLabel(src, (W - line.len * 6 * scale) / 2, y + 28, line, if (on) rgb(0x0841) else rgb(0xffff), scale);
        }
        for (14..54) |y| @memset(src[y * W + 68 .. y * W + 262], rgb(0x2105));
        printLabel(src, 132, 26, "T  BACK", rgb(0xffff), 2);
        try s.present(src);
        while (true) {
            _ = bs.stall(20000);
            if (s.resized()) {
                s = try Screen.init(s.g);
                finger.* = .{};
                confirm = false;
                break;
            }
            var enter = false;
            var back = false;
            var step: usize = 0;
            if (input) |in| {
                var k: P.SimpleTextInput.Key.Input = undefined;
                if (in.readKeyStroke(&k) == .success) {
                    back = k.scan_code == 23 or k.unicode_char == 27 or k.unicode_char == 't' or k.unicode_char == 'T';
                    step = switch (k.scan_code) {
                        1 => count - 1,
                        2 => 1,
                        3 => 3,
                        4 => count - 3,
                        else => 0,
                    };
                    enter = k.unicode_char == 13 or k.unicode_char == 32;
                }
            }
            if (touch) |p| {
                var st: P.AbsolutePointer.State = undefined;
                if (p.getState(&st) == .success) {
                    if (finger.update(st.active_buttons.touch_active, s.point(p, st))) |action| {
                        switch (action) {
                            .tap => |idx| {
                                if (idx == 4 or (idx == 3 and sub)) back = true else if (idx == 3) step = 3 - selected % 3 else if (idx != selected % 3) {
                                    selected = page * 3 + idx;
                                    notice = null;
                                    confirm = false;
                                    break;
                                } else enter = true;
                            },
                            .next => step = if (sub) 1 else 3,
                            .prev => step = if (sub) count - 1 else count - 3,
                            .cancel => {
                                confirm = false;
                                break;
                            },
                        }
                    }
                }
            }
            if (back) {
                if (!sub) return;
                sub = false;
                selected = 0;
                confirm = false;
                notice = null;
                break;
            }
            if (step != 0) {
                selected = (selected + step) % count;
                confirm = false;
                notice = null;
                break;
            }
            if (!enter) continue;
            if (notice != null) {
                notice = null;
                break;
            }
            if (sub) {
                if (selected == 2) {
                    notice = "PC  NODE RECOVERY JS  0";
                    break;
                }
                var candidate: ?usize = null;
                for (list.found[0..list.count], 0..) |it, i| {
                    if (!std.mem.eql(u8, it.label, recovery[selected])) continue;
                    if (candidate != null) {
                        notice = "USE BOOT LIST";
                        break;
                    }
                    candidate = i;
                }
                if (notice != null) break;
                const idx = candidate orelse {
                    notice = "NO EFI  SEE PC";
                    break;
                };
                if (!confirm) {
                    confirm = true;
                    break;
                }
                confirm = false;
                const it = list.found[idx];
                launch(it.dev, it.path) catch {
                    notice = "EFI FAILED";
                    break;
                };
                return;
            }
            switch (selected) {
                0 => {
                    sub = true;
                    break;
                },
                1 => {
                    notice = "PC  PHONE PS1  BOOTLOADER";
                    break;
                },
                2 => {
                    notice = "PC  PHONE PS1  EDL";
                    break;
                },
                3, 4, 5 => if (!lab) {
                    notice = "USE VEYRA PS1 ON PC";
                    break;
                },
                8 => return,
                else => {},
            }
            if (!confirm) {
                confirm = true;
                break;
            }
            switch (selected) {
                3 => say("VEYRA_OPEN_FILES\r\n"),
                4 => say("VEYRA_OPEN_LINUX\r\n"),
                5 => say("VEYRA_OPEN_EDITOR\r\n"),
                else => {},
            }
            U.system_table.runtime_services.resetSystem(if (selected == 6) .reset_cold else .reset_shutdown, .success, 0, null);
        }
    }
}
fn launch(dev: U.Handle, path: [:0]const u16) !void {
    const dp = try bs.openProtocolSt(P.DevicePath, dev);
    const full = try dp.create_file_device_path(pool, path);
    defer pool.free(@as([*]u8, @ptrCast(full))[0..full.size()]);
    var child: ?U.Handle = null;
    const status = bs.loadImage(false, U.handle, full, null, 0, &child);
    if (status != .success) {
        if (child) |h| _ = bs.unloadImage(h);
        try status.err();
        return error.Load;
    }
    try bs.startImage(child.?, null, null).err();
}
fn defaultItem(list: *const List, dev: U.Handle, index: usize) ?usize {
    for (list.found[0..list.count], 0..) |it, i| {
        if (it.configured == index and it.dev == dev) return i;
    }
    return null;
}
fn run() !void {
    const image = try bs.openProtocolSt(P.LoadedImage, U.handle);
    const dev = image.device_handle orelse return error.Device;
    const buf = try pool.alloc(u8, 256 + W * H * 12 + 1);
    defer pool.free(buf);
    var t = Theme{};
    const data: []const u8 = readTheme(dev, buf) catch fallback;
    t.parse(data) catch try t.parse(fallback);
    const paths = [2][:0]const u16{ std.mem.sliceTo(&t.paths[0], 0), std.mem.sliceTo(&t.paths[1], 0) };
    var list = List{};
    list.refresh(dev, paths);
    var page: usize = 0;
    const input = U.system_table.con_in;
    const touch = locate(P.AbsolutePointer);
    var idle = defaultItem(&list, dev, t.selected);
    var selected: usize = idle orelse 0;
    if (t.seconds == 0) idle = null;
    if (input == null and touch == null and idle == null) return error.Input;
    var event: U.Event = undefined;
    const timer = bs.createEvent(0x80000000, 0, null, null, &event) == .success;
    defer if (timer) {
        _ = bs.closeEvent(event);
    };
    _ = bs.setWatchdogTimer(0, 0, 0, null);
    var finger = Finger{};
    while (true) {
        const screen = try Screen.init(locate(G) orelse return error.Display);
        const pages = @max(1, (list.count + 1) / 2);
        const single = page * 2 + 1 >= list.count;
        try screen.draw(t.frames[selected], &list, page, selected, idle, t.seconds, t.more);
        var ticks: usize = 0;
        const timed = idle != null and timer and bs.setTimer(event, .timer_relative, 10000000 * t.seconds) == .success;
        var boot = false;
        while (!boot) {
            _ = bs.stall(20000);
            if (screen.resized()) {
                finger = .{};
                break;
            }
            if (input) |in| {
                var key: P.SimpleTextInput.Key.Input = undefined;
                if (in.readKeyStroke(&key) == .success) {
                    if (key.unicode_char == 't' or key.unicode_char == 'T') {
                        idle = null;
                        try toolsMenu(screen, t.frames[0], input, touch, &finger, &list);
                        break;
                    }
                    if (key.scan_code == 23 or key.unicode_char == 27) return;
                    if (key.unicode_char == 'p' or key.unicode_char == 'P') {
                        idle = null;
                        break;
                    }
                    if (key.unicode_char == 'r' or key.unicode_char == 'R') {
                        list.refresh(dev, paths);
                        idle = if (t.seconds > 0) defaultItem(&list, dev, t.selected) else null;
                        page = 0;
                        selected = 0;
                        break;
                    }
                    if (key.scan_code == 3 or key.scan_code == 4) {
                        page = (page + if (key.scan_code == 3) @as(usize, 1) else pages - 1) % pages;
                        selected = 0;
                        break;
                    }
                    if (key.scan_code == 1) {
                        selected = if (single) 2 - selected else (selected + 2) % 3;
                        break;
                    }
                    if (key.scan_code == 2) {
                        selected = if (single) 2 - selected else (selected + 1) % 3;
                        break;
                    }
                    if (key.unicode_char == 13 or key.unicode_char == 32) boot = true else break;
                }
            }
            if (touch) |p| {
                var state: P.AbsolutePointer.State = undefined;
                if (p.getState(&state) == .success) {
                    if (finger.update(state.active_buttons.touch_active, screen.point(p, state))) |action| {
                        switch (action) {
                            .tap => |index| {
                                if (index == 3 or index == 4) {
                                    idle = null;
                                    try toolsMenu(screen, t.frames[0], input, touch, &finger, &list);
                                    break;
                                }
                                if (index >= 3) break;
                                if (index == 1 and single) break;
                                if (index != selected) {
                                    selected = index;
                                    break;
                                }
                                boot = true;
                            },
                            .next, .prev => {
                                if (pages > 1) {
                                    page = (page + if (action == .next) @as(usize, 1) else pages - 1) % pages;
                                    selected = 0;
                                } else selected = if (single) 2 - selected else (selected + if (action == .next) @as(usize, 1) else @as(usize, 2)) % 3;
                                break;
                            },
                            .cancel => break,
                        }
                    }
                }
            }
            if (idle) |index| {
                if (finger.down) continue;
                ticks += 1;
                if (ticks % 5 == 0) screen.bar(@min(ticks, 50 * t.seconds), 50 * t.seconds);
                if (if (timed) bs.checkEvent(event) == .success else ticks >= 50 * t.seconds) {
                    page = index / 2;
                    selected = index % 2;
                    boot = true;
                }
            }
        }
        if (!boot) continue;
        if (selected == 2) return;
        idle = null;
        if (list.count == 0) {
            list.refresh(dev, paths);
            if (t.seconds > 0) idle = defaultItem(&list, dev, t.selected);
            continue;
        }
        const target = list.found[page * 2 + selected];
        launch(target.dev, target.path) catch {
            say("VEYRA  /  Cannot start EFI target. Check path, architecture and firmware policy.\r\n");
            _ = bs.stall(2500000);
            if (input == null and touch == null) return;
        };
        if (input == null and touch == null) return;
    }
}
pub fn main() U.Status {
    bs = U.system_table.boot_services orelse return .unsupported;
    run() catch {
        say("VEYRA  /  Check EFI\\BOOT\\MENU.BIN, GOP, input and filesystem.\r\n");
        _ = bs.stall(2500000);
        return .load_error;
    };
    if (U.system_table.con_out) |out| _ = out.clearScreen();
    return .success;
}

test "phone sizes and gestures do not launch during a drag" {
    for ([_][2]usize{ .{ 480, 854 }, .{ 854, 480 }, .{ 720, 1280 }, .{ 1080, 2400 }, .{ 1440, 3200 }, .{ 2400, 1080 }, .{ 360, 720 } }) |size| {
        const b = try fitted(size[0], size[1]);
        try std.testing.expect(b.x + b.w <= size[0] and b.y + b.h <= size[1]);
        if (size[0] > size[1]) {
            try std.testing.expect(b.w * 8 == b.h * 15);
            for (0..4) |i| {
                const y: i32 = @intCast(60 + i * 92);
                try std.testing.expectEqual(@as(?usize, i), Finger.card(.{ .x = 540, .y = y, .wide_screen = true }));
                try std.testing.expect(Finger.card(.{ .x = 180, .y = y + 20, .wide_screen = true }) == null);
            }
            try std.testing.expect(Finger.card(.{ .x = 180, .y = 30, .wide_screen = true }).? == 4);
        } else try std.testing.expect(b.h == 2 * b.w);
    }
    var finger = Finger{};
    const center = Point{ .x = 160, .y = 340 };
    try std.testing.expect(finger.update(true, center) == null);
    try std.testing.expect(finger.update(false, null).?.tap == 0);
    for ([_]Point{ .{ .x = 160, .y = 180 }, .{ .x = 20, .y = 340 }, .{ .x = 240, .y = 340 }, .{ .x = 160, .y = 460 } }, 0..) |end, i| {
        _ = finger.update(true, center);
        try std.testing.expect(finger.update(true, end) == null);
        const action = finger.update(false, null).?;
        try std.testing.expect(if (i < 2) action == .next else action == .prev);
    }
    _ = finger.update(true, center);
    _ = finger.update(true, .{ .x = 160, .y = 365 });
    try std.testing.expect(finger.update(false, null).? == .cancel);
}
test "read bundled menu and expand each frame" {
    const data = @embedFile("EFI/BOOT/MENU.BIN");
    var t = Theme{};
    try t.parse(data);
    const dest = try std.testing.allocator.alloc(Pixel, W * H);
    defer std.testing.allocator.free(dest);
    for (t.frames) |f| decode(f, dest);
    try std.testing.expectError(error.Short, t.parse(data[0 .. data.len - 1]));
    const bad = try std.testing.allocator.dupe(u8, data);
    defer std.testing.allocator.free(bad);
    bad[4] = 3;
    try std.testing.expectError(error.Header, t.parse(bad));
    bad[4] = 0;
    bad[256] = 0;
    bad[257] = 0;
    try std.testing.expectError(error.Short, t.parse(bad));
    @memcpy(bad[16..][0..23], "\\EFI\\BOOT\\BOOTAA64.EFI\x00");
    try std.testing.expectError(error.Path, t.parse(bad));
}
