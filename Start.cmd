@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist "runtime\Science-setup\ready" (
    python setup_trial.py
    if errorlevel 1 goto failed
)
python launch.py
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
