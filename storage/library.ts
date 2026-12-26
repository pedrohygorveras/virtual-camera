import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { JsonFile } from './json-file.ts';
import type { Adjustments, FaceAnalysis, ImageFormat, ImportResult, LibraryImage } from './types.ts';
import { DEFAULT_ADJUSTMENTS, DEFAULT_IMAGE_PREFIX, isDefaultImage, parseFaceAnalysis, sanitizeAdjustments } from './validation.ts';

// Máquinas de 8 GB: sem cache de imagens decodificadas e poucas threads.
sharp.cache(false);
sharp.concurrency(2);

const EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_NAME = 120;
/** Acima disso a interface usa uma cópia reduzida; o arquivo importado é mantido inteiro. */
const MAX_RENDER_SIDE = 3840;
const THUMB_SIDE = 360;

class RejectedFile extends Error {}

export class Library {
  private images: LibraryImage[] = [];
  private readonly index: JsonFile;
  private importing: Promise<unknown> = Promise.resolve();

  constructor(private readonly root: string) {
    this.index = new JsonFile(path.join(root, 'index.json'));
  }

  async load(): Promise<void> {
    await Promise.all(['originals', 'thumbs', 'render', 'faces'].map((d) => mkdir(path.join(this.root, d), { recursive: true })));
    const stored = await this.index.read();
    const list = typeof stored === 'object' && stored !== null && 'images' in stored && Array.isArray(stored.images) ? stored.images : [];
    const files = new Set(await readdir(path.join(this.root, 'originals')));
    this.images = list.map(restoreImage).filter((i): i is LibraryImage => i !== null && files.has(fileName(i)));
    // Arquivo sem registro (índice perdido): volta para a biblioteca em vez de sumir.
    const known = new Set(this.images.map(fileName));
    const orphans = [...files].filter((f) => !known.has(f));
    const before = this.images.length;
    for (const file of orphans) {
      try {
        this.images.push(await this.register(await readFile(path.join(this.root, 'originals', file)), file, path.parse(file).name));
      } catch {
        /* ilegível agora: fica na pasta e será tentado de novo na próxima abertura */
      }
    }
    if (this.images.length > before) await this.save();
  }

  /**
   * Garante na biblioteca a imagem de `folder` (o primeiro JPG ou PNG) e devolve o id dela. Arquivo trocado substitui a
   * padrão anterior e mantém só nome e favorito, porque os ajustes e a confirmação de avatar valiam para a outra imagem.
   */
  async ensureDefault(folder: string): Promise<string> {
    const file = (await readdir(folder)).filter((f) => EXTENSIONS.has(path.extname(f).toLowerCase())).sort()[0];
    if (!file) throw new Error('Nenhuma imagem padrão na pasta.');
    const data = await readImage(path.join(folder, file));
    const id = DEFAULT_IMAGE_PREFIX + sha256(data).slice(0, 16);
    const old = this.images.filter((i) => isDefaultImage(i.id) && i.id !== id);
    if (this.get(id) && old.length === 0) return id;
    if (!this.get(id)) {
      const image = await this.register(data, file, id);
      this.images.push({ ...image, name: old[0]?.name ?? 'Avatar padrão', favorite: old[0]?.favorite ?? false });
    }
    this.images = this.images.filter((i) => !old.includes(i));
    await this.save();
    await Promise.all(old.map((i) => this.deleteFiles(i)));
    return id;
  }

  list(): LibraryImage[] {
    return this.images;
  }

  get(id: string): LibraryImage | undefined {
    return this.images.find((i) => i.id === id);
  }

  /** Caminho do arquivo pedido pela interface. O id é procurado no índice, nunca usado direto como caminho. */
  async filePath(id: string, kind: 'thumb' | 'render'): Promise<string | null> {
    const image = this.get(id);
    if (!image) return null;
    if (kind === 'thumb') return path.join(this.root, 'thumbs', `${id}.webp`);
    if (Math.max(image.width, image.height) <= MAX_RENDER_SIDE) return this.originalPath(image);
    return path.join(this.root, 'render', `${id}.webp`);
  }

  /** Importações simultâneas são enfileiradas para a checagem de duplicados não falhar. */
  import(files: string[], onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
    const task = this.importing.then(() => this.importAll(files, onProgress));
    this.importing = task.catch(() => undefined);
    return task;
  }

  private async importAll(files: string[], onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
    const result: ImportResult = { imported: [], duplicates: [], rejected: [] };
    for (const [position, file] of files.entries()) {
      const base = path.basename(file);
      try {
        const data = await readImage(file);
        const hash = sha256(data);
        const existing = this.images.find((i) => i.hash === hash);
        if (existing) {
          result.duplicates.push({ file: base, existing });
        } else {
          const image = await this.register(data, base, randomUUID());
          this.images.push(image);
          result.imported.push(image);
        }
      } catch (error) {
        result.rejected.push({ file: base, reason: rejectionReason(error) });
      }
      onProgress?.(position + 1, files.length);
    }
    if (result.imported.length > 0) await this.save();
    return result;
  }

  async rename(id: string, name: string): Promise<LibraryImage> {
    const clean = name.trim().slice(0, MAX_NAME);
    if (!clean) throw new Error('Informe um nome para a imagem.');
    return this.update(id, { name: clean });
  }

  setFavorite(id: string, favorite: boolean): Promise<LibraryImage> {
    return this.update(id, { favorite });
  }

  setAdjustments(id: string, adjustments: unknown): Promise<LibraryImage> {
    return this.update(id, { adjustments: sanitizeAdjustments(adjustments) });
  }

  setAvatar(id: string, avatar: boolean): Promise<LibraryImage> {
    return this.update(id, { avatar });
  }

