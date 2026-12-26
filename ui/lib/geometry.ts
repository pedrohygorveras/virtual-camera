import type { Adjustments } from '../../storage/types.ts';

export interface Size { width: number; height: number }
export interface Placement {
  source: { x: number; y: number; width: number; height: number };
  /** Tamanho desenhado, centrado em `center`. */
  draw: Size;
  center: { x: number; y: number };
  radians: number;
}

/** Calcula onde a imagem entra no quadro. A rotação já conta: "preencher" nunca deixa canto vazio com zoom 1. */
export function placeImage(image: Size, frame: Size, a: Adjustments): Placement {
  const source = a.mode === 'crop'
    ? { x: a.crop.x * image.width, y: a.crop.y * image.height, width: a.crop.width * image.width, height: a.crop.height * image.height }
    : { x: 0, y: 0, width: image.width, height: image.height };
  const radians = (a.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const { width: w, height: h } = source;
  const base = a.mode === 'fill'
    ? Math.max((frame.width * cos + frame.height * sin) / w, (frame.width * sin + frame.height * cos) / h)
    : Math.min(frame.width / (w * cos + h * sin), frame.height / (w * sin + h * cos));
  const scale = base * a.zoom;
  return {
    source,
    draw: { width: w * scale, height: h * scale },
    center: { x: frame.width * (0.5 + a.offsetX), y: frame.height * (0.5 + a.offsetY) },
    radians,
  };
}
