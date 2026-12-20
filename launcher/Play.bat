@echo off
setlocal EnableExtensions
set "BASE=%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found in PATH. Please install Node.js 22 and try again.
  pause
  exit /b 1
)

if not exist "%BASE%launch.cjs" (
  echo [ERROR] launch.cjs not found in "%BASE%"
  pause
  exit /b 1
)

if not exist "%BASE%..\aeons-end-server\server.cjs" (
  if not exist "%BASE%aeons-end-server\server.cjs" (
    echo [ERROR] aeons-end-server\server.cjs not found.
    pause
    exit /b 1
  )
)

if not exist "%BASE%..\aeons-end-server\match.cjs" (
  if not exist "%BASE%aeons-end-server\match.cjs" (
    echo [ERROR] aeons-end-server\match.cjs not found.
    pause
    exit /b 1
  )
)

if not exist "%BASE%..\aeons-end-ui\dist\index.html" (
  if not exist "%BASE%site\index.html" (
    echo [ERROR] Built site not found. Run "npm run build" in aeons-end-ui first.
    pause
    exit /b 1
  )
)

node "%BASE%launch.cjs" %*
if errorlevel 1 (
  echo.
  echo [ERROR] Launch failed. See the message above.
  pause
  exit /b 1
)
endlocal
