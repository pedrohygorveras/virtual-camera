# Registra (ou, com -Remove, desfaz) a DLL compilada para testes em desenvolvimento.
# Pede elevação pelo UAC. Altera só a pasta e a chave abaixo.
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:CommonProgramW6432 'CameraVirtual'
$source = Join-Path (Split-Path $PSScriptRoot -Parent) 'build\native\CameraVirtualSource.dll'
$clsid = 'HKLM:\SOFTWARE\Classes\CLSID\{6F1C2B7E-9D44-4C0A-8E53-2A7B61D0C9F4}'

$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    if ($Remove) { $arguments += ' -Remove' }
    $process = Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList $arguments -Wait -PassThru
    exit $process.ExitCode
}

if ($Remove) {
    if (Test-Path $clsid) { Remove-Item $clsid -Recurse -Force }
    Get-ChildItem $folder -Filter 'CameraVirtualSource-dev-*.dll' -ErrorAction SilentlyContinue |
        Remove-Item -Force -ErrorAction SilentlyContinue
    exit 0
}

# Nome novo a cada registro: o Frame Server pode estar com a DLL anterior carregada.
New-Item -ItemType Directory -Force $folder | Out-Null
Get-ChildItem $folder -Filter 'CameraVirtualSource-dev-*.dll' | Remove-Item -Force -ErrorAction SilentlyContinue
$target = Join-Path $folder "CameraVirtualSource-dev-$(Get-Date -Format yyyyMMddHHmmss).dll"
Copy-Item $source $target
$process = Start-Process "$env:SystemRoot\System32\regsvr32.exe" -ArgumentList '/s', "`"$target`"" -Wait -PassThru
exit $process.ExitCode
