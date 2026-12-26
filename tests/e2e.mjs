// Ponta a ponta no aplicativo real, com biblioteca temporária. Exige a DLL registrada e nada usando a câmera.
// Uso: node tests/e2e.mjs [caminho do executável instalado]   Telas salvas em build/e2e.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const shots = path.join(root, 'build/e2e');
const base = mkdtempSync(path.join(tmpdir(), 'camera-virtual-e2e-'));
mkdirSync(shots, { recursive: true });
const fixtures = [path.join(root, 'tests/fixtures/teste-1.png'), path.join(root, 'tests/fixtures/teste-2.jpg')];
const big = path.join(base, 'Retrato alto.jpg');
await sharp({ create: { width: 3000, height: 4200, channels: 3, background: '#0ea5e9' } }).jpeg().toFile(big);
writeFileSync(path.join(base, 'falso.png'), 'não é imagem');

let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'OK   ' : 'FALHA', name, extra); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const probe = (frames = 3) => {
  try {
    const dump = path.join(base, 'quadro.nv12');
    const info = JSON.parse(execFileSync(path.join(root, 'build/native/camera-probe.exe'), ['Virtual (', String(frames), dump], { encoding: 'utf8', timeout: 20000 }));
    return { ...info, data: readFileSync(dump) };
  } catch { return null; }
};
const launch = async () => {
  // colorScheme null: o padrão do Playwright força o tema claro e esconderia o tema do aplicativo.
  const executablePath = process.argv[2];
  const app = await _electron.launch({ ...(executablePath ? { executablePath, args: [] } : { args: [root] }), colorScheme: null, env: { ...process.env, CAMERA_VIRTUAL_DATA: path.join(base, 'dados') } });
  const page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => check('sem erro na página', false, e.message));
  page.on('console', (m) => { if (m.type() === 'error') check('sem erro no console', false, m.text()); });
  await page.getByRole('button', { name: 'Iniciar câmera' }).waitFor();
  await page.waitForFunction(() => document.querySelector('main button') && !document.querySelector('main button[disabled]'));
  return { app, page };
};
const tab = (page, name) => page.getByRole('tab', { name }).click();
const pick = (app, files) => app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths }); }, files);
// A maior diferença de luminância entre a prévia e o quadro recebido por outro programa.
const compare = async (page) => {
  const rgba = Buffer.from(await page.evaluate(() => {
    const c = document.querySelector('main canvas'), copy = new OffscreenCanvas(c.width, c.height), x = copy.getContext('2d');
    x.drawImage(c, 0, 0);
    let s = ''; const d = x.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4 * 101) s += String.fromCharCode(d[i], d[i + 1], d[i + 2]);
    return btoa(s);
  }), 'base64');
  const frame = probe();
  if (!frame) return 999;
  let worst = 0;
  for (let i = 0; i * 3 < rgba.length; i++) {
    const luma = 16 + 0.257 * rgba[i * 3] + 0.504 * rgba[i * 3 + 1] + 0.098 * rgba[i * 3 + 2];
    worst = Math.max(worst, Math.abs(luma - frame.data[i * 101]));
  }
  return worst;
};

