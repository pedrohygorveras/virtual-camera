# Gera dist\installer\CameraVirtual-Setup.exe: componentes nativos, aplicativo e instalador.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
function Invoke-Step([string]$Name, [scriptblock]$Command) {
    Write-Host "== $Name"
    & $Command
    if ($LASTEXITCODE -ne 0) { Write-Host "Falhou: $Name"; exit $LASTEXITCODE }
}
Invoke-Step 'Componentes nativos' { & "$PSScriptRoot\build-native.ps1" }
Invoke-Step 'Tipos' { npx tsc --noEmit }
Invoke-Step 'Aplicativo' { node scripts/build-app.mjs }
# Sem certificado: o instalador não é assinado (ver Limitações no README).
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
Invoke-Step 'Instalador' { npx electron-builder --win --x64 --config electron-builder.yml }
$target = Join-Path $root 'dist\installer'
New-Item -ItemType Directory -Force $target | Out-Null
Copy-Item build\package\CameraVirtual-Setup.exe $target -Force
$file = Get-Item (Join-Path $target 'CameraVirtual-Setup.exe')
Write-Host ("{0} ({1:N1} MB)" -f $file.FullName, ($file.Length / 1MB))
