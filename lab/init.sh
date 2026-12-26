#!/bin/sh
export PATH=/bin TERM=vt100 HOME=/root
/bin/busybox --install -s /bin
mount -t devtmpfs devtmpfs /dev
exec </dev/ttyAMA0 >/dev/ttyAMA0 2>&1
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t tmpfs -o mode=1777 tmpfs /tmp
for m in virtio_mmio virtio_blk nls_cp437 nls_iso8859-1 nls_utf8 fat vfat crc16 mbcache jbd2 ext4 ntfs3 exfat lz4hc_compress lz4_compress f2fs; do
  insmod "/lib/$m.ko" || echo "Module unavailable: $m"
done
sleep 1
export PS1='veyra:\w # '
echo 'Veyra Linux | ARM64 | local image copies only'
for dev in /dev/vd?; do
  [ -b "$dev" ] || continue
  serial=$(cat "/sys/block/$(basename "$dev")/serial" 2>/dev/null)
  case "$serial" in
    Veyra[1-8]) disk="disk${serial#Veyra}" ;;
    *) disk=$(basename "$dev") ;;
  esac
  for part in "$dev"[0-9]* "$dev"; do
    [ -b "$part" ] || continue
    [ "$dev" = "$part" ] && ls "$dev"[0-9]* >/dev/null 2>&1 && continue
    suffix=${part#"$dev"}
    dest=/mnt/$disk${suffix:+p$suffix}
    type=$(blkid "$part" 2>/dev/null | sed -n 's/.* TYPE="\([a-z0-9]*\)".*/\1/p')
    case "$type" in
      ntfs) type=ntfs3 ;;
      ext2|ext3) type=ext4 ;;
      vfat|ext4|exfat|f2fs) ;;
      *) echo "Skip $part (unknown, encrypted or unsupported)"; continue ;;
    esac
    mkdir -p "$dest"
    mount -t "$type" -o rw,nosuid,nodev,noexec "$part" "$dest" || {
      echo "Mount failed: $part"; rmdir "$dest"; continue
    }
    echo "Mounted $part as $type at $dest"
  done
done
cd /mnt
echo 'Type files for explorer, vi for editor, exit to save and shut down.'
stty rows 32 cols 100
export ENV=/etc/profile
export VEYRA_START=1
setsid -c /bin/sh -i
cd /
sync
for m in /mnt/*; do [ -d "$m" ] && umount "$m"; done
sync
echo 'Veyra session closed'
poweroff -f
