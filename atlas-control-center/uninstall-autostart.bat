@echo off
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Atlas.lnk" 2>nul
echo Atlas will no longer start automatically. Run stop-atlas.bat to stop it now.
pause
