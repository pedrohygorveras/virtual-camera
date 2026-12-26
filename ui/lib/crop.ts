import type { CropRect } from '../../storage/types.ts';

const MIN = 0.02;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Move ("move") ou redimensiona (pontos cardeais) o recorte, sem sair da imagem. */
export function moveCrop(from: CropRect, handle: string, dx: number, dy: number): CropRect {
  if (handle === 'move') {
    return { ...from, x: clamp(from.x + dx, 0, 1 - from.width), y: clamp(from.y + dy, 0, 1 - from.height) };
  }
  let left = from.x, top = from.y, right = from.x + from.width, bottom = from.y + from.height;
  if (handle.includes('w')) left = clamp(left + dx, 0, right - MIN);
  if (handle.includes('e')) right = clamp(right + dx, left + MIN, 1);
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - MIN);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + MIN, 1);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
