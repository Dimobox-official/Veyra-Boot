const U = @import("std").os.uefi;
const G = U.protocol.GraphicsOutput;
pub fn main() U.Status {
    const bs = U.system_table.boot_services.?;
    var raw: ?*anyopaque = null;
    if (bs.locateProtocol(&G.guid, null, &raw) != .success) return .unsupported;
    const g: *G = @ptrCast(@alignCast(raw.?));
    var marker = [_]G.BltPixel{.{ .red = 250, .green = 20, .blue = 199, .reserved = 0 }};
    _ = g.blt(&marker, .blt_video_fill, 0, 0, 0, 0, g.mode.info.horizontal_resolution, g.mode.info.vertical_resolution, 0);
    _ = bs.stall(2500000);
    return .success;
}
