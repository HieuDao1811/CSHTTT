<#
.SYNOPSIS
  Khoi dong toan bo du an ERPNext v15 + AI Agent Thu hoi Cong no (Chu de 5)
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "=== [1/4] Khoi dong Docker Stack (ERPNext v15 + MariaDB + Redis + Mailpit) ===" -ForegroundColor Cyan
docker compose up -d

Write-Host "=== [2/4] Kiem tra & nap du lieu mau + Custom DocTypes tren ERPNext ===" -ForegroundColor Cyan
& "$Root\backend\.venv\Scripts\python.exe" "$Root\erpnext_setup\seed_erpnext.py"

Write-Host "=== [3/4] Khoi dong FastAPI AI Agent Backend (http://localhost:8000) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\backend'; .\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload"

Write-Host "=== [4/4] Khoi dong React Financial Control Tower (http://localhost:5173) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\frontend'; npm run dev"

Write-Host ""
Write-Host "HE THONG DA SAN SANG!" -ForegroundColor Green
Write-Host "  - Dashboard Tai chinh & AI Agent : http://localhost:5173"
Write-Host "  - ERPNext v15 Desk (admin/admin) : http://localhost:8080"
Write-Host "  - Mailpit Email Inbox            : http://localhost:8025"
Write-Host "  - FastAPI OpenAPI Docs           : http://localhost:8000/docs"
