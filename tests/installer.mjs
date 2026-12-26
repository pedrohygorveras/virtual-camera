// Instala, atualiza com a câmera no ar, desinstala e reinstala. Pede permissão de administrador uma vez.
// No fim, o aplicativo fica instalado. Não toca na biblioteca do usuário: usa uma pasta temporária e só confere a real.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const setup = path.join(root, 'dist/installer/CameraVirtual-Setup.exe');
const folder = path.join(process.env.ProgramW6432, 'CameraVirtual');
const exe = path.join(folder, 'CameraVirtual.exe');
const dll = path.join(process.env.CommonProgramW6432, 'CameraVirtual/CameraVirtualSource.dll');
const base = mkdtempSync(path.join(tmpdir(), 'camera-virtual-installer-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'OK   ' : 'FALHA', name, extra); };
const step = async (name) => {
  writeFileSync(path.join(base, `${name}.go`), '');
  for (let i = 0; i < 900; i++) {
    if (existsSync(path.join(base, `${name}.done`))) return readFileSync(path.join(base, `${name}.done`), 'latin1').trim();
    await sleep(200);
  }
  throw new Error(`etapa ${name} não terminou`);
};
const powershell = (command) => execFileSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${command}`], { encoding: 'utf8' }).trim();
const registered = () => powershell("[Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\Classes\\CLSID\\{6F1C2B7E-9D44-4C0A-8E53-2A7B61D0C9F4}\\InprocServer32', '', '')").toLowerCase() === path.normalize(dll).toLowerCase();
const shortcuts = () => powershell("@([Environment]::GetFolderPath('CommonDesktopDirectory'),[Environment]::GetFolderPath('CommonPrograms')) | ForEach-Object { (Get-ChildItem $_ -Filter 'C*mera Virtual.lnk' -Recurse -EA SilentlyContinue | Measure-Object).Count }").split(/\s+/).join(',');
const probe = () => { try { return JSON.parse(execFileSync(path.join(root, 'build/native/camera-probe.exe'), ['Virtual (', '3'], { encoding: 'utf8', timeout: 20000 })); } catch { return null; } };
const open = async () => {
  const app = await _electron.launch({ executablePath: exe, args: [], env: { ...process.env, CAMERA_VIRTUAL_DATA: path.join(base, 'dados') } });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.waitForFunction(() => document.querySelector('main button') && !document.querySelector('main button[disabled]'));
  return { app, page };
};
const startCamera = async (page) => { await page.getByRole('button', { name: 'Iniciar câmera' }).click(); await page.getByRole('button', { name: 'Parar câmera' }).waitFor({ timeout: 20000 }); };

const elevated = spawn('powershell', ['-NoProfile', '-Command', `Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${path.join(root, 'tests/installer-elevated.ps1')}" -Setup "${setup}" -Signals "${base}"'`], { stdio: 'inherit' });
if (await new Promise((r) => elevated.once('exit', r)) !== 0) { console.log('Permissão recusada: nada foi alterado.'); process.exit(2); }

try {
  check('instala', (await step('install')) === '0' && existsSync(exe) && existsSync(dll));
  check('registra a câmera', registered());
  check('cria atalhos na área de trabalho e no menu Iniciar', shortcuts() === '1,1', shortcuts());

  let { app, page } = await open();
  await app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths }); }, [path.join(root, 'tests/fixtures/teste-1.png')]);
  await page.keyboard.press('Control+i');
  await page.getByText('Imagem importada.').waitFor();
  await startCamera(page);
  check('versão instalada transmite', probe()?.width === 1280);

  const closed = app.waitForEvent('close', { timeout: 60000 });
  check('atualiza com a câmera no ar', (await step('update')) === '0');
  await closed;
  ({ app, page } = await open());
  check('biblioteca preservada na atualização', (await page.getByRole('option').count()) === 1);
  await startCamera(page);
  check('câmera funciona após atualizar', probe()?.width === 1280);
  await page.getByRole('button', { name: 'Parar câmera' }).click();
  await sleep(500);
  await Promise.race([app.close(), sleep(5000)]);

  const userData = path.join(process.env.LOCALAPPDATA, 'CameraVirtual');
  const hadData = existsSync(userData);
  check('desinstala', (await step('uninstall')) === '0' && !existsSync(folder));
  check('remove registro, DLL e atalhos', !registered() && !existsSync(dll) && shortcuts() === '0,0', shortcuts());
  check('desinstalação silenciosa mantém os dados', existsSync(userData) === hadData && existsSync(path.join(base, 'dados/library/index.json')));
  check('reinstala', (await step('reinstall')) === '0' && existsSync(exe) && registered());
} catch (error) {
  check('roteiro completo', false, error.message);
  writeFileSync(path.join(base, 'abort.go'), '');
}
await sleep(1000);
rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
console.log(failures ? `${failures} FALHA(S)` : 'TUDO CERTO');
process.exit(failures ? 1 : 0);
