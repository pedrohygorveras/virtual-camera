// Animação facial de ponta a ponta com a câmera real e biblioteca temporária. Exige a DLL registrada e a câmera livre.
// Uso: node tests/animation.mjs [caminho do executável instalado]   Telas salvas em build/e2e.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import esbuild from 'esbuild';
import { _electron } from 'playwright-core';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const shots = path.join(root, 'build/e2e');
const base = mkdtempSync(path.join(tmpdir(), 'camera-virtual-animacao-'));
const faces = path.join(base, 'dados/library/faces');
const avatar = path.join(root, 'tests/fixtures/avatar.jpg');
const pair = path.join(base, 'dupla.jpg');
mkdirSync(shots, { recursive: true });
const face = await sharp(avatar).extract({ left: 400, top: 0, width: 850, height: 941 }).toBuffer();
await sharp({ create: { width: 1700, height: 941, channels: 3, background: '#888' } }).composite([{ input: face, left: 0, top: 0 }, { input: face, left: 850, top: 0 }]).jpeg().toFile(pair);

let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'OK   ' : 'FALHA', name, extra); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Assíncrono: bloquear o Node durante a leitura não atrapalha o aplicativo, mas impediria agir ao mesmo tempo.
const probe = async (frames = 3) => {
  const dump = path.join(base, `quadro-${Math.random()}.nv12`);
  try {
    const { stdout } = await promisify(execFile)(path.join(root, 'build/native/camera-probe.exe'), ['Virtual (', String(frames), dump], { timeout: 40000 });
    return { ...JSON.parse(stdout), data: readFileSync(dump) };
  } catch { return null; }
};
const launch = () => _electron.launch({ ...(process.argv[2] ? { executablePath: process.argv[2], args: [] } : { args: [root] }), colorScheme: null, env: { ...process.env, CAMERA_VIRTUAL_DATA: path.join(base, 'dados') } });
let app = await launch();
let page = await app.firstWindow();
page.setDefaultTimeout(15000);
page.on('pageerror', (e) => check('sem erro na página', false, e.message));
const messages = [];
page.on('console', (m) => messages.push(m.text()));
// Diferença média de luminância numa área, em frações do quadro.
const difference = (a, b, [x0, y0, x1, y1]) => {
  let sum = 0, n = 0;
  for (let y = Math.floor(y0 * a.height); y < y1 * a.height; y += 2) for (let x = Math.floor(x0 * a.width); x < x1 * a.width; x += 2, n++) sum += Math.abs(a.data[y * a.width + x] - b.data[y * a.width + x]);
  return sum / n;
};
let toggle = page.getByRole('switch', { name: 'Animar rosto' });

