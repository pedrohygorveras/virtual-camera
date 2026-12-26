import type { Adjustments, AnimationMode, AnimationSettings, Aspect, FaceAnalysis, FaceStatus, Fps, FrameFormat, Resolution, Settings } from './types.ts';

export const RESOLUTIONS: readonly Resolution[] = [480, 720, 1080];
export const ASPECTS: readonly Aspect[] = ['16:9', '4:3', '1:1'];
export const FPS_OPTIONS: readonly Fps[] = [15, 24, 30, 60];

/** Modos de versões antigas que não existem mais viram o padrão ao ler as configurações. */
export const ANIMATION_MODES: readonly AnimationMode[] = ['natural', 'attentive', 'thinking', 'positive'];
export const ANIMATION_LIMITS = { intensity: [0, 150], frequency: [50, 200], speed: [50, 150], blinkInterval: [3, 30], blinkSpeed: [50, 150] } as const;
export const DEFAULT_ANIMATION: Readonly<AnimationSettings> = { enabled: false, mode: 'natural', intensity: 100, frequency: 100, speed: 100, blinkInterval: 9, blinkSpeed: 100 };

type AnimationControl = keyof typeof ANIMATION_LIMITS;
/** Na tela os controles vão de 0 a 100, com o padrão em 50. Por dentro cada lado cobre a sua parte da faixa real. */
export function toScale(key: AnimationControl, value: number): number {
  const [min, max] = ANIMATION_LIMITS[key], middle = DEFAULT_ANIMATION[key];
  return value <= middle ? (50 * (value - min)) / (middle - min) : 50 + (50 * (value - middle)) / (max - middle);
}
export function fromScale(key: AnimationControl, shown: number): number {
  const [min, max] = ANIMATION_LIMITS[key], middle = DEFAULT_ANIMATION[key];
  return shown <= 50 ? min + ((middle - min) * shown) / 50 : middle + ((max - middle) * (shown - 50)) / 50;
}

/** Mudou o modelo ou a regra de detecção: aumente, e as imagens são analisadas de novo. */
export const FACE_VERSION = 1;
export const LANDMARK_COUNT = 478;

/** A imagem padrão leva parte do hash no id: trocar o arquivo renova miniatura, cache e detecção de rosto. */
export const DEFAULT_IMAGE_PREFIX = 'default-';
/** Imagem que vem com o aplicativo e não pode ser excluída. */
export const isDefaultImage = (id: string): boolean => id.startsWith(DEFAULT_IMAGE_PREFIX);

export const DEFAULT_ADJUSTMENTS: Readonly<Adjustments> = {
  mode: 'fill',
  crop: { x: 0, y: 0, width: 1, height: 1 },
  zoom: 1,
  rotation: 0,
  flipX: false,
  flipY: false,
  offsetX: 0,
  offsetY: 0,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  background: '#18181B',
};

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  selectedId: null,
  sort: 'date',
  ascending: false,
  resolution: 720,
  aspect: '16:9',
  fps: 30,
  theme: 'dark',
  animation: DEFAULT_ANIMATION,
};

const WIDTHS: Record<Aspect, Record<Resolution, number>> = {
  // 848 no lugar de 854: larguras que não são múltiplas de 8 falham em alguns programas.
  '16:9': { 480: 848, 720: 1280, 1080: 1920 },
  '4:3': { 480: 640, 720: 960, 1080: 1440 },
  '1:1': { 480: 480, 720: 720, 1080: 1080 },
};

export function frameFormat({ aspect, resolution, fps }: Pick<Settings, 'aspect' | 'resolution' | 'fps'>): FrameFormat {
  return { width: WIDTHS[aspect][resolution], height: resolution, fps };
}

export function isFrameFormat(value: unknown): value is FrameFormat {
  const format = asRecord(value);
  return FPS_OPTIONS.includes(format.fps as Fps) && ASPECTS.some((aspect) =>
    RESOLUTIONS.some((r) => WIDTHS[aspect][r] === format.width && r === format.height));
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function number(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function oneOf<T>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

/** Aceita qualquer entrada (IPC ou arquivo em disco) e devolve ajustes sempre válidos. */
export function sanitizeAdjustments(value: unknown): Adjustments {
  const input = asRecord(value);
  const crop = asRecord(input.crop);
  const d = DEFAULT_ADJUSTMENTS;
  const width = number(crop.width, 0.02, 1, 1);
  const height = number(crop.height, 0.02, 1, 1);
  return {
    mode: oneOf(input.mode, ['fill', 'fit', 'crop'] as const, d.mode),
    crop: { x: number(crop.x, 0, 1 - width, 0), y: number(crop.y, 0, 1 - height, 0), width, height },
    zoom: number(input.zoom, 0.1, 5, d.zoom),
    rotation: number(input.rotation, -180, 180, d.rotation),
    flipX: input.flipX === true,
    flipY: input.flipY === true,
    offsetX: number(input.offsetX, -2, 2, d.offsetX),
    offsetY: number(input.offsetY, -2, 2, d.offsetY),
    brightness: number(input.brightness, 0, 200, d.brightness),
    contrast: number(input.contrast, 0, 200, d.contrast),
    saturation: number(input.saturation, 0, 200, d.saturation),
    background: typeof input.background === 'string' && /^#[0-9a-f]{6}$/i.test(input.background) ? input.background : d.background,
  };
}

export function sanitizeSettings(value: unknown): Settings {
  const input = asRecord(value);
  const d = DEFAULT_SETTINGS;
  return {
    selectedId: typeof input.selectedId === 'string' ? input.selectedId : null,
    sort: oneOf(input.sort, ['date', 'name'] as const, d.sort),
    ascending: input.ascending === true,
    resolution: oneOf(input.resolution, RESOLUTIONS, d.resolution),
    aspect: oneOf(input.aspect, ASPECTS, d.aspect),
    fps: oneOf(input.fps, FPS_OPTIONS, d.fps),
    theme: oneOf(input.theme, ['dark', 'light'] as const, d.theme),
    animation: sanitizeAnimation(input.animation),
  };
}

function sanitizeAnimation(value: unknown): AnimationSettings {
  const input = asRecord(value);
  const d = DEFAULT_ANIMATION;
  const limited = (key: keyof typeof ANIMATION_LIMITS) => number(input[key], ANIMATION_LIMITS[key][0], ANIMATION_LIMITS[key][1], d[key]);
  return {
    enabled: input.enabled === true,
    mode: oneOf(input.mode, ANIMATION_MODES, d.mode),
    intensity: limited('intensity'),
    frequency: limited('frequency'),
    speed: limited('speed'),
    blinkInterval: limited('blinkInterval'),
    blinkSpeed: limited('blinkSpeed'),
  };
}

/** `null` quando o conteúdo é inválido ou de outra versão: a imagem é analisada de novo. */
export function parseFaceAnalysis(value: unknown): FaceAnalysis | null {
  const input = asRecord(value);
  const status = oneOf<FaceStatus | null>(input.status, ['single', 'none', 'multiple', 'profile'], null);
  if (input.version !== FACE_VERSION || !status) return null;
  if (status !== 'single') return { version: FACE_VERSION, status, landmarks: [] };
  const points = input.landmarks;
  if (!Array.isArray(points) || points.length !== LANDMARK_COUNT * 3) return null;
  if (!points.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 4)) return null;
  return { version: FACE_VERSION, status, landmarks: points as number[] };
}
