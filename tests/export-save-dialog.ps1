param([ValidateSet('inspect','save','cancel')][string]$Action='inspect',[string]$FilePath)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$main=$root.FindFirst([System.Windows.Automation.TreeScope]::Children,(New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'ResearchOS 导出验证')))
if(!$main) {throw 'Dedicated export test window not found'}
$condition=New-Object System.Windows.Automation.AndCondition(
  (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'导出样品 TXT')),
  (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty,'#32770'))
)
$dialog=$null
for($attempt=0;$attempt -lt 100;$attempt++) {
  $dialog=$main.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
  if($dialog) {break}
  Start-Sleep -Milliseconds 200
}
if(!$dialog) {throw 'Native TXT save dialog not found'}
$process=Get-Process -Id $dialog.Current.ProcessId
if($process.ProcessName -ne 'researchos') {throw 'Unexpected owner; refusing to interact'}
function Find-Control([string]$AutomationId) {
  $type=if($AutomationId -eq '1001') {[System.Windows.Automation.ControlType]::Edit} else {[System.Windows.Automation.ControlType]::Button}
  $dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants,(New-Object System.Windows.Automation.AndCondition(
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,$AutomationId)),
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,$type))
  )))
}
if($Action -eq 'inspect') {
  [PSCustomObject]@{Title=$dialog.Current.Name;Filename=(Find-Control '1001').GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value;SaveButton=(Find-Control '1').Current.Name;CancelButton=(Find-Control '2').Current.Name} | ConvertTo-Json
  exit
}
if($Action -eq 'cancel') {
  $dialog.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close()
  Write-Output 'PASS native save cancelled'
  exit
}
if(!$FilePath -or ![System.IO.Path]::IsPathFullyQualified($FilePath)) {throw 'An absolute test output path is required'}
$workspace=[System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../artifacts/export'))+[System.IO.Path]::DirectorySeparatorChar
if(![System.IO.Path]::GetFullPath($FilePath).StartsWith($workspace,[System.StringComparison]::OrdinalIgnoreCase)) {throw 'Output must stay inside export test artifacts'}
$edit=Find-Control '1001'
if(!$edit) {throw 'Filename edit control not found'}
$edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($FilePath)
(Find-Control '1').GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
# Existing test outputs may trigger the system overwrite confirmation.
for($attempt=0;$attempt -lt 100;$attempt++) {
  Start-Sleep -Milliseconds 200
  $confirm=$main.FindAll([System.Windows.Automation.TreeScope]::Descendants,(New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty,'#32770')))
  foreach($window in $confirm) {
    if($window.Current.ProcessId -ne $process.Id) {continue}
    if($window.Current.Name -ne '确认另存为') {continue}
    $yes=$window.FindFirst([System.Windows.Automation.TreeScope]::Descendants,(New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,'CommandButton_6')))
    if($yes) {$yes.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke();Write-Output 'Confirmed native overwrite'}
  }
  if(!$main.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)) {Write-Output 'PASS native save completed';exit}
}
throw 'Native save window did not close'