try {
  await page.waitForFunction(() => document.querySelector('main button') && !document.querySelector('main button[disabled]'));
  await app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths }); }, [avatar, pair, path.join(root, 'tests/fixtures/teste-1.png')]);
  await page.keyboard.press('Control+i');
  await page.getByText('3 imagens importadas.').waitFor();
  await page.getByRole('tab', { name: 'Animar' }).click();
  await page.getByText('É um avatar').waitFor();
  check('acha um rosto e pede a confirmação de avatar', await toggle.isDisabled());
  // O avatar padrão também é analisado ao abrir; aqui interessam só as imagens importadas.
  const analysed = () => readdirSync(faces).filter((f) => !f.startsWith('default-'));
  const saved = path.join(faces, analysed()[0]);
  const stamp = statSync(saved).mtimeMs;

  await page.getByRole('option', { name: 'dupla' }).click();
  await page.getByText('Há mais de um rosto.', { exact: false }).waitFor();
  check('dois rostos: animação desabilitada', await toggle.isDisabled());
  await page.getByRole('option', { name: 'teste-1' }).click();
  await page.getByText('Nenhum rosto encontrado.', { exact: false }).waitFor();
  check('sem rosto: animação desabilitada', await toggle.isDisabled());

  await page.getByRole('button', { name: 'Iniciar câmera' }).click();
  await page.getByRole('button', { name: 'Parar câmera' }).waitFor({ timeout: 20000 });
  const still = await probe(30);
  check('sem rosto: imagem parada transmite', still?.width === 1280 && still.changed === 0);

  await page.getByRole('option', { name: 'avatar', exact: true }).click();
  await page.getByText('É um avatar').waitFor();
  check('detecção vem do disco na segunda vez', statSync(saved).mtimeMs === stamp && analysed().length === 3);
  await sleep(300);
  const neutral = await probe();
  await page.getByRole('checkbox', { name: /avatar/ }).check();
  await toggle.check();
  await sleep(1200);

  const [moving] = await Promise.all([probe(150)]);
  check('animação chega fluida à câmera', moving.changed / moving.frames > 0.85, `${moving.changed} de ${moving.frames} quadros novos a ${moving.fps} FPS`);
  check('o rosto muda e os cantos da imagem não', difference(neutral, moving, [0.4, 0.15, 0.6, 0.6]) > 0.3 && difference(neutral, moving, [0, 0, 0.12, 0.4]) < 1.2, `${difference(neutral, moving, [0.4, 0.15, 0.6, 0.6]).toFixed(2)} contra ${difference(neutral, moving, [0, 0, 0.12, 0.4]).toFixed(2)}`);

  // Troca os quatro modos, em duas voltas, enquanto outro programa recebe a câmera.
  const watching = probe(300);
  const modes = await page.getByRole('radiogroup', { name: 'Modo de animação' }).getByRole('radio').all();
  check('quatro modos, com Escuta natural já escolhida e miniaturas carregadas', modes.length === 4 && await page.getByRole('radio', { name: 'Escuta natural' }).isChecked()
    && await page.locator('[role=radiogroup] img').evaluateAll((list) => list.length === 4 && list.every((i) => i.complete && i.naturalWidth > 0)));
  for (const mode of [...modes, ...modes]) { await mode.check({ force: true }); await sleep(750); }
  await page.getByLabel('Intensidade, valor').fill('90'); await page.keyboard.press('Enter');
  await page.getByLabel('Velocidade, valor').fill('80'); await page.keyboard.press('Enter');
  await page.getByLabel('Piscar a cada, valor').fill('4'); await page.keyboard.press('Enter');
  await page.getByLabel('Velocidade da piscada, valor').fill('30'); await page.keyboard.press('Enter');
  check('controles de piscada salvos', await page.evaluate(async () => { const { animation: a } = await window.desktop.getSettings(); return a.blinkInterval === 4 && a.blinkSpeed === 80; }));
  await page.getByRole('button', { name: 'Restaurar animação' }).click();
  await sleep(300);
  check('restaurar animação volta ao padrão e mantém o modo', await page.evaluate(async () => { const { animation: a } = await window.desktop.getSettings(); return a.enabled && a.mode === 'positive' && a.intensity === 100 && a.speed === 100 && a.blinkInterval === 9 && a.blinkSpeed === 100; })
    && (await page.getByLabel('Intensidade, valor').inputValue()) === '50' && await page.getByRole('button', { name: 'Restaurar animação' }).isDisabled());
  const switched = await watching;
  check('modos trocados no ar sem interromper', switched && Math.abs(switched.fps - 30) < 1.5 && switched.changed / switched.frames > 0.8, `${switched?.changed} de ${switched?.frames} a ${switched?.fps} FPS`);
  await page.screenshot({ path: path.join(shots, '9-animar.png') });

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
  await sleep(1500);
  const hidden = await probe(120);
  check('continua fluida com a janela minimizada', hidden.changed / hidden.frames > 0.6, `${hidden.changed} de ${hidden.frames}`);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());

  await toggle.uncheck();
  const off = Date.now();
  let back;
  // Com o computador ocupado a volta demora mais; parar em outra imagem é que seria defeito.
  do back = await probe(15); while ((back.changed > 0 || difference(neutral, back, [0, 0, 1, 1]) >= 0.01) && Date.now() - off < 8000);
  check('desligar volta à imagem original e para de gastar', back.changed === 0 && difference(neutral, back, [0, 0, 1, 1]) < 0.01, `em até ${Date.now() - off} ms`);

  // Enquadramento e cores passam por outro caminho na animação: o rosto neutro precisa sair igual à imagem parada.
  const { outputFiles } = await esbuild.build({ stdin: { resolveDir: root, loader: 'ts', contents: "export { FaceRenderer } from './ui/lib/face/face-renderer.ts'; export { buildRig } from './ui/lib/face/rig.ts'; export { NEUTRAL_POSE } from './ui/lib/face/animator.ts'; export { placeImage } from './ui/lib/geometry.ts'; export { rgbaToNv12 } from './ui/lib/nv12.ts'; export { DEFAULT_ADJUSTMENTS } from './storage/validation.ts';" }, bundle: true, format: 'iife', globalName: 'Kit', write: false });
  await page.evaluate(`${outputFiles[0].text};window.Kit=Kit;0`);
  const parity = await page.evaluate(async ({ id, landmarks }) => {
    const { FaceRenderer, buildRig, NEUTRAL_POSE, placeImage, rgbaToNv12, DEFAULT_ADJUSTMENTS } = window.Kit;
    const bitmap = await createImageBitmap(await (await fetch(`/image/${id}`)).blob());
    const renderer = new FaceRenderer();
    renderer.setImage(bitmap, buildRig(landmarks, bitmap));
    const frame = { width: 1280, height: 720 };
    const cases = { padrao: {}, girada: { mode: 'fit', rotation: 25, zoom: 0.8, offsetX: 0.1, background: '#336699' }, espelhada: { flipX: true, rotation: -90 }, invertida: { flipY: true, zoom: 1.6 },
      recorte: { mode: 'crop', crop: { x: 0.3, y: 0.1, width: 0.4, height: 0.5 } }, cores: { brightness: 130, contrast: 80, saturation: 40 } };
    const out = {};
    for (const [name, change] of Object.entries(cases)) {
      const a = { ...DEFAULT_ADJUSTMENTS, ...change };
      const place = placeImage(bitmap, frame, a);
      const canvas = new OffscreenCanvas(frame.width, frame.height);
      const c = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      c.fillStyle = a.background; c.fillRect(0, 0, frame.width, frame.height);
      c.filter = `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturation}%)`;
      c.imageSmoothingQuality = 'high';
      c.translate(place.center.x, place.center.y); c.rotate(place.radians); c.scale(a.flipX ? -1 : 1, a.flipY ? -1 : 1);
      const s = place.source, d = place.draw;
      c.drawImage(bitmap, s.x, s.y, s.width, s.height, -d.width / 2, -d.height / 2, d.width, d.height);
      const expected = rgbaToNv12(c.getImageData(0, 0, frame.width, frame.height).data, frame.width, frame.height);
      renderer.draw(NEUTRAL_POSE, place, frame, a);
      const got = new Uint8Array(renderer.readNow());
      let sum = 0;
      for (let i = 0; i < got.length; i++) sum += Math.abs(got[i] - expected[i]);
      out[name] = +(sum / got.length).toFixed(2);
    }
    renderer.dispose();
    return out;
  }, { id: path.parse(saved).name, landmarks: JSON.parse(readFileSync(saved, 'utf8')).landmarks });
  check('rosto neutro igual à imagem parada em todos os ajustes', Object.values(parity).every((n) => n < 1.5), JSON.stringify(parity));

  // Falha real: derruba o processo de vídeo do Chromium com a animação no ar.
  await toggle.check();
  await sleep(1000);
  await app.evaluate(({ app: electron }) => process.kill(electron.getAppMetrics().find((m) => m.type === 'GPU').pid));
  await sleep(2500);
  const after = await probe(30);
  check('falha de vídeo não derruba a transmissão', after?.width === 1280 && difference(neutral, after, [0, 0, 0.12, 0.4]) < 1.2);
  const warned = await page.getByText('A animação parou por uma falha de vídeo.', { exact: false }).isVisible();
  check('avisa a falha', warned, warned ? '' : messages.slice(-3).join(' | '));
  await toggle.uncheck(); await toggle.check();
  await sleep(1500);
  const recovered = await probe(60);
  check('religar recupera a animação', recovered.changed / recovered.frames > 0.8, `${recovered.changed} de ${recovered.frames}`);
  check('nenhum acesso externo tentado', !messages.some((m) => /ERR_|Content Security Policy|googleapis/.test(m)), messages.find((m) => /ERR_|Content Security|googleapis/.test(m)));

  // Fecha de verdade e abre de novo: giro, cor e animação precisam voltar, com os botões de restaurar disponíveis.
  const set = async (tab, label, value) => { await page.getByRole('tab', { name: tab }).click(); await page.getByLabel(`${label}, valor`).fill(value); await page.keyboard.press('Enter'); };
  await page.evaluate(() => window.desktop.stopCamera());
  await set('Girar', 'Ângulo', '12');
  await set('Animar', 'Intensidade', '70');
  await set('Animar', 'Piscar a cada', '14');
  await page.getByRole('radio', { name: 'Reflexão' }).check({ force: true });
  await set('Cor', 'Saturação', '85');
  const ended = app.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); // logo após o último ajuste, sem esperar
  await ended;
  app = await launch();
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  toggle = page.getByRole('switch', { name: 'Animar rosto' });
  const value = async (tab, label) => { await page.getByRole('tab', { name: tab }).click(); return page.getByLabel(`${label}, valor`).inputValue(); };
  const kept = [await value('Girar', 'Ângulo'), await value('Cor', 'Saturação')];
  const restoreImage = page.getByRole('button', { name: 'Restaurar ajustes' });
  const canRestoreImage = await restoreImage.isEnabled();
  kept.push(await value('Animar', 'Intensidade'), await value('Animar', 'Piscar a cada'));
  await page.getByText('É um avatar').waitFor();
  check('reabrir mantém giro, cor e animação', kept.join() === '12,85,70,14' && await toggle.isChecked() && await page.getByRole('radio', { name: 'Reflexão' }).isChecked(), kept.join(' | '));
  const restoreAnimation = page.getByRole('button', { name: 'Restaurar animação' });
  check('reabrir deixa os dois botões de restaurar disponíveis', canRestoreImage && await restoreAnimation.isEnabled());
  await restoreAnimation.click();
  const animationReset = [await value('Animar', 'Intensidade'), await value('Animar', 'Piscar a cada'), await value('Girar', 'Ângulo')].join();
  await restoreImage.click();
  check('cada botão restaura só a sua parte', animationReset === '50,9,12' && [await value('Girar', 'Ângulo'), await value('Cor', 'Saturação')].join() === '0,100', animationReset);
} catch (error) {
  check('roteiro completo', false, error.message);
  await page.screenshot({ path: path.join(shots, 'erro-animacao.png') }).catch(() => undefined);
}
await page.evaluate(() => window.desktop.stopCamera()).catch(() => undefined);
await Promise.race([app.evaluate(({ app: electron }) => electron.exit(0)).catch(() => undefined), sleep(4000)]);
await sleep(500);
rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
console.log(failures ? `${failures} FALHA(S)` : 'TUDO CERTO');
process.exit(failures ? 1 : 0);
