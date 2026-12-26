// Mantém a câmera ativa para testes manuais em outros programas.
// Uso: node tests/hold-camera.mjs <imagem> <segundos> [imagem2]   troca para a imagem2 na metade do tempo.
import sharp from 'sharp';
import { HostClient } from './host-client.mjs';

const [image, seconds = '120', next] = process.argv.slice(2);
const [w, h] = [1280, 720];

async function toNv12(file) {
  const rgb = await sharp(file).rotate().resize(w, h, { fit: 'contain', background: '#18181B' }).removeAlpha().raw().toBuffer();
  const out = Buffer.alloc((w * h * 3) / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 3, [r, g, b] = [rgb[p], rgb[p + 1], rgb[p + 2]];
    out[y * w + x] = 16 + 0.257 * r + 0.504 * g + 0.098 * b;
    if (y % 2 === 0 && x % 2 === 0) {
      const at = w * h + (y / 2) * w + x;
      out[at] = 128 - 0.148 * r - 0.291 * g + 0.439 * b;
      out[at + 1] = 128 + 0.439 * r - 0.368 * g - 0.071 * b;
    }
  }
  return out;
}

const host = new HostClient();
await host.wait('ready');
console.log(await host.start(w, h, 30, await toNv12(image)));
const half = (Number(seconds) * 1000) / 2;
await new Promise((r) => setTimeout(r, half));
if (next) console.log(await host.frame(await toNv12(next)));
await new Promise((r) => setTimeout(r, half));
await host.close();
