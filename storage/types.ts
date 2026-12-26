export type FitMode = 'fill' | 'fit' | 'crop';
export type ImageFormat = 'jpeg' | 'png';

/** Recorte em frações da imagem original (0 a 1). */
export interface CropRect { x: number; y: number; width: number; height: number }

export interface Adjustments {
  mode: FitMode;
  crop: CropRect;
  zoom: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  /** Deslocamento em frações da largura e da altura do quadro. */
  offsetX: number;
  offsetY: number;
  brightness: number;
  contrast: number;
  saturation: number;
  background: string;
}

export interface LibraryImage {
  id: string;
  name: string;
  format: ImageFormat;
  width: number;
  height: number;
  bytes: number;
  importedAt: string;
  favorite: boolean;
  hash: string;
  /** O usuário confirmou que é avatar ou personagem. Sem isso a animação facial não liga. */
  avatar: boolean;
  adjustments: Adjustments;
}

export interface ImportResult {
  imported: LibraryImage[];
  duplicates: { file: string; existing: LibraryImage }[];
  rejected: { file: string; reason: string }[];
}

/** `profile`: um rosto só, mas virado demais para animar sem distorcer. */
export type FaceStatus = 'single' | 'none' | 'multiple' | 'profile';

/** Resultado guardado da detecção. `landmarks` traz x, y, z de cada ponto e só vem preenchido com um rosto utilizável. */
export interface FaceAnalysis { version: number; status: FaceStatus; landmarks: number[] }

export type AnimationMode =
  | 'relaxed' | 'attentive' | 'agreeing' | 'reading' | 'thinking'
  | 'smiling' | 'focused' | 'posture' | 'interested' | 'natural';

export interface AnimationSettings {
  enabled: boolean;
  mode: AnimationMode;
  /** Porcentagem do padrão, como `frequency`, `speed` e `blinkSpeed`. */
  intensity: number;
  frequency: number;
  speed: number;
  /** Intervalo médio entre piscadas, em segundos. */
  blinkInterval: number;
  blinkSpeed: number;
}

export type Resolution = 480 | 720 | 1080;
export type Aspect = '16:9' | '4:3' | '1:1';
export type Fps = 15 | 24 | 30 | 60;
export type SortKey = 'date' | 'name';
export type Theme = 'dark' | 'light';

export interface Settings {
  selectedId: string | null;
  sort: SortKey;
  ascending: boolean;
  resolution: Resolution;
  aspect: Aspect;
  fps: Fps;
  theme: Theme;
  animation: AnimationSettings;
}

export interface FrameFormat { width: number; height: number; fps: Fps }

export type CameraState =
  | { status: 'stopped' }
  | { status: 'starting' }
  | { status: 'live'; format: FrameFormat }
  | { status: 'error'; message: string; action?: 'privacy' };
