param([string]$Adb="adb",[string]$Serial="")
$ErrorActionPreference="Stop"
$profiles=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'profiles.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not (Get-Command $Adb -CommandType Application -ErrorAction SilentlyContinue)) {
    throw 'ADB missing. Supply -Adb C:\platform-tools\adb.exe'
}
function Read-AndroidShell([string[]]$Arguments) {
    $target=@()
    if ($Serial) { $target=@('-s',$Serial) }
    $lines=& $Adb @target shell @Arguments
    if ($LASTEXITCODE -ne 0) {throw 'ADB failed. Check USB authorization and device selection.'}
    return ($lines -join [Environment]::NewLine).Trim()
}
$fields=[ordered]@{}
foreach($key in @('ro.product.device','ro.product.model','ro.product.cpu.abilist','ro.board.platform','ro.soc.manufacturer','ro.soc.model','ro.boot.hardware','ro.boot.flash.locked','ro.boot.verifiedbootstate','ro.boot.slot_suffix','ro.build.ab_update','ro.boot.dynamic_partitions','ro.boot.boot_devices','ro.lineage.version','ro.lineage.build.version','ro.build.version.release','ro.build.version.security_patch','ro.build.display.id','ro.build.version.incremental')){
    $fields[$key]=Read-AndroidShell -Arguments @('getprop',$key)
}
$matched=$profiles | Where-Object { ($_.device -eq $fields['ro.product.device'] -or ($_.device -eq 'CRO-U00' -and $fields['ro.product.model'] -match '(^| )CRO-U00$')) -and $_.arch -in ($fields['ro.product.cpu.abilist'] -split ',') } | Select-Object -First 1
$partitions=try { Read-AndroidShell -Arguments @('cat','/proc/partitions') } catch { 'unavailable' }
[ordered]@{
    properties=$fields
    matchedProfile=$matched
    arm64Reported=('arm64-v8a' -in ($fields['ro.product.cpu.abilist'] -split ','))
    uefi='Unknown. Android properties cannot verify UEFI application support.'
    partitions=$partitions
} | ConvertTo-Json -Depth 4
