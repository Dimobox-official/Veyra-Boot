param(
    [string]$Adb='adb',
    [string]$Serial='',
    [ValidateSet('Menu','Status','Reboot','PowerOff','Recovery','Bootloader','Fastbootd','EDL','Download')]
    [string]$Mode='Menu',
    [switch]$Preview
)
$ErrorActionPreference='Stop'
$exe=(Get-Command $Adb -CommandType Application -ErrorAction Stop).Source
function Read-VeyraAdb([string[]]$Arguments){
    $result=& $exe @Arguments
    if($LASTEXITCODE){throw 'ADB failed. Check USB authorization and the selected device.'}
    return ($result -join " ").Trim()
}
if(!$Serial){$Serial=Read-VeyraAdb -Arguments @('get-serialno')}
if(!$Serial -or $Serial -eq 'unknown'){throw 'Select one authorized Android device.'}
function Read-VeyraProperty([string]$Property){
    return Read-VeyraAdb -Arguments @('-s',$Serial,'shell','getprop',$Property)
}
$maker=Read-VeyraProperty 'ro.product.manufacturer'
$device=Read-VeyraProperty 'ro.product.device'
$model=Read-VeyraProperty 'ro.product.model'
$soc=Read-VeyraProperty 'ro.soc.manufacturer'
$hardware=Read-VeyraProperty 'ro.boot.hardware'
$platform=Read-VeyraProperty 'ro.board.platform'
if(!$device){throw 'No Android device identity.'}
Write-Host "$maker $model ($device) / $soc $platform / $hardware"
$choices=[ordered]@{Recovery=@('reboot','recovery')}
if($maker -match '^samsung$'){
    $choices['Download']=@('reboot','download')
}else{
    $choices['Bootloader']=@('reboot','bootloader')
    if(($soc -match '^Qualcomm\b' -or $hardware -match '^qcom$') -and $platform -notmatch '^(mt\d|exynos|ums|kirin)'){
        $choices['EDL']=@('reboot','edl')
    }
    $choices['Fastbootd']=@('reboot','fastboot')
}
$choices['Reboot']=@('reboot')
$choices['PowerOff']=@('shell','reboot','-p')
Write-Host 'Candidate Android commands only. Firmware may reject or ignore a mode.'
if($Mode -eq 'Status'){return $choices.Keys}
if($Mode -eq 'Menu'){
    Write-Host ($choices.Keys -join ' | ')
    $Mode=Read-Host 'Enter mode name, or press Enter to cancel'
    if(!$Mode){return}
}
if(!$choices.Contains($Mode)){throw 'Unknown or unsupported mode for the detected platform.'}
$arguments=@('-s',$Serial)+$choices[$Mode]
Write-Host ('Request: adb '+($arguments -join ' '))
if($Preview){return}
if($Mode -in 'EDL','Download','Fastbootd','Bootloader','Recovery'){
    Write-Warning 'Service mode can leave the screen blank or the device waiting for a PC. Only continue if the vendor documents this mode and how to exit it for this exact device.'
}
if((Read-Host "Save your work. Type $device/$Mode to confirm") -cne "$device/$Mode"){Write-Host 'Cancelled';return}
if((Read-VeyraProperty 'ro.product.device') -cne $device){throw 'Device changed.'}
& $exe @arguments
if($LASTEXITCODE){throw 'Request failed. No alternative commands were sent.'}
Write-Host 'Request sent. Check the actual mode on the device.'
