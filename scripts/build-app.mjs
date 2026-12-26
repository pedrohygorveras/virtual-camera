// Compila a interface (Vite) e o processo principal do Electron (esbuild) e gera os ícones.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import esbuild from 'esbuild';
import sharp from 'sharp';
import { build as viteBuild } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);

async function icons() {
  const svg = await readFile('ui/public/icon.svg');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = await Promise.all(sizes.map((s) => sharp(svg, { density: 72 * (s / 64) * 4 }).resize(s, s).png().toBuffer()));
  // Formato ICO: cabeçalho, uma entrada de 16 bytes por tamanho e os PNGs em seguida.
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size % 256, at);
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(images[i].length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  await writeFile('build/icon.ico', Buffer.concat([header, ...images]));
  return images.at(-1);
}

await mkdir('build', { recursive: true });
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'sharp'], minify: true, legalComments: 'none' };
const [png] = await Promise.all([
  icons(),
  viteBuild({ configFile: 'vite.config.ts', logLevel: 'warn' }),
  esbuild.build({ ...common, entryPoints: ['desktop/main.ts'], outfile: 'build/desktop/main.cjs' }),
  esbuild.build({ ...common, entryPoints: ['desktop/preload.ts'], outfile: 'build/desktop/preload.cjs' }),
]);
await writeFile('build/ui/icon.png', png); // depois do Vite, que limpa a pasta
