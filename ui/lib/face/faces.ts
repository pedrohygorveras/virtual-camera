import type { FaceAnalysis } from '../../../storage/types.ts';
import { FACE_VERSION, LANDMARK_COUNT } from '../../../storage/validation.ts';
import { turnRatio } from './rig.ts';

export interface Region { x: number; y: number; width: number; height: number }

/** Acima desta razão entre os lados o rosto está de perfil, e animar distorceria. */
const MAX_TURN = 3.2;

/**
 * A imagem inteira e quatro partes sobrepostas. O detector foi feito para rostos próximos e perde os pequenos, e um
 * segundo rosto ao fundo precisa contar.
 */
export function regions(width: number, height: number): Region[] {
  const list: Region[] = [{ x: 0, y: 0, width, height }];
  const [w, h] = [width * 0.6, height * 0.6];
  for (const y of [0, height - h]) for (const x of [0, width - w]) list.push({ x, y, width: w, height: h });
  return list;
}

function box(face: number[]): Region {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < face.length; i += 3) {
    left = Math.min(left, face[i]!); right = Math.max(right, face[i]!);
    top = Math.min(top, face[i + 1]!); bottom = Math.max(bottom, face[i + 1]!);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Junta o mesmo rosto achado em mais de uma região. Fica o da imagem inteira, que vem primeiro. */
export function mergeFaces(faces: number[][]): number[][] {
  const kept: { face: number[]; area: Region }[] = [];
  for (const face of faces) {
    const a = box(face);
    const repeated = kept.some(({ area: b }) => {
      const shared = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
      return shared > 0.3 * Math.min(a.width * a.height, b.width * b.height);
    });
    if (!repeated) kept.push({ face, area: a });
  }
  return kept.map((k) => k.face);
}

export function summarize(faces: number[][]): FaceAnalysis {
  const face = faces[0];
  const status = !face ? 'none' : faces.length > 1 ? 'multiple' : face.length !== LANDMARK_COUNT * 3 || turnRatio(face) > MAX_TURN ? 'profile' : 'single';
  return { version: FACE_VERSION, status, landmarks: status === 'single' ? face!.map((n) => Math.round(n * 1e5) / 1e5) : [] };
}
