import type { Size } from '../geometry.ts';

/** Índices da malha de 478 pontos do MediaPipe. "Direita" é a do personagem, à esquerda na imagem. */
const EYES = [
  { corners: [33, 133], upper: [246, 161, 160, 159, 158, 157, 173], lower: [7, 163, 144, 145, 153, 154, 155], brow: [46, 53, 52, 65, 55], iris: 468, irisEdge: [469, 471] },
  { corners: [362, 263], upper: [398, 384, 385, 386, 387, 388, 466], lower: [382, 381, 380, 374, 373, 390, 249], brow: [285, 295, 282, 283, 276], iris: 473, irisEdge: [474, 476] },
] as const;
const SIDES = [234, 454] as const;
const TOP = 10, CHIN = 152;

/** Grade das texturas de relevo e expressão, e quanto ela cobre em larguras de rosto a partir do centro. */
export const FIELD_SIZE = 128;
export const FIELD_REACH = 1.6;
export const CURVE_SIZE = 64;
/** A curva da pálpebra cobre um pouco além dos cantos do olho. */
export const CURVE_REACH = 0.7;

export interface EyeRig {
  center: [number, number];
  /** Eixo do olho no referencial do rosto, com o comprimento da largura do olho. */
  axis: [number, number];
  /** Posição e raio da íris, em larguras de olho. */
  iris: [number, number, number];
}

/** Tudo o que o shader precisa saber do rosto. Medidas em larguras de rosto, com origem no centro do rosto. */
export interface FaceRig {
  /** Centro em pixels da imagem, eixos do rosto na imagem e largura em pixels. */
  origin: [number, number];
  right: [number, number];
  width: number;
  /** Elipse que contém cabeça e cabelo: centro y, raio x, raio y. */
  head: [number, number, number];
  chin: number;
  eyes: [EyeRig, EyeRig];
  /** RGBA: relevo, sobrancelha erguida (y), franzida (x, y). */
  relief: Float32Array;
  /** RGBA: sorriso (x, y), dois canais livres. */
  mouth: Float32Array;
  /** Uma linha por olho, RGBA: âncora de cima, pálpebra de cima, pálpebra de baixo, curso do fechamento. */
  curves: Float32Array;
}

interface Point { x: number; y: number; z: number }
interface Control { at: Point; dx: number; dy: number }

/** Razão entre os lados do rosto: acima de 1 está virado. Usada para recusar perfil. */
export function turnRatio(landmarks: ArrayLike<number>): number {
  const x = (i: number) => landmarks[i * 3]!;
  const left = Math.abs(x(1) - x(SIDES[0]));
  const right = Math.abs(x(SIDES[1]) - x(1));
  return Math.max(left, right) / Math.max(1e-6, Math.min(left, right));
}

/** Prepara o rosto uma única vez por imagem; durante a animação só a pose muda. */
export function buildRig(landmarks: ArrayLike<number>, image: Size): FaceRig {
  const pixel = (i: number) => ({ x: landmarks[i * 3]! * image.width, y: landmarks[i * 3 + 1]! * image.height, z: landmarks[i * 3 + 2]! * image.width });
  const [a, b] = [pixel(SIDES[0]), pixel(SIDES[1])];
  const [eyeA, eyeB] = [pixel(33), pixel(263)];
  const angle = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
  const right: [number, number] = [Math.cos(angle), Math.sin(angle)];
  const width = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const [top, chinPixel] = [pixel(TOP), pixel(CHIN)];
  const origin: [number, number] = [(a.x + b.x + top.x + chinPixel.x) / 4, (top.y + chinPixel.y) / 2];
  const axisDepth = (a.z + b.z) / 2; // as laterais do rosto ficam no eixo em que a cabeça gira
  const point = (i: number): Point => {
    const p = pixel(i);
    const x = p.x - origin[0], y = p.y - origin[1];
    return { x: (x * right[0] + y * right[1]) / width, y: (-x * right[1] + y * right[0]) / width, z: (axisDepth - p.z) / width };
  };

  const chin = point(CHIN).y;
  const half = (chin - point(TOP).y) / 2;
  // O cabelo passa da testa, onde a malha termina: por isso a elipse sobe e é mais larga que o rosto.
  const head: [number, number, number] = [-0.3 * half, 0.8, 1.62 * half];

  const eyes = EYES.map((e) => eyeRig(point(e.corners[0]), point(e.corners[1]), point(e.iris), e.irisEdge.map(point))) as [EyeRig, EyeRig];
  const curves = new Float32Array(CURVE_SIZE * 2 * 4);
  EYES.forEach((e, i) => fillCurves(curves, i, eyes[i]!, e.upper.map(point), e.lower.map(point), e.brow.map(point)));

  const all = Array.from({ length: 468 }, (_, i) => point(i));
  return { origin, right, width, head, chin, eyes, curves, relief: reliefField(all, head), mouth: mouthField(all) };
}

