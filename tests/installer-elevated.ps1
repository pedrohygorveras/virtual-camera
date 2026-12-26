# Parte elevada do teste do instalador (tests/installer.mjs). Um único pedido de permissão cobre todas as etapas:
# espera cada sinal <etapa>.go e devolve o código de saída em <etapa>.done.
param([string]$Setup, [string]$Signals)
$ErrorActionPreference = 'Stop'
$uninstaller = Join-Path $env:ProgramW6432 'CameraVirtual\Uninstall CameraVirtual.exe'
foreach ($step in 'install', 'update', 'uninstall', 'reinstall') {
    $limit = (Get-Date).AddMinutes(4)
    while (-not (Test-Path "$Signals\$step.go")) {
        if ((Get-Date) -gt $limit -or (Test-Path "$Signals\abort.go")) { exit 1 }
        Start-Sleep -Milliseconds 200
    }
    if ($step -eq 'uninstall') { $process = Start-Process $uninstaller -ArgumentList '/S', '/allusers' -Wait -PassThru }
    else { $process = Start-Process $Setup -ArgumentList '/S' -Wait -PassThru }
    # O desinstalador continua em uma cópia temporária: espera ela terminar.
    while (Get-Process -Name 'Un_A', 'Un', 'Au_' -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 }
    Set-Content "$Signals\$step.done" $process.ExitCode
}
