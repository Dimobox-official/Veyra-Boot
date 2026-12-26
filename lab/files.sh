#!/bin/sh
# Each panel keeps its own location. Only files within mounted working copies.
cd /mnt || exit 1
other=/mnt
clip=
action=
safe(){ printf '%s' "$1" | tr -d '\000-\037\177'; }
valid(){
  case "$1" in ''|.|..|*/*) return 1;; esac
  [ "$(safe "$1")" = "$1" ]
}
warn(){ printf '\033[33m%s\033[0m\n' "$1"; }
exists(){ [ -e "$1" ] || [ -L "$1" ]; }
while :; do
  printf '\n\033[1;32mV E Y R A   /   FILES\033[0m   %s   |   %s\n' "$(safe "$PWD")" "$(safe "$other")"
  n=0
  set --
  for entry in .[!.]* ..?* *; do
    exists "$entry" || continue
    [ -L "$entry" ] && continue
    [ -d "$entry" ] || [ -f "$entry" ] || continue
    valid "$entry" || continue
    set -- "$@" "$entry"
    n=$((n+1))
    kind='   '
    [ -d "$entry" ] && kind='DIR'
    if [ "$PWD" = /mnt ]; then
      os='Volume'
      if [ -e "$entry/Windows/System32" ] || [ -e "$entry/EFI/Microsoft/Boot" ]; then os=Windows; fi
      if [ -e "$entry/system/build.prop" ] || [ -e "$entry/build.prop" ] || [ -e "$entry/EFI/Android" ]; then os=Android; fi
      if [ -e "$entry/etc/recovery.fstab" ] || [ -e "$entry/sbin/recovery" ]; then os=Recovery; fi
      index=${entry#disk}
      printf '%4s  Firmware %s  [%-9s]  %s\n' "$n" "${index%%p*}" "$os" "$entry"
    elif [ -f "$entry" ]; then
      printf '%4s  %8s  %s\n' "$n" "$(stat -c %s "./$entry")" "$entry"
    else
      printf '%4s  %8s  %s\n' "$n" "$kind" "$entry"
    fi
  done
  if [ -n "$clip" ]; then printf 'Clipboard: %s %s\n' "$action" "$(safe "$clip")"; fi
  echo 'N open or edit   .. parent   t other panel   / volumes   q terminal'
  echo 'c N copy   x N cut file   v paste   f name new file   d name new folder'
  printf 'files> '
  IFS= read -r line || exit
  cmd=$(printf '%s' "$line" | cut -d' ' -f1)
  arg=$(printf '%s' "$line" | cut -s -d' ' -f2-)
  case "$cmd" in
    q) exit ;;
    /) cd /mnt; continue ;;
    t) old=$PWD; cd "$other" && other=$old; continue ;;
    ..) [ "$PWD" = /mnt ] || cd ..; continue ;;
    f|d)
      if [ "$PWD" = /mnt ] || ! valid "$arg" || exists "$arg"; then warn 'Choose a volume and an unused plain name.'; continue; fi
      if [ "$cmd" = d ]; then mkdir "./$arg"; else touch "./$arg" && vi "./$arg"; fi
      continue ;;
    v)
      if [ -z "$clip" ] || [ "$PWD" = /mnt ] || [ -L "$clip" ] || ! exists "$clip"; then warn 'Choose source and destination first.'; continue; fi
      dst="$PWD/$(basename "$clip")"
      if exists "$dst"; then warn 'Destination already exists. Nothing overwritten.'; continue; fi
      case "$dst/" in "$clip/"*) warn 'Cannot paste into source.'; continue;; esac
      if [ -d "$clip" ]; then
        cp -R -P "$clip" "$dst" && sync && echo 'Folder copied.' || warn 'Incomplete folder. Source unchanged.'
      elif cp "$clip" "$dst" && sync && cmp -s "$clip" "$dst"; then
        if [ "$action" = cut ]; then
          if rm "$clip"; then sync; clip=; echo 'File moved and verified.'; else warn 'Copy verified. Source retained.'; fi
        else echo 'File copied and verified.'; fi
      else warn 'Copy failed or incomplete. Source unchanged.'; fi
      continue ;;
    c|x) [ "$PWD" != /mnt ] || { warn 'Open a volume first.'; continue; } ;;
    *) arg=$cmd;cmd=open ;;
  esac
  case "$arg" in ''|*[!0-9]*) continue;; esac
  [ "$arg" -gt 0 ] && [ "$arg" -le "$n" ] || continue
  shift $((arg-1))
  if [ "$cmd" = open ]; then
    if [ -d "$1" ]; then cd "./$1"
    elif [ "$(stat -c %s "./$1")" -le 1048576 ]; then
      printf 'Open in vi? Text only. i = insert, Esc then :wq = save. [y/N] '
      read -r yes
      [ "$yes" = y ] && vi "./$1"
    else warn 'File larger than 1 MiB. Use the terminal.'; fi
  elif [ "$cmd" = x ] && [ -d "$1" ]; then warn 'Folders support copy only.'
  else
    clip="$PWD/$1"; action=copy
    [ "$cmd" = x ] && action=cut
  fi
done