  /** Detecção já feita, ou `null` se a imagem ainda precisa ser analisada. */
  async getFace(id: string): Promise<FaceAnalysis | null> {
    try {
      return parseFaceAnalysis(JSON.parse(await readFile(this.facePath(this.require(id)), 'utf8')));
    } catch {
      return null;
    }
  }

  /** Fica fora do índice, que é regravado a cada ajuste. */
  async saveFace(id: string, value: unknown): Promise<void> {
    const face = parseFaceAnalysis(value);
    if (!face) throw new TypeError('Análise de rosto inválida.');
    await writeFile(this.facePath(this.require(id)), JSON.stringify(face));
  }

  async remove(id: string): Promise<void> {
    const image = this.require(id);
    if (isDefaultImage(id)) throw new Error('A imagem padrão não pode ser excluída.');
    this.images = this.images.filter((i) => i.id !== id);
    await this.save();
    await this.deleteFiles(image);
  }

  private async deleteFiles(image: LibraryImage): Promise<void> {
    await Promise.all([
      this.originalPath(image),
      this.facePath(image),
      path.join(this.root, 'thumbs', `${image.id}.webp`),
      path.join(this.root, 'render', `${image.id}.webp`),
    ].map((file) => rm(file, { force: true })));
  }

  flush(): Promise<void> {
    return this.index.flush();
  }

  private async update(id: string, change: Partial<LibraryImage>): Promise<LibraryImage> {
    const image = Object.assign(this.require(id), change);
    await this.save();
    return image;
  }

  private require(id: string): LibraryImage {
    const image = this.get(id);
    if (!image) throw new Error('Imagem não encontrada na biblioteca.');
    return image;
  }

  private originalPath(image: LibraryImage): string {
    return path.join(this.root, 'originals', fileName(image));
  }

  private facePath(image: LibraryImage): string {
    return path.join(this.root, 'faces', `${image.id}.json`);
  }

  private save(): Promise<void> {
    return this.index.write({ version: 1, images: this.images });
  }

  private async register(data: Buffer, file: string, id: string): Promise<LibraryImage> {
    const { format, width, height } = await inspect(data);
    const options = { failOn: 'error' as const };
    // Gerar a miniatura decodifica o arquivo inteiro: é aqui que imagem corrompida é barrada.
    const thumb = await sharp(data, options).rotate().resize(THUMB_SIDE, THUMB_SIDE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    const image: LibraryImage = {
      id,
      name: path.parse(file).name.slice(0, MAX_NAME) || 'Imagem',
      format,
      width,
      height,
      bytes: data.length,
      importedAt: new Date().toISOString(),
      favorite: false,
      hash: sha256(data),
      avatar: false,
      adjustments: structuredClone(DEFAULT_ADJUSTMENTS) as Adjustments,
    };
    if (Math.max(width, height) > MAX_RENDER_SIDE) {
      await sharp(data, options).rotate().resize(MAX_RENDER_SIDE, MAX_RENDER_SIDE, { fit: 'inside' }).webp({ quality: 92 }).toFile(path.join(this.root, 'render', `${id}.webp`));
    }
    await writeFile(path.join(this.root, 'thumbs', `${id}.webp`), thumb);
    await writeFile(this.originalPath(image), data);
    return image;
  }
}

function fileName(image: LibraryImage): string {
  return `${image.id}.${image.format === 'jpeg' ? 'jpg' : 'png'}`;
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

async function readImage(file: string): Promise<Buffer> {
  if (!EXTENSIONS.has(path.extname(file).toLowerCase())) throw new RejectedFile('Formato não aceito. Use JPG, JPEG ou PNG.');
  const info = await stat(file);
  if (!info.isFile()) throw new RejectedFile('Não é um arquivo de imagem.');
  if (info.size > MAX_BYTES) throw new RejectedFile('Arquivo maior que 200 MB.');
  return readFile(file);
}

async function inspect(data: Buffer): Promise<{ format: ImageFormat; width: number; height: number }> {
  const meta = await sharp(data, { failOn: 'error' }).metadata();
  // O conteúdo decide, não a extensão: um GIF renomeado para .png é recusado.
  if (meta.format !== 'jpeg' && meta.format !== 'png') throw new RejectedFile('O conteúdo não é JPG nem PNG.');
  const sideways = (meta.orientation ?? 1) >= 5; // foto gravada deitada, com a rotação no EXIF
  return { format: meta.format, width: sideways ? meta.height : meta.width, height: sideways ? meta.width : meta.height };
}

function rejectionReason(error: unknown): string {
  if (error instanceof RejectedFile) return error.message;
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (code === 'ENOENT') return 'Arquivo não encontrado.';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return 'Sem acesso ao arquivo.';
  if (code === 'ENOSPC') return 'Não há espaço em disco.';
  if (error instanceof Error && /pixel limit/i.test(error.message)) return 'Imagem com resolução grande demais.';
  return 'Arquivo inválido ou corrompido.';
}

function restoreImage(value: unknown): LibraryImage | null {
  const v = value as Partial<LibraryImage> | null;
  if (!v || typeof v.id !== 'string' || !/^[\w-]+$/.test(v.id) || (v.format !== 'jpeg' && v.format !== 'png')) return null;
  return {
    id: v.id,
    name: typeof v.name === 'string' && v.name ? v.name : 'Imagem',
    format: v.format,
    width: Number(v.width) || 0,
    height: Number(v.height) || 0,
    bytes: Number(v.bytes) || 0,
    importedAt: typeof v.importedAt === 'string' ? v.importedAt : new Date(0).toISOString(),
    favorite: v.favorite === true,
    hash: typeof v.hash === 'string' ? v.hash : '',
    avatar: v.avatar === true,
    adjustments: sanitizeAdjustments(v.adjustments),
  };
}
