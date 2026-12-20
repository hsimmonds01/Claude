@echo off
rem Double-click to start the Car Thing hub. Leave this window open.
rem Then open http://localhost:8765/ in your browser to see the screens.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 hub.py & goto :end)
where python >nul 2>nul && (python hub.py & goto :end)
echo.
echo Python isn't installed. Install "Python 3" from the Microsoft Store, then try again.
:end
pause
