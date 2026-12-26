// Valida a câmera virtual no Chrome, Edge e Firefox instalados, com getUserMedia e perfis temporários.
// Uso: node tests/browser-check.mjs [chrome|edge|firefox|todos] [largura altura fps]
// A DLL precisa estar registrada. "todos" abre os três ao mesmo tempo e mede o uso simultâneo.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HostClient } from './host-client.mjs';

const [w = 1280, h = 720, fps = 30] = process.argv.slice(3).map(Number);
const browsers = {
  chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  firefox: 'C:/Program Files/Mozilla Firefox/firefox.exe',
};
const colors = { red: [220, 30, 30], green: [30, 200, 60], blue: [40, 60, 220], white: [235, 235, 235] };
const first = ['red', 'green', 'blue', 'white'];
const second = ['white', 'blue', 'green', 'red'];

// Quatro quadrantes: revelam imagem espelhada, invertida ou com cor trocada.
function quadrants(names) {
  const frame = Buffer.alloc((w * h * 3) / 2);
  const yuv = names.map((n) => {
    const [r, g, b] = colors[n];
    return [16 + 0.257 * r + 0.504 * g + 0.098 * b, 128 - 0.148 * r - 0.291 * g + 0.439 * b, 128 + 0.439 * r - 0.368 * g - 0.071 * b].map(Math.round);
  });
  const pick = (x, y) => yuv[(y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) frame[y * w + x] = pick(x, y)[0];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const at = w * h + (y / 2) * w + x;
    [, frame[at], frame[at + 1]] = pick(x, y);
  }
  return frame;
}

const page = `<!doctype html><meta charset=utf-8><video autoplay muted playsinline></video><script>
const video=document.querySelector('video'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sample=()=>{const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;const x=c.getContext('2d');x.drawImage(video,0,0);
 return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([a,b])=>[...x.getImageData(c.width*a|0,c.height*b|0,1,1).data].slice(0,3))};
(async()=>{const id=location.hash.slice(1);let out={};try{
 // O Firefox só revela nomes depois da permissão. O tamanho exato evita abrir a webcam física.
 if(id==='firefox'){const s=await navigator.mediaDevices.getUserMedia({video:{width:{exact:${w}},height:{exact:${h}}}});out.opened=s.getVideoTracks()[0].label;out.settings=s.getVideoTracks()[0].getSettings();s.getTracks().forEach(t=>t.stop());await sleep(500)}
 const cams=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');out.cameras=cams.map(c=>c.label);
 const cam=cams.find(c=>c.label.includes('Virtual'));if(!cam)throw Error('câmera não listada');
 const s=await navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:cam.deviceId},width:{ideal:${w}},height:{ideal:${h}},frameRate:{ideal:${fps}}}});
 video.srcObject=s;await video.play();await sleep(1200);
 let n=0,t0,t1;const tick=()=>{t1=performance.now();if(!n++)t0=t1;video.requestVideoFrameCallback(tick)};video.requestVideoFrameCallback(tick);
 await sleep(4000);out.size=[video.videoWidth,video.videoHeight];out.fps=+((n-1)*1000/(t1-t0)).toFixed(1);
 out.first=sample();await fetch('/swap?'+id);await sleep(1200);out.second=sample();out.live=s.getVideoTracks()[0].readyState;s.getTracks().forEach(t=>t.stop());
}catch(e){out.error=e.name+': '+e.message}await fetch('/done?'+id,{method:'POST',body:JSON.stringify(out)})})()</script>`;

const host = new HostClient();
await host.wait('ready');
const started = await host.start(w, h, fps, quadrants(first));
if (started.event !== 'started') throw new Error(JSON.stringify(started));

const running = Object.entries(browsers).filter(([name, exe]) => existsSync(exe) && ['todos', name].includes(process.argv[2] ?? 'todos'));
const results = {};
// A troca só ocorre quando todos já conferiram a primeira imagem.
const waiting = new Set(running.map(([name]) => name));
let release;
const swapped = new Promise((resolve) => { release = async () => { await host.frame(quadrants(second)); resolve(); }; });
const arrive = (name) => { if (waiting.delete(name) && waiting.size === 0) release(); };
let finish;
const finished = new Promise((resolve) => { finish = resolve; });

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const name = url.search.slice(1);
  if (url.pathname === '/swap') { arrive(name); await swapped; res.end(); return; }
  if (url.pathname === '/done') {
    let body = '';
    for await (const chunk of req) body += chunk;
    results[name] = JSON.parse(body);
    arrive(name);
    res.end();
    if (Object.keys(results).length === running.length) finish();
    return;
  }
  res.setHeader('content-type', 'text/html');
  res.end(page);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

// A permissão já vem no perfil: assim o rótulo aparece na lista sem abrir a webcam física.
const children = running.map(([name, exe]) => {
  const profile = mkdtempSync(path.join(tmpdir(), `camera-virtual-${name}-`));
  const url = `http://localhost:${server.address().port}/#${name}`;
  let args = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, url];
  if (name !== 'firefox') {
    const origin = `http://localhost:${server.address().port},*`;
    mkdirSync(path.join(profile, 'Default'));
    writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ profile: { content_settings: { exceptions: { media_stream_camera: { [origin]: { setting: 1 } } } } } }));
  } else {
    writeFileSync(path.join(profile, 'user.js'), 'user_pref("media.navigator.permission.disabled",true);user_pref("media.autoplay.default",0);user_pref("browser.shell.checkDefaultBrowser",false);user_pref("datareporting.policy.dataSubmissionEnabled",false);user_pref("app.update.enabled",false);');
    args = ['-headless', '-no-remote', '-profile', profile, url];
  }
  return { child: spawn(exe, args, { stdio: 'ignore' }), profile };
});
await Promise.race([finished, new Promise((r) => setTimeout(r, 30000))]);

for (const { child, profile } of children) {
  try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* já encerrado */ }
  // O Firefox troca de processo ao iniciar; encerra só quem usa este perfil temporário.
  const query = `Get-CimInstance Win32_Process | Where-Object { $_.Name -ne 'powershell.exe' -and $_.CommandLine -like '*${path.basename(profile)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  try { execFileSync('powershell', ['-NoProfile', '-Command', query], { stdio: 'ignore' }); } catch { /* nada a encerrar */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* arquivo ainda em uso */ }
}
server.close();
await host.close();

let failed = false;
const matches = (sample, names) => sample?.every((rgb, i) => rgb.every((v, c) => Math.abs(v - colors[names[i]][c]) <= 25));
for (const [name] of running) {
  const r = results[name] ?? { error: 'sem resposta em 30 s' };
  const ok = !r.error && matches(r.first, first) && matches(r.second, second) && r.live === 'live' && Math.abs(r.fps - fps) <= fps * 0.15;
  failed ||= !ok;
  console.log(ok ? 'OK   ' : 'FALHA', name, JSON.stringify(r));
}
process.exit(failed ? 1 : 0);
