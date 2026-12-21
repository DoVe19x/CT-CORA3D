@echo off
rem ===========================================================================
rem  CT-CORA3D - Windows launcher (double-click)
rem  CT bone segmentation + CORA planning, in a single application.
rem  Python: 1) the environment of this computer, %LOCALAPPDATA%\CTCORA3D\venv (outside OneDrive,
rem             fast), if it exists and holds the libraries;
rem          2) otherwise PMD2\.venv if it was created under Windows and holds the libraries;
rem          3) otherwise the environment of this computer is created (first start).
rem  Window: native (application\fenetre.py, pywebview library installed once in
rem          %LOCALAPPDATA%\CTCORA3D); if this is impossible, Edge or Chrome.
rem  The server runs without a console (pythonw); log: %LOCALAPPDATA%\CTCORA3D\CTCORA3D.log
rem  Closing the window of the application is enough: the server stops by itself.
rem ===========================================================================
setlocal
set "ICI=%~dp0"
set "APP=%ICI%application\serveur.py"
set "REQ=%ICI%application\requirements.txt"
set "LOCAL=%LOCALAPPDATA%\CTCORA3D\venv"
rem quick check: are the libraries installed? (presence only, without loading them: 0.02 s
rem instead of several seconds; the server imports them just after)
set "MODULES=import importlib.util as u, sys; sys.exit(any(u.find_spec(m) is None for m in 'numpy scipy pydicom SimpleITK vtk trimesh matplotlib PIL manifold3d'.split()))"
set "PYTHONIOENCODING=utf-8"
set "PYTHONUTF8=1"

if exist "%APP%" goto search
echo File not found: "%APP%"
echo This launcher must stay in the CT-CORA3D folder.
pause
exit /b 1

:search
set "PY=%LOCAL%\Scripts\python.exe"
if exist "%PY%" "%PY%" -c "%MODULES%" >nul 2>nul && goto start_app
set "PY=%ICI%..\.venv\Scripts\python.exe"
if exist "%PY%" "%PY%" -c "%MODULES%" >nul 2>nul && goto start_app
set "PY=%LOCAL%\Scripts\python.exe"

echo First start: installing the Python environment, a few minutes...
set "BASE="
py -3 -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul && set "BASE=py -3"
if not defined BASE python -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul && set "BASE=python"
if defined BASE goto install
echo Python 3.10 or newer was not found.
echo Install it from https://www.python.org/downloads/
echo with "Add python.exe to PATH" ticked, then start this file again.
pause
exit /b 1

:install
%BASE% -m venv "%LOCAL%"
"%PY%" -m pip install --upgrade pip
"%PY%" -m pip install -r "%REQ%"
"%PY%" -c "%MODULES%" >nul 2>nul && goto start_app
echo The installation of the libraries failed: check the internet connection.
pause
exit /b 1

:start_app
"%PY%" "%ICI%application\fenetre.py" --verifier >nul 2>nul && goto run
echo First start: installing the window of the application...
"%PY%" "%ICI%application\fenetre.py" --installer

:run
rem pythonw.exe = the same Python, without a console: only the window of the application appears
set "PYW=%PY:python.exe=pythonw.exe%"
if not exist "%PYW%" set "PYW=%PY%"
if not exist "%LOCALAPPDATA%\CTCORA3D" mkdir "%LOCALAPPDATA%\CTCORA3D"
start "CT-CORA3D" /b "%PYW%" "%APP%" >> "%LOCALAPPDATA%\CTCORA3D\CTCORA3D.log" 2>&1
exit /b 0
