import type { Scene, WorkerInput, WorkerOutput } from './render-worker.ts';
import type { Size } from './geometry.ts';

/** Ponte com o worker que renderiza. A prévia mostra o mesmo desenho convertido para a câmera. */
export class Renderer {
  private readonly worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' });
  private readonly captures = new Map<number, (value: { nv12: ArrayBuffer; frame: Size }) => void>();
  private nextId = 1;
  private target: ImageBitmapRenderingContext | null = null;
  private last: ImageBitmap | null = null;
  onShown: (imageUrl: string | null) => void = () => undefined;
  onAnimationError: () => void = () => undefined;
  onImageError: (imageUrl: string) => void = () => undefined;

  constructor(sendFrame: (nv12: ArrayBuffer) => Promise<void>) {
    this.worker.onmessage = ({ data }: MessageEvent<WorkerOutput>) => {
      switch (data.type) {
        case 'preview':
          this.last?.close();
          this.last = data.bitmap;
          this.paint();
          this.onShown(data.imageUrl);
          break;
        case 'frame':
          void sendFrame(data.nv12).catch(() => undefined).then(() => this.post({ type: 'sent' }));
          break;
        case 'captured':
          this.captures.get(data.id)?.(data);
          this.captures.delete(data.id);
          break;
        case 'animation-error':
          this.onAnimationError();
          break;
        case 'image-error':
          this.onImageError(data.imageUrl);
          break;
      }
    };
  }

  attach(canvas: HTMLCanvasElement | null): void {
    this.target = canvas?.getContext('bitmaprenderer') ?? null;
    this.paint();
  }

  setScene(scene: Scene): void { this.post({ type: 'scene', scene }); }
  setLive(value: boolean): void { this.post({ type: 'live', value }); }

  setVisible(value: boolean): void { this.post({ type: 'visible', value }); }

  capture(): Promise<{ nv12: ArrayBuffer; frame: Size }> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.captures.set(id, resolve);
      this.post({ type: 'capture', id });
    });
  }

  private paint(): void {
    if (!this.target || !this.last) return;
    // Atribuir o tamanho recria a superfície mesmo sem mudança, o que pesa a 30 quadros por segundo.
    const { canvas } = this.target;
    if (canvas.width !== this.last.width) canvas.width = this.last.width;
    if (canvas.height !== this.last.height) canvas.height = this.last.height;
    this.target.transferFromImageBitmap(this.last);
    this.last = null;
  }

  private post(message: WorkerInput): void { this.worker.postMessage(message); }
}
