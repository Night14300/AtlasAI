# Atlas Copilot's helper on Windows (README 103). Started by desk/windows.js, talks in JSON lines over stdin and stdout, and ends when
# Atlas ends. All of its code is helper.cs next to this file.
$ErrorActionPreference = "Stop"
Add-Type -Path (Join-Path $PSScriptRoot "helper.cs") -ReferencedAssemblies System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase, System.Web.Extensions
[AtlasDesk.Helper]::Run([string]$args[0], [string]$args[1], [string]$args[2], [string]$args[3])