function eyeRig(start: Point, end: Point, iris: Point, edge: Point[]): EyeRig {
  const center: [number, number] = [(start.x + end.x) / 2, (start.y + end.y) / 2];
  const axis: [number, number] = [end.x - start.x, end.y - start.y];
  const local = toEye({ center, axis, iris: [0, 0, 0] }, iris);
  const radius = Math.hypot(edge[0]!.x - edge[1]!.x, edge[0]!.y - edge[1]!.y) / 2 / Math.hypot(...axis);
  return { center, axis, iris: [local.x, local.y, radius] };
}

function toEye(eye: EyeRig, p: { x: number; y: number }): { x: number; y: number } {
  const [ax, ay] = eye.axis;
  const length = ax * ax + ay * ay;
  const x = p.x - eye.center[0], y = p.y - eye.center[1];
  return { x: (x * ax + y * ay) / length, y: (-x * ay + y * ax) / length };
}

function fillCurves(out: Float32Array, row: number, eye: EyeRig, upper: Point[], lower: Point[], brow: Point[]): void {
  const corner = { x: 0.5, y: 0 };
  const line = (points: Point[]) => [{ x: -corner.x, y: 0 }, ...points.map((p) => toEye(eye, p)), corner];
  const lids = [line(upper), line(lower)] as const;
  const browLine = brow.map((p) => toEye(eye, p)).sort((p, q) => p.x - q.x);
  const at = (i: number) => ((i + 0.5) / CURVE_SIZE * 2 - 1) * CURVE_REACH;
  const opening = Array.from({ length: CURVE_SIZE }, (_, i) => Math.max(0, curveAt(lids[1], at(i)) - curveAt(lids[0], at(i))));
  // O fechamento some aos poucos depois dos cantos: os cílios passam deles e formariam um bico se parassem de repente.
  const travel = opening.map((own, i) => {
    let sum = 0, total = 0;
    opening.forEach((value, k) => { const w = Math.exp(-(((at(i) - at(k)) / 0.1) ** 2)); sum += w * value; total += w; });
    return Math.max(own, sum / total);
  });
  for (let i = 0; i < CURVE_SIZE; i++) {
    const x = at(i);
    const up = curveAt(lids[0], x);
    const low = Math.max(up, curveAt(lids[1], x));
    // A pele que estica fica entre a pálpebra e a sobrancelha, sem arrastar os pelos dela.
    const room = Math.min(0.55, Math.max(0.12, (up - curveAt(browLine, x)) * 0.8));
    out.set([up - room, up, low, travel[i]!], (row * CURVE_SIZE + i) * 4);
  }
}

/** Interpolação monotônica de Hermite: passa pelos pontos sem criar ondas entre eles. */
export function curveAt(points: { x: number; y: number }[], x: number): number {
  const last = points.length - 1;
  if (x <= points[0]!.x) return points[0]!.y;
  if (x >= points[last]!.x) return points[last]!.y;
  let i = 0;
  while (i < last - 1 && x > points[i + 1]!.x) i++;
  const slope = (k: number) => (points[k + 1]!.y - points[k]!.y) / Math.max(1e-6, points[k + 1]!.x - points[k]!.x);
  const tangent = (k: number) => {
    if (k === 0) return slope(0);
    if (k === last) return slope(last - 1);
    const [s, t] = [slope(k - 1), slope(k)];
    return s * t <= 0 ? 0 : (2 * s * t) / (s + t);
  };
  const [p, q] = [points[i]!, points[i + 1]!];
  const h = Math.max(1e-6, q.x - p.x);
  const t = (x - p.x) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p.y + (t3 - 2 * t2 + t) * h * tangent(i) + (3 * t2 - 2 * t3) * q.y + (t3 - t2) * h * tangent(i + 1);
}

function forEachCell(visit: (x: number, y: number, offset: number) => void): void {
  for (let row = 0; row < FIELD_SIZE; row++) for (let column = 0; column < FIELD_SIZE; column++) {
    const at = (n: number) => ((n + 0.5) / FIELD_SIZE * 2 - 1) * FIELD_REACH;
    visit(at(column), at(row), (row * FIELD_SIZE + column) * 4);
  }
}

