import type { Adjustments } from '../../storage/types.ts';
import { FaceStage, type SceneAnimation } from './face/face-stage.ts';
import { placeImage, type Size } from './geometry.ts';
import { rgbaToNv12 } from './nv12.ts';

export interface Scene { imageUrl: string | null; adjustments: Adjustments | null; frame: Size; animation: SceneAnimation | null }
export type WorkerInput =
  | { type: 'scene'; scene: Scene }
  | { type: 'live'; value: boolean }
  | { type: 'capture'; id: number }
  | { type: 'visible'; value: boolean }
  | { type: 'sent' };
export type WorkerOutput =
  | { type: 'preview'; bitmap: ImageBitmap; imageUrl: string | null }
  | { type: 'frame'; nv12: ArrayBuffer }
  | { type: 'captured'; id: number; nv12: ArrayBuffer; frame: Size }
  | { type: 'image-error'; imageUrl: string }
  | { type: 'animation-error' };

/** Mais que isso não deixa o movimento de um rosto mais natural, só gasta mais. */
const MAX_ANIMATION_FPS = 30;
/** Na animação, esperar cada confirmação perderia quadros; dois mantêm o ritmo sem acumular atraso. */
const MAX_IN_FLIGHT = 2;
const NEUTRAL = '#1E1E22';
const scope = self as unknown as { postMessage(message: WorkerOutput, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<WorkerInput>) => void) | null };

const canvas = new OffscreenCanvas(1280, 720);
const context = canvas.getContext('2d', { alpha: false })!;
let scene: Scene = { imageUrl: null, adjustments: null, frame: { width: 1280, height: 720 }, animation: null };
let loaded: { url: string; bitmap: ImageBitmap } | null = null;
let live = false;
let inFlight = 0; // quadros a caminho da câmera. Imagem parada: um por vez, e os intermediários são pulados
let stale = false;
let dirty = false;
let working = false;
const captures: number[] = [];
let stage: FaceStage | null = null;
let animationFailed = false; // só tenta de novo quando a imagem muda ou o usuário liga outra vez
let visible = true;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastTick = 0;
let nextTick = 0;
let wakeAt = 0;
let lateness = 0; // atraso médio dos temporizadores, em ms

function draw(): void {
  const { frame, adjustments } = scene;
  if (canvas.width !== frame.width || canvas.height !== frame.height) {
    canvas.width = frame.width;
    canvas.height = frame.height;
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.filter = 'none';
  if (!loaded || !adjustments) {
    context.fillStyle = NEUTRAL;
    context.fillRect(0, 0, frame.width, frame.height);
    return;
  }
  context.fillStyle = adjustments.background;
  context.fillRect(0, 0, frame.width, frame.height);
  const { source, draw: size, center, radians } = placeImage(loaded.bitmap, frame, adjustments);
  const { brightness, contrast, saturation } = adjustments;
  if (brightness !== 100 || contrast !== 100 || saturation !== 100) {
    context.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
  }
  context.imageSmoothingQuality = 'high';
  context.translate(center.x, center.y);
  context.rotate(radians);
  context.scale(adjustments.flipX ? -1 : 1, adjustments.flipY ? -1 : 1);
  context.drawImage(loaded.bitmap, source.x, source.y, source.width, source.height, -size.width / 2, -size.height / 2, size.width, size.height);
}

function toNv12(): ArrayBuffer {
  const { width, height } = canvas;
  return rgbaToNv12(context.getImageData(0, 0, width, height).data, width, height).buffer;
}

async function loadImage(url: string | null): Promise<void> {
  if (url === (loaded?.url ?? null)) return;
  if (!url) {
    loaded?.bitmap.close();
    loaded = null;
    return;
  }
  // A imagem anterior continua no ar até a nova estar pronta.
  let next: typeof loaded = null;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    next = { url, bitmap: await createImageBitmap(await response.blob()) };
  } catch {
    scope.postMessage({ type: 'image-error', imageUrl: url });
  }
  loaded?.bitmap.close();
  loaded = next;
}

function dropStage(): void {
  clearTimeout(timer);
  timer = undefined;
  stage?.dispose();
  stage = null;
}

/** A animação nunca derruba a transmissão: qualquer falha volta para a imagem parada, que não usa WebGL. */
function failAnimation(error: unknown): void {
  console.warn('Animação interrompida:', error);
  animationFailed = true;
  dropStage();
  dirty = true;
  scope.postMessage({ type: 'animation-error' });
  void work();
}

