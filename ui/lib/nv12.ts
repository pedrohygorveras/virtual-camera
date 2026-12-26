/** RGBA para NV12 (BT.601, faixa limitada), o formato que a câmera entrega. Largura e altura pares. */
export function rgbaToNv12(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array((width * height * 3) / 2);
  const pixels = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height); // 0xAABBGGRR em little-endian
  let chroma = width * height;
  for (let y = 0; y < height; y += 2) {
    let top = y * width;
    let bottom = top + width;
    for (let x = 0; x < width; x += 2) {
      // Desenrolado de propósito: em 1080p este bloco roda 500 mil vezes por quadro.
      const p0 = pixels[top]!, p1 = pixels[top + 1]!, p2 = pixels[bottom]!, p3 = pixels[bottom + 1]!;
      const r0 = p0 & 255, g0 = (p0 >> 8) & 255, b0 = (p0 >> 16) & 255;
      const r1 = p1 & 255, g1 = (p1 >> 8) & 255, b1 = (p1 >> 16) & 255;
      const r2 = p2 & 255, g2 = (p2 >> 8) & 255, b2 = (p2 >> 16) & 255;
      const r3 = p3 & 255, g3 = (p3 >> 8) & 255, b3 = (p3 >> 16) & 255;
      out[top] = (66 * r0 + 129 * g0 + 25 * b0 + 4224) >> 8;
      out[top + 1] = (66 * r1 + 129 * g1 + 25 * b1 + 4224) >> 8;
      out[bottom] = (66 * r2 + 129 * g2 + 25 * b2 + 4224) >> 8;
      out[bottom + 1] = (66 * r3 + 129 * g3 + 25 * b3 + 4224) >> 8;
      const r = r0 + r1 + r2 + r3, g = g0 + g1 + g2 + g3, b = b0 + b1 + b2 + b3;
      out[chroma++] = (-38 * r - 74 * g + 112 * b + 131584) >> 10;
      out[chroma++] = (112 * r - 94 * g - 18 * b + 131584) >> 10;
      top += 2;
      bottom += 2;
    }
  }
  return out;
}
