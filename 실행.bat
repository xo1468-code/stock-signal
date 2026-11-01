@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe
if not exist "%PY%" set PY=python
echo PC에서 바로 보기: 신호를 계산한 뒤 브라우저로 엽니다. (폰에서는 GitHub 주소로 보세요)
"%PY%" build.py || (pause & exit /b)
start "" http://127.0.0.1:5000
"%PY%" -m http.server 5000 --bind 127.0.0.1 --directory site
