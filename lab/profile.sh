theme(){
  case "$1" in
    lime) printf '\033[92;40m' ;;
    amber) printf '\033[93;40m' ;;
    ice) printf '\033[96;44m' ;;
    light) printf '\033[30;107m' ;;
    reset) printf '\033[0m' ;;
    *) echo 'theme lime | amber | ice | light | reset'; return ;;
  esac
  printf '\033[H\033[2J'
}
echo 'Use theme lime, amber, ice, light or reset.'
if [ "$VEYRA_START" = 1 ]; then
  unset VEYRA_START
  case " $(cat /proc/cmdline) " in
    *" veyra.mode=FILES "*) files ;;
    *" veyra.mode=EDITOR "*)
      echo 'vi: save with :w /mnt/disk1/notes.txt or another mounted destination. Exit with :q!'
      vi ;;
  esac
fi
