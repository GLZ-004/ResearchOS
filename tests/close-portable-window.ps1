param([int]$ProcessId)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
$root=[System.Windows.Automation.AutomationElement]::RootElement
$condition=New-Object System.Windows.Automation.AndCondition(
  (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$ProcessId)),
  (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'ResearchOS 同目录验证'))
)
$window=$root.FindFirst([System.Windows.Automation.TreeScope]::Children,$condition)
if(!$window) {throw 'Dedicated portable test window not found'}
$window.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close()
