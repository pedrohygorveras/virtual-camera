# Compila os componentes nativos com o CMake e o Ninja do Visual Studio Build Tools.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw 'Visual Studio Build Tools não encontrado.' }
$vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw 'Compilador C++ x64 não encontrado no Build Tools.' }

$env:Path = "$(Split-Path $vswhere);$env:Path" # o vcvars64 procura o vswhere no PATH
cmd /c "`"$vs\VC\Auxiliary\Build\vcvars64.bat`" 10.0.22621.0 >nul && set" | ForEach-Object {
    if ($_ -match '^([^=]+)=(.*)$') { Set-Item -Path "env:$($matches[1])" -Value $matches[2] }
}
$tools = "$vs\Common7\IDE\CommonExtensions\Microsoft\CMake"
$env:Path = "$tools\CMake\bin;$tools\Ninja;$env:Path"
$build = Join-Path $root 'build\native'
cmake -S (Join-Path $root 'native') -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
cmake --build $build
exit $LASTEXITCODE
