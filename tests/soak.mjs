// Mede CPU e memória do aplicativo com a câmera ao vivo e um programa consumindo os quadros.
// Uso: node tests/soak.mjs <segundos> [caminho do executável] [--animar]
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const animate = process.argv.includes('--animar');
const args = process.argv.slice(2).filter((a) => a !== '--animar');
const seconds = Number(args[0] ?? 40);
const data = mkdtempSync(path.join(tmpdir(), 'camera-virtual-soak-'));
const executablePath = args[1] && path.resolve(args[1]);
const app = await _electron.launch({ ...(executablePath ? { executablePath, args: [] } : { args: [root] }), env: { ...process.env, CAMERA_VIRTUAL_DATA: data } });
const page = await app.firstWindow();
await app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths }); }, (animate ? ['avatar.jpg'] : ['teste-1.png', 'teste-2.jpg']).map((f) => path.join(root, 'tests/fixtures', f)));
await page.waitForFunction(() => document.querySelector('main button') && !document.querySelector('main button[disabled]'));
await page.keyboard.press('Control+i');
await page.getByText(animate ? 'Imagem importada.' : '2 imagens importadas.').waitFor();
if (animate) {
  await page.getByRole('tab', { name: 'Animar' }).click();
  await page.getByRole('checkbox', { name: /avatar/ }).check();
  await page.getByRole('switch').check();
}
await page.getByRole('button', { name: 'Iniciar câmera' }).click();
await page.getByRole('button', { name: 'Parar câmera' }).waitFor({ timeout: 20000 });
const measure = () => {
  const script = `$ids=@(${app.process().pid}); do { $n=$ids.Count; $ids=@($ids + (Get-CimInstance Win32_Process | Where-Object { $ids -contains $_.ParentProcessId }).ProcessId | Select-Object -Unique) } while ($ids.Count -gt $n); $p=Get-Process -Id $ids -EA SilentlyContinue; $s=Get-Process -Id (Get-CimInstance Win32_Service -Filter "Name='FrameServer'").ProcessId; [Console]::Write((@(($p | Measure-Object CPU -Sum).Sum, ($p | Measure-Object PrivateMemorySize64 -Sum).Sum, ($p | Measure-Object WorkingSet64 -Sum).Sum, $p.Count, [int64]$s.PrivateMemorySize64) | ForEach-Object { ([double]$_).ToString([cultureinfo]::InvariantCulture) }) -join ' ')`;
  const [cpu, priv, ws, count, server] = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split(' ').map(Number);
  return { t: Date.now(), cpu, priv: Math.round(priv / 2 ** 20), ws: Math.round(ws / 2 ** 20), count, server: Math.round(server / 2 ** 20) };
};
const consumer = spawn(path.join(root, 'build/native/camera-probe.exe'), ['Virtual (', String(seconds * 30)], { stdio: ['ignore', 'pipe', 'inherit'] });
let received = '';
consumer.stdout.on('data', (d) => { received += d; });
const consumed = new Promise((r) => consumer.once('exit', r));
await new Promise((r) => setTimeout(r, 6000));
const a = measure();
await Promise.race([consumed, new Promise((r) => setTimeout(r, (seconds + 10) * 1000))]);
const b = measure();
console.log('início', JSON.stringify(a), '\nfim   ', JSON.stringify(b));
console.log(`CPU ${animate ? 'animando' : 'parada na mesma imagem'}: ${(((b.cpu - a.cpu) / ((b.t - a.t) / 1000)) * 100).toFixed(2)}% de um núcleo`);
console.log('consumidor:', received.trim());
await page.evaluate(() => window.desktop.stopCamera());
await Promise.race([app.close(), new Promise((r) => setTimeout(r, 5000))]);
rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(0);