/** Média dos controles próximos, que some longe deles. */
function blend(controls: Control[], x: number, y: number, sigma: number, floor: number): [number, number] {
  let sum = floor, dx = 0, dy = 0;
  for (const c of controls) {
    const weight = Math.exp(-((x - c.at.x) ** 2 + (y - c.at.y) ** 2) / (2 * sigma * sigma));
    sum += weight;
    dx += weight * c.dx;
    dy += weight * c.dy;
  }
  return [dx / sum, dy / sum];
}

const still = (points: Point[], indices: readonly number[]): Control[] => indices.map((i) => ({ at: points[i]!, dx: 0, dy: 0 }));

function reliefField(points: Point[], [headY, headX, headRadius]: FaceRig['head']): Float32Array {
  const out = new Float32Array(FIELD_SIZE * FIELD_SIZE * 4);
  const lids = still(points, [159, 158, 160, 161, 157, 386, 385, 387, 388, 384, 145, 374, 33, 133, 263, 362, 6, 168]);
  const brow = (indices: readonly number[], dx: number, dy: number): Control[] => indices.map((i) => ({ at: points[i]!, dx, dy }));
  const raise = [
    ...brow([70, 63, 105, 66, 107, 46, 53, 52, 65, 55, 300, 293, 334, 296, 336, 276, 283, 282, 295, 285], 0, -0.052),
    ...brow([104, 69, 108, 333, 299, 337, 9], 0, -0.03), ...lids,
  ];
  const furrow = [
    ...brow([107, 55], 0.03, 0.026), ...brow([336, 285], -0.03, 0.026),
    ...brow([66, 65], 0.02, 0.02), ...brow([296, 295], -0.02, 0.02),
    ...brow([105, 52], 0.008, 0.01), ...brow([334, 282], -0.008, 0.01),
    ...brow([9, 8], 0, 0.012), ...still(points, [70, 63, 46, 53, 300, 293, 276, 283, 10, 151]), ...lids,
  ];
  const relief = points.map((at) => ({ at, dx: at.z, dy: 0 }));
  forEachCell((x, y, offset) => {
    const radius = (x / headX) ** 2 + ((y - headY) / headRadius) ** 2;
    const skull = 0.5 * Math.sqrt(Math.max(0, 1 - radius)); // cabelo e orelhas, fora da malha
    let sum = 0.6, depth = 0.6 * skull;
    for (const { at } of relief) {
      const distance = (x - at.x) ** 2 + (y - at.y) ** 2;
      if (distance > 0.05) continue;
      const weight = Math.exp(-distance / 0.0055);
      sum += weight;
      depth += weight * at.z;
    }
    out[offset] = depth / sum;
    out[offset + 1] = blend(raise, x, y, 0.065, 0.12)[1];
    out.set(blend(furrow, x, y, 0.06, 0.12), offset + 2);
  });
  return out;
}

function mouthField(points: Point[]): Float32Array {
  const out = new Float32Array(FIELD_SIZE * FIELD_SIZE * 4);
  const pair = (left: number, right: number, dx: number, dy: number): Control[] => [{ at: points[left]!, dx: -dx, dy }, { at: points[right]!, dx, dy }];
  const smile = [
    ...pair(61, 291, 0.036, -0.045), ...pair(78, 308, 0.032, -0.038), ...pair(185, 409, 0.028, -0.034), ...pair(146, 375, 0.026, -0.03),
    ...pair(40, 270, 0.018, -0.016), ...pair(91, 321, 0.016, -0.012), ...pair(39, 269, 0.01, -0.004), ...pair(181, 405, 0.008, -0.001),
    ...pair(37, 267, 0.004, 0.003), ...pair(84, 314, 0.003, 0.004),
    ...pair(57, 287, 0.032, -0.042), ...pair(186, 410, 0.028, -0.036), ...pair(43, 273, 0.02, -0.022),
    ...pair(205, 425, 0.014, -0.028), ...pair(50, 280, 0.008, -0.018), ...pair(207, 427, 0.018, -0.022),
    ...still(points, [0, 17, 13, 14, 1, 2, 4, 98, 327, 152, 200, 145, 374, 153, 380, 144, 373, 132, 361, 172, 397]),
  ];
  forEachCell((x, y, offset) => out.set(blend(smile, x, y, 0.06, 0.1), offset));
  return out;
}
