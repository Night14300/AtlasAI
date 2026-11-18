@echo off
cd /d "%~dp0"
echo.
echo ===== Atlas voice setup =====
echo This installs Atlas's voice (Kokoro) on this PC. It downloads a few GB once and takes
echo several minutes. You can leave this window alone until it says it is finished.
echo.

set "PY="
py -3.12 -V >nul 2>nul && set "PY=py -3.12"
if not defined PY py -3.11 -V >nul 2>nul && set "PY=py -3.11"
if not defined PY py -3.10 -V >nul 2>nul && set "PY=py -3.10"
if defined PY goto havepython

echo Python 3.10 to 3.12 was not found. Installing Python 3.12 with winget...
winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
py -3.12 -V >nul 2>nul && set "PY=py -3.12"
if defined PY goto havepython
echo.
echo Python was installed, but this window cannot see it yet.
echo Close this window, then double-click setup-voice.bat again.
pause
exit /b 1

:havepython
echo Using %PY%
if exist "voice\venv\Scripts\python.exe" goto havevenv
echo Creating the voice environment...
%PY% -m venv voice\venv
if errorlevel 1 goto fail

:havevenv
set "VPY=voice\venv\Scripts\python.exe"
"%VPY%" -m pip install --upgrade pip
if errorlevel 1 goto fail

nvidia-smi >nul 2>nul
if errorlevel 1 goto cpuTorch
echo NVIDIA graphics card found. Installing the GPU version of PyTorch (large download)...
"%VPY%" -m pip install torch --index-url https://download.pytorch.org/whl/cu128
if errorlevel 1 goto fail
goto kokoro

:cpuTorch
echo No NVIDIA graphics card detected. Installing the CPU version. Atlas will still talk, just slower.
"%VPY%" -m pip install torch --index-url https://download.pytorch.org/whl/cpu
if errorlevel 1 goto fail

:kokoro
echo Installing Kokoro...
"%VPY%" -m pip install kokoro numpy
if errorlevel 1 goto fail

echo Installing hearing (speech recognition) so you can talk to Atlas...
"%VPY%" -m pip install faster-whisper
if errorlevel 1 echo Hearing could not be installed. The voice will still work. Tell Claude what the lines above say.

echo Downloading the voice and hearing models and testing them. This is the slow part...
"%VPY%" voice\voice_server.py --warm
if errorlevel 2 goto hearwarn
if errorlevel 1 goto fail
goto done

:hearwarn
echo.
echo The voice works, but hearing did not start. Atlas can still speak.
echo Copy the lines above that mention Hearing and send them to Claude.
pause
exit /b 0

:done

echo.
echo ===== Voice is ready =====
echo Restart Atlas (stop-atlas.bat, then start.bat). Then try the Voice panel and the Talk button.
pause
exit /b 0

:fail
echo.
echo Something went wrong above. Copy the last lines of this window and send them to Claude.
pause
exit /b 1
