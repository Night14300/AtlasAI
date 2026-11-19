# Stops anything a test run left behind. Only touches node/python on the test ports, and voice servers started from the sandbox.
# The live Atlas ports (3000, 5005, 11434) are deliberately not in this list.
$ports = @(3111..3121) + @(4555, 4666, 4667, 4777, 4888, 4999, 11499) + @(5105..5111)
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*atlas-test-sandbox*watchdog.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort } | ForEach-Object {
  $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
  if ($p -and @('node', 'python') -contains $p.ProcessName) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
}
Get-CimInstance Win32_Process -Filter "Name = 'python.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*atlas-test-sandbox*voice_server.py*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