let { app, page } = await launch();
try {
  await page.screenshot({ path: path.join(shots, '1-inicio.png') });
  check('versão ao lado do nome', await page.locator('header').getByText(`v${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version}`, { exact: true }).isVisible());
  check('abre no tema escuro por padrão', await page.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(10, 16, 22)');
  const standard = page.getByRole('option', { name: 'Avatar padrão' });
  check('primeira abertura já traz o avatar padrão selecionado', await standard.getAttribute('aria-selected') === 'true' && (await page.getByRole('option').count()) === 1);
  await standard.click({ button: 'right' });
  check('avatar padrão não oferece excluir', await page.getByRole('menuitem', { name: 'Renomear' }).isVisible() && (await page.getByRole('menuitem', { name: 'Excluir' }).count()) === 0);
  await page.keyboard.press('Escape');
  await standard.focus(); await page.keyboard.press('Delete'); await sleep(200);
  const refused = await page.evaluate(async () => { const [image] = await window.desktop.getLibrary(); return window.desktop.removeImage(image.id).then(() => false, () => true); });
  check('avatar padrão resiste à tecla Delete e à chamada direta', refused && (await page.locator('dialog').count()) === 0 && (await standard.count()) === 1);

  await page.getByRole('button', { name: 'Iniciar câmera' }).click();
  await page.getByRole('button', { name: 'Parar câmera' }).waitFor({ timeout: 20000 });
  check('avatar padrão chega à câmera', (await compare(page)) <= 2);

  await pick(app, [...fixtures, big, path.join(base, 'falso.png')]);
  await page.keyboard.press('Control+i');
  await page.getByText('3 imagens importadas.').waitFor();
  check('arquivo corrompido recusado com motivo', await page.getByText('falso.png: Arquivo inválido ou corrompido.').isVisible());
  check('miniaturas na biblioteca', (await page.getByRole('option').count()) === 4);
  await sleep(500);
  await page.screenshot({ path: path.join(shots, '2-ao-vivo.png') });
  check('prévia igual ao que a câmera entrega', (await compare(page)) <= 2);

  await page.getByRole('option', { name: 'teste-2' }).click();
  await sleep(600);
  check('troca de imagem ao vivo', (await compare(page)) <= 2 && probe().corner[2] > 150);

  await page.getByRole('radio', { name: 'Ajustar' }).check({ force: true });
  await page.getByLabel('Zoom, valor').fill('60'); await page.keyboard.press('Enter');
  await tab(page, 'Girar');
  await page.getByLabel('Ângulo, valor').fill('15'); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Espelhar na horizontal' }).click();
  await page.getByRole('tab', { name: 'Girar' }).focus(); await page.keyboard.press('ArrowRight');
  check('abas navegam pelo teclado', (await page.getByRole('tab', { selected: true }).textContent()) === 'Cor');
  await page.getByLabel('Saturação, valor').fill('40'); await page.keyboard.press('Enter');
  await page.getByLabel('Brilho, valor').fill('130'); await page.keyboard.press('Enter');
  await page.locator('input[type=color]').fill('#123456');
  await sleep(500);
  const edited = probe();
  check('cor de fundo chega à câmera', Math.abs(edited.corner[0] - (16 + 0.257 * 18 + 0.504 * 52 + 0.098 * 86)) <= 2, JSON.stringify(edited.corner));
  check('ajustes iguais na prévia e na câmera', (await compare(page)) <= 2);
  await page.screenshot({ path: path.join(shots, '3-ajustes.png') });

  await tab(page, 'Enquadrar');
  const box = await page.locator('main canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 8 }); await page.mouse.up();
  check('arrastar na prévia move a imagem', Math.abs(Number((await page.getByLabel('Horizontal, valor').inputValue()).replace(',', '.')) - 25) <= 1);
  await sleep(500);

  await page.getByRole('radio', { name: 'Recortar' }).check({ force: true });
  await page.getByText('Recortar imagem').waitFor();
  const handle = await page.locator('dialog [style*="nw-resize"]').boundingBox();
  await page.mouse.move(handle.x + 10, handle.y + 10); await page.mouse.down(); await page.mouse.move(handle.x + 210, handle.y + 110, { steps: 6 }); await page.mouse.up();
  await page.screenshot({ path: path.join(shots, '4-recorte.png') });
  await page.getByRole('button', { name: 'Concluir' }).click();
  await sleep(400);
  check('recorte chega à câmera', (await compare(page)) <= 2);

  await page.keyboard.press('Control+,');
  for (const name of ['1080p', '4:3', '60 FPS']) {
    const start = Date.now();
    await page.getByRole('radio', { name }).check({ force: true });
    await page.getByText('Iniciando câmera').waitFor();
    await page.getByText('Câmera ativa').waitFor({ timeout: 20000 });
    console.log('      reinício com', name, Date.now() - start, 'ms');
  }
  await page.screenshot({ path: path.join(shots, '5-configuracoes.png') });
  const changed = probe(90);
  check('resolução, proporção e FPS aplicados na câmera', changed?.width === 1440 && changed.height === 1080 && Math.abs(changed.fps - 60) < 3, `${changed?.width}x${changed?.height} ${changed?.fps}`);
  await page.getByRole('radio', { name: 'Claro' }).check({ force: true });
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(241, 245, 248)');
  await sleep(300);
  await page.screenshot({ path: path.join(shots, '5b-configuracoes-claro.png') });
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.screenshot({ path: path.join(shots, '5c-claro.png') });
  const shown = await page.locator('main canvas').boundingBox();
  check('prévia mantém a proporção 4:3', Math.abs(shown.width / shown.height - 4 / 3) < 0.01, `${shown.width}x${shown.height}`);

  await page.getByRole('option', { name: 'teste-1' }).click();
  await page.keyboard.press('F2'); await page.keyboard.type('Logotipo São João'); await page.keyboard.press('Enter');
  await page.getByRole('option', { name: 'Logotipo São João' }).focus();
  await page.keyboard.press('f');
  await page.getByLabel('Pesquisar imagens pelo nome').fill('sao joao');
  check('pesquisa sem acento', (await page.getByRole('option').count()) === 1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mostrar só favoritas' }).click();
  check('filtro de favoritas', (await page.getByRole('option').count()) === 1);
  await page.getByRole('button', { name: 'Mostrar todas' }).click();

  const cdp = await page.context().newCDPSession(page);
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 600, y: 300, data: { items: [], files: [fixtures[1]], dragOperationsMask: 1 } });
  await page.getByText('Esta imagem já está na biblioteca.').waitFor();
  check('soltar arquivo repetido avisa e não duplica', (await page.getByRole('option').count()) === 4);

  await page.getByRole('option', { name: 'Retrato alto' }).click({ button: 'right' });
  await page.screenshot({ path: path.join(shots, '6-menu.png') });
  await page.getByRole('menuitem', { name: 'Excluir' }).click();
  await page.getByRole('button', { name: 'Excluir', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[role=option]').length === 3);
  check('exclusão com confirmação', true);

  await page.getByRole('option', { name: 'Logotipo São João' }).click();
  await tab(page, 'Cor');
  await page.getByLabel('Contraste, valor').fill('150'); await page.keyboard.press('Enter');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.getByText('Fechar com a câmera ativa?').waitFor();
  check('confirma antes de fechar ao vivo', true);
  const ended = app.waitForEvent('close');
  await page.getByRole('button', { name: 'Fechar', exact: true }).click().catch(() => undefined);
  await ended;
  await sleep(800);
  check('câmera some ao fechar', probe() === null);

  ({ app, page } = await launch());
  await sleep(500);
  check('restaura o tema claro', await page.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches));
  await tab(page, 'Cor');
  const selected = page.getByRole('option', { selected: true });
  check('restaura a última imagem e o ajuste recém-feito', (await selected.getAttribute('aria-label')) === 'Logotipo São João' && (await page.getByLabel('Contraste, valor').inputValue()) === '150');
  await page.setViewportSize({ width: 900, height: 560 }).catch(() => undefined);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 560));
  await sleep(500);
  await page.screenshot({ path: path.join(shots, '7-janela-minima.png') });

  await page.getByRole('button', { name: 'Iniciar câmera' }).click();
  await page.getByRole('button', { name: 'Parar câmera' }).waitFor({ timeout: 20000 });
  execFileSync('taskkill', ['/IM', 'camera-host.exe', '/F'], { stdio: 'ignore' });
  await page.getByText('O componente da câmera parou de funcionar.', { exact: false }).waitFor();
  await page.screenshot({ path: path.join(shots, '8-falha.png') });
  await page.getByRole('button', { name: 'Iniciar câmera' }).click();
  await page.getByRole('button', { name: 'Parar câmera' }).waitFor({ timeout: 20000 });
  check('avisa a falha do componente e recupera', probe() !== null);
  await page.getByRole('button', { name: 'Parar câmera' }).click();
  await page.getByRole('button', { name: 'Iniciar câmera' }).waitFor();
  await sleep(500);
  check('parar remove a câmera', probe() === null);
} catch (error) {
  check('roteiro completo', false, error.message);
  await page.screenshot({ path: path.join(shots, 'erro.png') }).catch(() => undefined);
}
await Promise.race([app.close().catch(() => undefined), sleep(6000)]);
rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
console.log(failures ? `${failures} FALHA(S)` : 'TUDO CERTO');
process.exit(failures ? 1 : 0);
