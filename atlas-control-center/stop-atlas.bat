@echo off
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*watchdog.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*server.js*') -or ($_.Name -like 'python*.exe' -and $_.CommandLine -like '*voice_server.py*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Atlas has been stopped.
timeout /t 3 >nul
