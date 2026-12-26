// Gera as miniaturas dos modos de animação em ui/public/modes, com o mesmo render da câmera e fundo transparente.
// Uso: node scripts/mode-previews.mjs   Só é preciso rodar de novo se o avatar, as poses ou o shader mudarem.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import esbuild from 'esbuild';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'ui/public/modes');
// Um instante típico de cada modo, um pouco acentuado para ser lido em tamanho pequeno.
const POSES = {
  natural: {},
  attentive: { roll: 0.085, yaw: 0.02, raise: 1, pitch: -0.012, gazeX: -0.05 },
  thinking: { yaw: 0.1, pitch: -0.03, roll: -0.045, gazeX: 1, gazeY: -0.6, furrow: 0.8, squint: 0.2 },
  positive: { roll: -0.022, smile: 1, squint: 0.4, raise: 0.15 },
};
const SIZE = { width: 320, height: 280 };
const CROP = { x: 0.265, y: 0, width: 0.47, height: 0.47 * (1672 / 941) * (SIZE.height / SIZE.width) };

// Recorte do avatar.jpg sem o quarto, na mesma medida: os pontos do rosto continuam valendo.
const fixtures = path.join(root, 'tests/fixtures');
const cutout = await readFile(path.join(root, 'scripts/avatar-cutout.webp'));
const { landmarks } = JSON.parse(await readFile(path.join(fixtures, 'avatar-face.json'), 'utf8'));
const { outputFiles } = await esbuild.build({ stdin: { resolveDir: root, loader: 'ts', contents: "export { FaceRenderer } from './ui/lib/face/face-renderer.ts'; export { buildRig } from './ui/lib/face/rig.ts'; export { NEUTRAL_POSE } from './ui/lib/face/animator.ts'; export { placeImage } from './ui/lib/geometry.ts'; export { DEFAULT_ADJUSTMENTS } from './storage/validation.ts';" }, bundle: true, format: 'iife', globalName: 'Kit', write: false });

const browser = await chromium.launch({ channel: 'msedge' });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const shots = await page.evaluate(async ({ source, landmarks, poses, size, crop }) => {
    const { FaceRenderer, buildRig, NEUTRAL_POSE, placeImage, DEFAULT_ADJUSTMENTS } = window.Kit;
    const bitmap = await createImageBitmap(await (await fetch(source)).blob());
    const renderer = new FaceRenderer();
    renderer.setImage(bitmap, buildRig(landmarks, bitmap));
    const paint = (pose, background) => {
      const a = { ...DEFAULT_ADJUSTMENTS, mode: 'crop', crop, background };
      renderer.draw({ ...NEUTRAL_POSE, ...pose }, placeImage(bitmap, size, a), size, a);
      const context = new OffscreenCanvas(size.width, size.height).getContext('2d');
      context.drawImage(renderer.preview(), 0, 0);
      return context.getImageData(0, 0, size.width, size.height).data;
    };
    return Object.entries(poses).map(([name, pose]) => {
      // O render é opaco: a transparência sai da diferença entre o fundo preto e o branco.
      const black = paint(pose, '#000000'), white = paint(pose, '#ffffff');
      const pixels = new Array(black.length);
      for (let i = 0; i < black.length; i += 4) {
        const alpha = Math.min(1, Math.max(0, 1 - (white[i + 1] - black[i + 1]) / 255));
        for (let c = 0; c < 3; c++) pixels[i + c] = alpha > 0.004 ? Math.min(255, Math.round(black[i + c] / alpha)) : 0;
        pixels[i + 3] = Math.round(alpha * 255);
      }
      return { name, pixels };
    });
  }, { source: `data:image/webp;base64,${cutout.toString('base64')}`, landmarks, poses: POSES, size: SIZE, crop: CROP });
  await mkdir(out, { recursive: true });
  for (const { name, pixels } of shots) {
    const { size } = await sharp(Buffer.from(pixels), { raw: { ...SIZE, channels: 4 } }).webp({ quality: 86 }).toFile(path.join(out, `${name}.webp`));
    console.log(`${name}.webp ${(size / 1024).toFixed(1)} KB`);
  }
} finally { await browser.close(); }
