# One-time (and re-runnable) setup of the Kinetix studio backend on Windows:
#   powershell -ExecutionPolicy Bypass -File backend\scripts\windows\setup.ps1
# Creates .venv, installs requirements, writes .env with strong random secrets (only if .env is missing),
# then migrates, collects static files and creates/refreshes the admin account.
$ErrorActionPreference = "Stop"
$B = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $B

function Invoke-Native([string]$what, [scriptblock]$cmd) {
  $old = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  & $cmd
  $code = $LASTEXITCODE; $ErrorActionPreference = $old
  if ($code -ne 0) { throw "$what failed (exit $code)" }
}
function New-Secret([int]$bytes) {
  $b = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  ([Convert]::ToBase64String($b)).Replace('+', 'A').Replace('/', 'z').TrimEnd('=')
}

if (-not (Test-Path ".venv\Scripts\python.exe")) { Invoke-Native "venv" { py -3.12 -m venv .venv } }
$PY = Join-Path $B ".venv\Scripts\python.exe"
Invoke-Native "pip upgrade" { & $PY -m pip install --disable-pip-version-check -q --upgrade pip }
Invoke-Native "pip install" { & $PY -m pip install --disable-pip-version-check -q -r requirements.txt }

if (-not (Test-Path ".env")) {
  $hosts = @("localhost", "127.0.0.1", "[::1]", $env:COMPUTERNAME.ToLower())
  $hosts += Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    ForEach-Object { $_.IPAddress }
  $hosts = $hosts | Select-Object -Unique
  $origins = ($hosts | Where-Object { $_ -ne "[::1]" } | ForEach-Object { "http://${_}:5110" }) -join ","
  $map = @{
    "DJANGO_SECRET_KEY"           = New-Secret 48
    "ADMIN_PASSWORD"              = New-Secret 15
    "DJANGO_ALLOWED_HOSTS"        = ($hosts -join ",")
    "DJANGO_CSRF_TRUSTED_ORIGINS" = $origins
    "CORS_ALLOWED_ORIGINS"        = $origins
  }
  # Carry over a real Gemini key from the old frontend .env (the AI Studio placeholder is ignored).
  $old = Join-Path (Split-Path -Parent $B) ".env"
  if (Test-Path $old) {
    $m = Select-String -Path $old -Pattern '^\s*GEMINI_API_KEY\s*=\s*"?([^"\s]+)"?' | Select-Object -First 1
    if ($m -and $m.Matches[0].Groups[1].Value -ne "MY_GEMINI_API_KEY") {
      $map["GEMINI_API_KEY"] = $m.Matches[0].Groups[1].Value
      Write-Host "GEMINI_API_KEY copied from the frontend .env into backend\.env."
    }
  }
  $lines = Get-Content ".env.example" -Encoding UTF8 | ForEach-Object {
    $line = $_
    foreach ($k in $map.Keys) { if ($line -match "^$k=") { $line = "$k=$($map[$k])" } }
    $line
  }
  [IO.File]::WriteAllLines((Join-Path $B ".env"), [string[]]$lines, (New-Object Text.UTF8Encoding $false))
  Write-Host "Created backend\.env with random secrets (admin password: ADMIN_PASSWORD in backend\.env)."
}

Invoke-Native "migrate" { & $PY manage.py migrate --noinput }
Invoke-Native "collectstatic" { & $PY manage.py collectstatic --noinput -v 0 }
Invoke-Native "ensure_admin" { & $PY manage.py ensure_admin }
Write-Host "Backend ready. Start: scripts\windows\run-django.cmd (6110)."
