param([string]$Case)
$ErrorActionPreference = 'Stop'
$d = Join-Path $env:RUNNER_TEMP 'pk'; New-Item -ItemType Directory $d | Out-Null
gh release download v0.1.398 -R $env:GITHUB_REPOSITORY -p '*_x64.msi' -D $d
gh release download v0.1.402 -R $env:GITHUB_REPOSITORY -p '*_x64.msi' -p '*-setup.exe' -D $d
$msi1 = (Get-Item "$d/*0.1.398*.msi").FullName; $msi2 = (Get-Item "$d/*0.1.402*.msi").FullName; $exe2 = (Get-Item "$d/*-setup.exe").FullName

function Show($title) {
  Write-Host "`n===== $title"
  Write-Host '-- Installed apps'
  foreach ($r in 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall') {
    Get-ChildItem $r -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object DisplayName -like '*Chemweave*' | ForEach-Object { Write-Host "  $($r.Substring(0,4)) | $($_.DisplayName) $($_.DisplayVersion) | $($_.UninstallString)" }
  }
  Write-Host '-- Programs on disk'
  Get-ChildItem "$env:ProgramFiles\Chemweave", "$env:LOCALAPPDATA\Chemweave" -Filter *.exe -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $($_.FullName) | $($_.VersionInfo.ProductVersion)" }
  Write-Host '-- Shortcuts'
  $sh = New-Object -ComObject WScript.Shell
  Get-ChildItem "$env:ProgramData\Microsoft\Windows\Start Menu", "$env:APPDATA\Microsoft\Windows\Start Menu", "$env:PUBLIC\Desktop", "$env:USERPROFILE\Desktop" -Recurse -Filter *hemweave*.lnk -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $($_.FullName) -> $($sh.CreateShortcut($_.FullName).TargetPath)" }
  Write-Host '-- Running'
  Get-Process | Where-Object { $_.Path -like '*hemweave*' } | ForEach-Object { Write-Host "  $($_.Path) | $($_.FileVersion)" }
}
function Settle($sec) { Start-Sleep 5; $t = (Get-Date).AddSeconds($sec)
  while ((Get-Date) -lt $t -and (Get-CimInstance Win32_Process | Where-Object { $_.Name -like '*setup*.exe' -or $_.Name -like '*installer*.exe' -or ($_.Name -eq 'msiexec.exe' -and $_.CommandLine -match '/i') })) { Start-Sleep 2 }
  Start-Sleep 12 }
function Stop-App { Get-Process | Where-Object { $_.Path -like '*hemweave*' } | Stop-Process -Force; Start-Sleep 2 }
# (WebView2 passes over the variable in a program run as administrator, which everything here is; the policy counts)
$pol = 'HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
function Port-On { New-Item $pol -Force | Out-Null; New-ItemProperty $pol -Name '*' -Value '--remote-debugging-port=9333 --remote-allow-origins=*' -Force | Out-Null }
function Shot($n) { Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $b.Size); New-Item -ItemType Directory shots -Force | Out-Null; $i.Save("$PWD/shots/$n.png") }
function Procs { Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'setup|msiexec|uninst|chem' } | ForEach-Object { Write-Host "  [$($_.ProcessId)] $($_.Name) | $($_.CommandLine)" } }
function Open-App($exe) { Port-On; $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333 --remote-allow-origins=*'; $p = Start-Process $exe -PassThru; Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS; $p }
# what tauri-plugin-updater 2.14.1 runs (src/updater.rs, updater_parameters), installMode passive
function Update-Msi { Start-Process "$env:SystemRoot\System32\msiexec.exe" -ArgumentList "/i `"$msi2`" /passive /promptrestart AUTOLAUNCHAPP=True LAUNCHAPPARGS=`"`""; Settle 180 }
function Update-Exe { Start-Process $exe2 -ArgumentList '/P /UPDATE /R /ARGS'; Settle 180 }

# waits for a question on the screen, says what it asks, and presses a button
function Answer($button) {
  Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
  $any = [System.Windows.Automation.Condition]::TrueCondition
  for ($n = 0; $n -lt 40; $n++) {
    Start-Sleep 1
    foreach ($w in $A::RootElement.FindAll($T::Children, $any)) {
      if ($w.Current.ClassName -ne '#32770') { continue }
      $all = @($w.FindAll($T::Descendants, $any)); $b = $all | Where-Object { $_.Current.Name -replace '&' -eq $button } | Select-Object -First 1
      if ($b) {
        Shot 'question'; Write-Host "  QUESTION after $n s: [$($w.Current.Name)] $(($all | ForEach-Object { $_.Current.Name }) -join ' | ')"; Procs
        [W.U]::PostMessage([IntPtr]$b.Current.NativeWindowHandle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; Write-Host "  pressed $button"; Start-Sleep 25; return
      }
    }
  }
  Write-Host '  no question found'; Procs; Shot 'question'
}
$p = Start-Process msiexec.exe -ArgumentList "/i `"$msi1`" /qn" -Wait -PassThru; Write-Host "msi 0.1.398 install exit $($p.ExitCode)"
Show 'After installing the 0.1.398 .msi'
$pf = (Get-ChildItem "$env:ProgramFiles\Chemweave" -Filter *.exe | Select-Object -First 1).FullName

switch ($Case) {
  'in-app' {
    Open-App $pf | Out-Null
    node .github/msi-check/update.mjs
    Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '9333' } | Select-Object -First 1 | ForEach-Object { Write-Host "  port: $($_.Name)" }
    for ($n = 1; $n -le 4; $n++) { Start-Sleep 12; Shot "after-$n"; Procs }
    Show 'After updating from inside the app'
  }
  'msi-line' {
    Open-App $pf | Out-Null; Start-Sleep 15; Stop-App
    Update-Msi; Show 'After the 0.1.402 .msi, run the way the updater runs it'
  }
  default {
    Open-App $pf | Out-Null; Start-Sleep 12; Stop-App
    Start-Process $exe2 -ArgumentList '/P /UPDATE /R /ARGS'
    Answer $(if ($Case -eq 'yes') { 'Yes' } else { 'No' })
    Show "The setup .exe run the way the updater runs it, its question answered: $Case"; Procs; Shot 'after'; Stop-App
    if ($Case -eq 'no-then-msi') { Update-Msi; Show 'Then the .msi copy updates from the .msi' }
    if ($Case -eq 'no-remove-msi') {
      Start-Process msiexec.exe -ArgumentList "/x `"$msi1`" /qn"; Start-Sleep 20; Show 'Then the .msi copy is removed'
      Start-Process "$env:LOCALAPPDATA\Chemweave\$(Split-Path $pf -Leaf)"; Start-Sleep 10; Show 'The other copy, opened'
    }
    if ($Case -eq 'no-remove-exe') {
      Start-Process "$env:LOCALAPPDATA\Chemweave\uninstall.exe" -ArgumentList '/S'; Start-Sleep 15; Show 'Then the setup copy is removed'
      Start-Process $pf; Start-Sleep 10; Show 'The .msi copy, opened'
    }
  }
}
exit 0
