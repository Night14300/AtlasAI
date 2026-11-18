@echo off
cd /d "%~dp0"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%STARTUP%\Atlas.lnk'); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0atlas-hidden.vbs\"'; $s.WorkingDirectory='%~dp0'; $s.Save()"
if exist "%STARTUP%\Atlas.lnk" (
  echo Done. Atlas will now start by itself, hidden, every time you sign in to Windows.
  echo To start it right now without restarting, run start-hidden.bat.
) else (
  echo Could not create the startup shortcut.
)
pause