/** Cria, atualiza ou encerra a animação conforme a cena. Devolve se ela é quem desenha agora. */
function syncStage(): boolean {
  const { animation, adjustments, imageUrl } = scene;
  if (stage && (!loaded || stage.url !== loaded.url || !adjustments)) dropStage();
  if (animation && adjustments && loaded && loaded.url === imageUrl && !animationFailed) {
    try {
      if (stage) stage.configure(animation.settings);
      else stage = new FaceStage(loaded.url, loaded.bitmap, animation);
    } catch (error) {
      failAnimation(error);
    }
  } else stage?.release();
  if (stage && !timer) {
    lastTick = nextTick = performance.now();
    schedule(0);
  }
  return stage !== null;
}

function schedule(wait: number): void {
  wakeAt = performance.now() + Math.max(0, wait);
  timer = setTimeout(tick, Math.max(0, wait));
}

/** Um passo da animação: entrega o quadro que a GPU terminou, desenha o próximo e agenda o seguinte. */
function tick(): void {
  timer = undefined;
  if (!stage) return;
  try {
    const now = performance.now();
    lateness += (now - wakeAt - lateness) * 0.15;
    // Com a janela minimizada, o Windows 11 só acorda o processo a cada 15,6 ms. Aceitar o passo mais próximo, em vez
    // do seguinte, mantém os 30 quadros por segundo. O movimento usa o tempo real e não muda de velocidade.
    const slack = lateness > 3.5 ? 8 : 1;
    if (now >= nextTick - slack) {
      // Janela escondida e câmera parada: ninguém vê, então nada é desenhado.
      // Durante a troca de imagem, a anterior fica parada até a nova carregar.
      if ((live || visible) && scene.imageUrl === stage.url) {
        stage.draw((now - lastTick) / 1000, scene);
        if (live && inFlight < MAX_IN_FLIGHT && !stage.reading) stage.requestRead();
        if (visible) {
          const bitmap = stage.preview();
          scope.postMessage({ type: 'preview', bitmap, imageUrl: stage.url }, [bitmap]);
        }
      }
      lastTick = now;
      const interval = 1000 / Math.min(MAX_ANIMATION_FPS, scene.animation?.fps ?? MAX_ANIMATION_FPS);
      nextTick = Math.max(nextTick + interval, now); // atrasou: não tenta recuperar quadros perdidos
    }
    if (stage.reading) {
      if (!live) stage.cancelRead();
      else {
        const nv12 = stage.takeRead();
        if (nv12) { inFlight++; scope.postMessage({ type: 'frame', nv12 }, [nv12]); }
      }
    }
    if (stage.finished) {
      dropStage();
      dirty = true;
      void work();
      return;
    }
    const wait = nextTick - performance.now() - (slack > 1 ? slack : 0);
    schedule(stage.reading ? Math.min(3, wait) : wait);
  } catch (error) {
    failAnimation(error);
  }
}

async function work(): Promise<void> {
  if (working) return;
  working = true;
  while (dirty || captures.length > 0) {
    dirty = false;
    const url = scene.imageUrl;
    await loadImage(url);
    if (scene.imageUrl !== url) { dirty = true; continue; } // trocaram de imagem durante a carga
    if (syncStage()) {
      if (captures.length > 0) {
        try {
          stage!.draw(0, scene);
          for (const id of captures.splice(0)) {
            const nv12 = stage!.readNow();
            scope.postMessage({ type: 'captured', id, nv12, frame: { ...scene.frame } }, [nv12]);
          }
        } catch (error) {
          failAnimation(error); // a captura continua na fila e sai da imagem parada
        }
      }
      continue;
    }
    draw();
    for (const id of captures.splice(0)) {
      const nv12 = toNv12();
      scope.postMessage({ type: 'captured', id, nv12, frame: { ...scene.frame } }, [nv12]);
    }
    if (live) {
      if (inFlight > 0) stale = true;
      else {
        inFlight++;
        const nv12 = toNv12();
        scope.postMessage({ type: 'frame', nv12 }, [nv12]);
      }
    }
    const bitmap = canvas.transferToImageBitmap();
    scope.postMessage({ type: 'preview', bitmap, imageUrl: url }, [bitmap]);
    await new Promise((resolve) => setTimeout(resolve)); // deixa chegar a mensagem mais recente
  }
  working = false;
}

scope.onmessage = ({ data }) => {
  switch (data.type) {
    case 'scene':
      if (!data.scene.animation || data.scene.imageUrl !== scene.imageUrl) animationFailed = false;
      scene = data.scene;
      dirty = true;
      break;
    case 'visible': visible = data.value; break;
    case 'live':
      if (data.value === live) return;
      live = data.value;
      stale = false;
      dirty ||= live; // cobre mudanças feitas enquanto a câmera iniciava
      break;
    case 'capture': captures.push(data.id); break;
    case 'sent':
      inFlight--;
      dirty ||= stale;
      stale = false;
      break;
  }
  void work();
};
