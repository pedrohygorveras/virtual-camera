import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../storage/library.ts';
import { DEFAULT_ADJUSTMENTS, isDefaultImage } from '../storage/validation.ts';

let base: string, root: string, library: Library;
const image = (width: number, height: number, color: string) => sharp({ create: { width, height, channels: 3, background: color } });
const file = (name: string) => path.join(base, name);
const reopen = async () => { const other = new Library(root); await other.load(); return other; };

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'camera-virtual-test-'));
  root = path.join(base, 'library');
  library = new Library(root);
  await library.load();
});
afterEach(async () => { await library.flush(); await rm(base, { recursive: true, force: true, maxRetries: 5 }); });

describe('importação', () => {
  it('aceita JPG, JPEG e PNG, gera miniatura e registra os dados', async () => {
    await image(800, 600, 'red').jpeg().toFile(file('Foto.jpg'));
    await image(80, 60, 'green').jpeg().toFile(file('b.JPEG'));
    await image(300, 900, 'blue').png().toFile(file('c.png'));
    const { imported, rejected } = await library.import([file('Foto.jpg'), file('b.JPEG'), file('c.png')]);
    expect(rejected).toEqual([]);
    expect(imported.map((i) => [i.name, i.format, i.width, i.height])).toEqual([['Foto', 'jpeg', 800, 600], ['b', 'jpeg', 80, 60], ['c', 'png', 300, 900]]);
    const thumb = await sharp(await readFile((await library.filePath(imported[2]!.id, 'thumb'))!)).metadata();
    expect([thumb.width, thumb.height]).toEqual([120, 360]);
    expect(imported[0]!.bytes).toBe((await readFile(file('Foto.jpg'))).length);
    expect(Date.parse(imported[0]!.importedAt)).toBeGreaterThan(0);
  });

  it('recusa formato errado, conteúdo disfarçado, truncado, vazio e inexistente', async () => {
    await writeFile(file('video.mp4'), 'x');
    await image(20, 20, 'red').gif().toFile(file('gif.png'));
    const noise = await sharp({ create: { width: 600, height: 600, channels: 3, background: 'gray', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).jpeg().toBuffer();
    await writeFile(file('cortado.jpg'), noise.subarray(0, noise.length / 2));
    const png = await image(600, 600, 'red').png({ compressionLevel: 0 }).toBuffer();
    await writeFile(file('cortado.png'), png.subarray(0, png.length / 2));
    await writeFile(file('vazio.png'), '');
    const { imported, rejected } = await library.import(['video.mp4', 'gif.png', 'cortado.jpg', 'cortado.png', 'vazio.png', 'nada.png'].map(file));
    expect(imported).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual([
      'Formato não aceito. Use JPG, JPEG ou PNG.', 'O conteúdo não é JPG nem PNG.', 'Arquivo inválido ou corrompido.',
      'Arquivo inválido ou corrompido.', 'Arquivo inválido ou corrompido.', 'Arquivo não encontrado.',
    ]);
    expect(await readdir(path.join(root, 'originals'))).toEqual([]);
  });

  it('identifica duplicados pelo conteúdo, inclusive em importações simultâneas', async () => {
    await image(50, 50, 'red').png().toFile(file('a.png'));
    await writeFile(file('copia.png'), await readFile(file('a.png')));
    const [one, two] = await Promise.all([library.import([file('a.png')]), library.import([file('copia.png')])]);
    expect(one.imported).toHaveLength(1);
    expect(two.imported).toHaveLength(0);
    expect(two.duplicates[0]).toMatchObject({ file: 'copia.png', existing: { name: 'a' } });
  });

  it('usa a orientação EXIF e cria cópia reduzida só para imagens enormes', async () => {
    await image(400, 200, 'red').withMetadata({ orientation: 6 }).jpeg().toFile(file('deitada.jpg'));
    await image(5000, 1000, 'red').jpeg().toFile(file('grande.jpg'));
    const { imported } = await library.import([file('deitada.jpg'), file('grande.jpg')]);
    expect([imported[0]!.width, imported[0]!.height]).toEqual([200, 400]);
    expect(await library.filePath(imported[0]!.id, 'render')).toContain('originals');
    const render = await sharp(await readFile((await library.filePath(imported[1]!.id, 'render'))!)).metadata();
    expect([render.width, render.height]).toEqual([3840, 768]);
  });
});

describe('imagem padrão', () => {
  it('entra sozinha, não duplica, não pode ser excluída e é trocada ao substituir o arquivo', async () => {
    const folder = file('padrao');
    await mkdir(folder);
    await expect(library.ensureDefault(folder)).rejects.toThrow('Nenhuma imagem padrão');
    await image(60, 40, 'red').png().toFile(path.join(folder, 'avatar.png'));
    const first = await library.ensureDefault(folder);
    expect(isDefaultImage(first)).toBe(true);
    expect(library.get(first)).toMatchObject({ name: 'Avatar padrão', avatar: false });
    await expect(library.remove(first)).rejects.toThrow('não pode ser excluída');
    await library.rename(first, 'Meu avatar');
    await library.setAdjustments(first, { ...DEFAULT_ADJUSTMENTS, zoom: 2 });
    const other = await reopen();
    expect(await other.ensureDefault(folder)).toBe(first);
    expect(other.list()).toHaveLength(1);
    expect(other.get(first)!.adjustments.zoom).toBe(2);

    await image(50, 50, 'blue').png().toFile(file('minha.png'));
    const mine = (await other.import([file('minha.png')])).imported[0]!.id;
    await rm(path.join(folder, 'avatar.png'));
    await image(80, 40, 'green').jpeg().toFile(path.join(folder, 'novo.jpg'));
    const second = await other.ensureDefault(folder);
    expect(second).not.toBe(first);
    expect(other.list().map((i) => i.id).sort()).toEqual([mine, second].sort());
    expect(other.get(second)).toMatchObject({ name: 'Meu avatar', width: 80, adjustments: { zoom: 1 } });
    expect((await readdir(path.join(root, 'originals'))).sort()).toEqual([`${mine}.png`, `${second}.jpg`].sort());
    expect(await readdir(path.join(root, 'thumbs'))).not.toContain(`${first}.webp`);
  });

  it('a imagem do projeto é válida', async () => {
    expect(isDefaultImage(await library.ensureDefault(path.join(import.meta.dirname, '../default-image')))).toBe(true);
  });
});

describe('persistência', () => {
  it('mantém a imagem depois de reabrir e de apagar o arquivo original', async () => {
    await image(50, 50, 'red').png().toFile(file('a.png'));
    const id = (await library.import([file('a.png')])).imported[0]!.id;
    await library.rename(id, '  Novo nome  ');
    await library.setFavorite(id, true);
    await library.setAdjustments(id, { ...DEFAULT_ADJUSTMENTS, zoom: 2, flipX: true });
    await rm(file('a.png'));
    const [saved] = (await reopen()).list();
    expect(saved).toMatchObject({ id, name: 'Novo nome', favorite: true, adjustments: { zoom: 2, flipX: true } });
    await expect(library.rename(id, '   ')).rejects.toThrow('Informe um nome');
  });

  it('excluir apaga só as cópias internas', async () => {
    await image(50, 50, 'red').png().toFile(file('a.png'));
    const id = (await library.import([file('a.png')])).imported[0]!.id;
    await library.remove(id);
    expect(await readdir(path.join(root, 'originals'))).toEqual([]);
    expect(await readdir(path.join(root, 'thumbs'))).toEqual([]);
    expect((await readFile(file('a.png'))).length).toBeGreaterThan(0);
    expect((await reopen()).list()).toEqual([]);
  });

  it('recupera o índice corrompido pelo backup e, sem backup, pelas cópias', async () => {
    await image(50, 50, 'red').png().toFile(file('a.png'));
    const id = (await library.import([file('a.png')])).imported[0]!.id;
    await library.rename(id, 'Guardada');
    await library.setFavorite(id, true);
    await writeFile(path.join(root, 'index.json'), '{"version":1,"ima');
    expect((await reopen()).list()[0]).toMatchObject({ id, name: 'Guardada' });
    await writeFile(path.join(root, 'index.json'), 'lixo');
    await writeFile(path.join(root, 'index.json.bak'), 'lixo');
    const recovered = (await reopen()).list();
    expect(recovered).toHaveLength(1);
    expect(recovered[0]!.id).toBe(id);
  });

  it('não entrega caminho para id desconhecido', async () => {
    expect(await library.filePath('../index', 'thumb')).toBeNull();
  });
});
