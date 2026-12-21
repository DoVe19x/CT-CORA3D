@echo off
rem ===========================================================================
rem  creer_app_windows.bat - builds the STANDALONE CT-CORA3D application for Windows (double-click).
rem
rem  Like creer_app_autonome.sh on macOS: Python and all the libraries are copied INTO the application
rem  (PyInstaller, about 500 MB). It opens in its own window (WebView2 engine of Edge, present on
rem  Windows 10 and 11), with no browser and no Python to install, and can be copied to another 64-bit Windows PC.
rem  Installed for the current user only (no administrator rights): %LOCALAPPDATA%\Programs\CT-CORA3D,
rem  shortcuts in the Start menu and on the Desktop. Results: project folder as long as it exists, otherwise
rem  Documents\CT-CORA3D. Log: %LOCALAPPDATA%\CTCORA3D\CTCORA3D.log
rem
rem  Built outside OneDrive (thousands of files): %LOCALAPPDATA%\CTCORA3D\construction-app.
rem  Duration: about 10 min the first time (download of the libraries), then 3 to 5 min.
rem  To run again after each change of the program (code_source\ or application\).
rem  Requirements: Python 3.10 or newer (python.org, "Add python.exe to PATH") and an internet connection.
rem ===========================================================================
setlocal
set "ICI=%~dp0"
for %%I in ("%ICI%..") do set "APPLI=%%~fI"
for %%I in ("%ICI%..\..") do set "PROJET=%%~fI"
set "CACHE=%LOCALAPPDATA%\CTCORA3D\construction-app"
set "VENV=%CACHE%\venv-construction"
set "CIBLE=%LOCALAPPDATA%\Programs\CT-CORA3D"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

set "BASE="
py -3 -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul && set "BASE=py -3"
if not defined BASE python -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul && set "BASE=python"
if defined BASE goto environment
echo Python 3.10 or newer was not found: install it from https://www.python.org/downloads/
echo with "Add python.exe to PATH" ticked, then start this file again.
pause
exit /b 1

:environment
echo 1/4 build environment (%VENV%)
if not exist "%VENV%\Scripts\python.exe" %BASE% -m venv "%VENV%"
set "PY=%VENV%\Scripts\python.exe"
"%PY%" -m pip install -q --disable-pip-version-check -r "%APPLI%\requirements.txt" "pywebview>=5.0" "pyinstaller>=6.16"
if errorlevel 1 goto failed

echo 2/4 CORA interface and calibration of the landmarks up to date (the application cannot rewrite them)
"%PY%" "%PROJET%\code_source\cora\build_app.py"
if errorlevel 1 goto failed
pushd "%PROJET%\code_source"
"%PY%" -c "import etape6_reperes as E; E.calibration()"
set "CODE_CALIB=%ERRORLEVEL%"
popd
if not "%CODE_CALIB%"=="0" goto failed

echo 3/4 PyInstaller (several minutes)
set "CTCORA3D_CONSTRUCTION=%CACHE%\construction"
"%PY%" -m PyInstaller --noconfirm --log-level WARN --distpath "%CACHE%\dist" --workpath "%CTCORA3D_CONSTRUCTION%" "%ICI%ct_cora3d.spec"
if errorlevel 1 goto failed

echo 4/4 installation in %CIBLE%
rem robocopy: code 0 to 7 = success (8 and more = error)
robocopy "%CACHE%\dist\CT-CORA3D" "%CIBLE%" /MIR /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto failed
powershell -NoProfile -Command "$w = New-Object -ComObject WScript.Shell; foreach ($d in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) { $s = $w.CreateShortcut((Join-Path $d 'CT-CORA3D.lnk')); $s.TargetPath = '%CIBLE%\CT-CORA3D.exe'; $s.WorkingDirectory = '%CIBLE%'; $s.IconLocation = '%CIBLE%\CT-CORA3D.exe,0'; $s.Description = 'CT-CORA3D: CT segmentation, CORA planning, guides'; $s.Save() }"
echo.
echo OK: %CIBLE%\CT-CORA3D.exe (shortcuts: Start menu and Desktop)
pause
exit /b 0

:failed
echo.
echo The build failed: see the messages above.
pause
exit /b 1
