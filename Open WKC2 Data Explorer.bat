@echo off
rem Opens the app. The first time, it installs what is missing (pywebview and cryptography).
cd /d "%~dp0"
set PY=python
set PYW=pythonw
where py >nul 2>nul && (set PY=py -3& set PYW=pyw -3)
%PY% -c "import webview, cryptography" >nul 2>nul
if errorlevel 1 (
  echo Installing requirements for the first run...
  %PY% -m pip install -r requirements.txt
  if errorlevel 1 (
    echo.
    echo Could not install the requirements. Make sure Python is installed and try again.
    pause
    exit /b 1
  )
)
start "" %PYW% main.py
