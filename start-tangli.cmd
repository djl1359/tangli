@echo off
chcp 65001 >nul
title 塘里 - 启动
cd /d "D:\tangli"
rem 用 Electron 内置 Node 检查定制源码指纹，变化时自动提升版本号。
set "ELECTRON_RUN_AS_NODE=1"
"D:\tangli\node_modules\electron\dist\electron.exe" "D:\tangli\tools\local-version.cjs" --quiet >nul 2>&1
rem 必须清除，否则下面的主程序会被当成 Node 脚本运行。
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
set "PYTHONPATH="
start "" "D:\tangli\node_modules\electron\dist\electron.exe" .
exit /b 0
