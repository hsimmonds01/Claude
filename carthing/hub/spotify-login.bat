@echo off
rem Double-click to connect Spotify (again every 6 months).
cd /d "%~dp0"
where py >nul 2>nul && (py -3 spotify.py login & goto :end)
where python >nul 2>nul && (python spotify.py login & goto :end)
echo Python isn't installed. Install "Python 3" from the Microsoft Store, then try again.
:end
pause
