@echo off
rem Double-click to let Claude sessions on your phone reach the fox.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 cloud.py setup & goto :end)
where python >nul 2>nul && (python cloud.py setup & goto :end)
echo Python isn't installed. Install "Python 3" from the Microsoft Store, then try again.
:end
pause
