import { describe, expect, it } from 'vitest';
import type { Adjustments, LibraryImage } from '../storage/types.ts';
import { ASPECTS, DEFAULT_ADJUSTMENTS, FPS_OPTIONS, frameFormat, isFrameFormat, RESOLUTIONS, sanitizeAdjustments, sanitizeSettings } from '../storage/validation.ts';
import { moveCrop } from '../ui/lib/crop.ts';
import { placeImage } from '../ui/lib/geometry.ts';
import { filterImages } from '../ui/lib/library-view.ts';
import { rgbaToNv12 } from '../ui/lib/nv12.ts';

const frame = { width: 1280, height: 720 };
const adjust = (change: Partial<Adjustments>): Adjustments => ({ ...DEFAULT_ADJUSTMENTS, ...change });

describe('enquadramento', () => {
  it('preencher cobre o quadro e ajustar cabe nele', () => {
    expect(placeImage({ width: 1000, height: 1000 }, frame, adjust({})).draw).toEqual({ width: 1280, height: 1280 });
    expect(placeImage({ width: 1000, height: 1000 }, frame, adjust({ mode: 'fit' })).draw).toEqual({ width: 720, height: 720 });
  });

  it('preencher não deixa canto vazio em nenhum ângulo', () => {
    for (let rotation = -180; rotation <= 180; rotation += 7) {
      const { draw, radians } = placeImage({ width: 900, height: 500 }, frame, adjust({ rotation }));
      for (const [x, y] of [[640, 360], [-640, 360], [640, -360], [-640, -360]] as const) {
        const u = x * Math.cos(radians) + y * Math.sin(radians);
        const v = -x * Math.sin(radians) + y * Math.cos(radians);
        expect(Math.abs(u)).toBeLessThanOrEqual(draw.width / 2 + 1e-6);
        expect(Math.abs(v)).toBeLessThanOrEqual(draw.height / 2 + 1e-6);
      }
    }
  });

  it('recorta a área pedida e aplica zoom e posição', () => {
    const p = placeImage({ width: 2000, height: 1000 }, frame, adjust({ mode: 'crop', crop: { x: 0.5, y: 0, width: 0.5, height: 1 }, zoom: 2, offsetX: 0.25 }));
    expect(p.source).toEqual({ x: 1000, y: 0, width: 1000, height: 1000 });
    expect(p.draw).toEqual({ width: 1440, height: 1440 });
    expect(p.center).toEqual({ x: 960, y: 360 });
  });

  it('o recorte nunca sai da imagem nem some', () => {
    const from = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
    expect(moveCrop(from, 'move', 9, -9)).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
    expect(moveCrop(from, 'nw', 9, 9).width).toBeCloseTo(0.02);
    expect(moveCrop(from, 'se', 9, 9)).toMatchObject({ width: 0.8, height: 0.8 });
  });
});

describe('conversão para NV12', () => {
  it('segue o BT.601 em faixa limitada', () => {
    const solid = (rgb: number[]) => {
      const data = new Uint8ClampedArray(4 * 4 * 4);
      for (let i = 0; i < 16; i++) data.set([...rgb, 255], i * 4);
      const out = rgbaToNv12(data, 4, 4);
      return [out[0], out[16], out[17], out.length];
    };
    expect(solid([0, 0, 0])).toEqual([16, 128, 128, 24]);
    expect(solid([255, 255, 255])).toEqual([235, 128, 128, 24]);
    expect(solid([255, 0, 0])).toEqual([82, 90, 240, 24]);
    expect(solid([0, 0, 255])).toEqual([41, 240, 110, 24]);
  });

  it('converte 1080p em tempo compatível com a edição ao vivo', () => {
    const data = new Uint8ClampedArray(1920 * 1080 * 4).fill(120);
    for (let i = 0; i < 5; i++) rgbaToNv12(data, 1920, 1080);
    const start = performance.now();
    for (let i = 0; i < 10; i++) rgbaToNv12(data, 1920, 1080);
    expect((performance.now() - start) / 10).toBeLessThan(33);
  });
});

describe('validação', () => {
  it('todo formato oferecido tem dimensões pares e é aceito', () => {
    for (const aspect of ASPECTS) for (const resolution of RESOLUTIONS) for (const fps of FPS_OPTIONS) {
      const format = frameFormat({ aspect, resolution, fps });
      expect([format.width % 8, format.height % 2]).toEqual([0, 0]);
      expect(isFrameFormat(format)).toBe(true);
    }
    expect(isFrameFormat({ width: 1920, height: 720, fps: 30 })).toBe(false);
    expect(isFrameFormat(null)).toBe(false);
  });

  it('corrige ajustes e configurações inválidos', () => {
    expect(sanitizeAdjustments({ zoom: 99, rotation: NaN, background: 'url(x)', crop: { x: 0.9, width: 0.5 }, mode: 'x' }))
      .toMatchObject({ zoom: 5, rotation: 0, background: '#18181B', mode: 'fill', crop: { x: 0.5, y: 0, width: 0.5, height: 1 } });
    expect(sanitizeSettings({ fps: 25, resolution: 1080 })).toMatchObject({ fps: 30, resolution: 1080, selectedId: null, theme: 'dark' });
    expect(sanitizeSettings('lixo')).toMatchObject({ resolution: 720 });
  });
});

it('pesquisa sem acento, filtra favoritas e ordena por nome ou data', () => {
  const make = (name: string, importedAt: string, favorite = false) => ({ id: name, name, importedAt, favorite }) as LibraryImage;
  const list = [make('Ação 10', '2026-01-03'), make('ação 2', '2026-01-01', true), make('Logo', '2026-01-02')];
  const view = { search: '', onlyFavorites: false, sort: 'name' as const, ascending: true };
  const names = (v: Partial<Parameters<typeof filterImages>[1]>) => filterImages(list, { ...view, ...v }).map((i) => i.name);
  expect(names({})).toEqual(['ação 2', 'Ação 10', 'Logo']);
  expect(names({ search: 'ACAO' })).toEqual(['ação 2', 'Ação 10']);
  expect(names({ onlyFavorites: true })).toEqual(['ação 2']);
  expect(names({ sort: 'date', ascending: false })).toEqual(['Ação 10', 'Logo', 'ação 2']);
});
