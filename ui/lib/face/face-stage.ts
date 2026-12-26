import type { AnimationSettings } from '../../../storage/types.ts';
import { placeImage, type Size } from '../geometry.ts';
import type { Scene } from '../render-worker.ts';
import { FaceAnimator } from './animator.ts';
import { FaceRenderer } from './face-renderer.ts';
import { buildRig } from './rig.ts';

export interface SceneAnimation { settings: AnimationSettings; landmarks: number[]; fps: number }

/** Une comportamento e render de um rosto. Existe só enquanto a animação está ligada. */
export class FaceStage {
  private readonly renderer = new FaceRenderer();
  private readonly animator: FaceAnimator;
  private readonly image: Size;

  constructor(readonly url: string, bitmap: ImageBitmap, animation: SceneAnimation) {
    this.animator = new FaceAnimator(animation.settings);
    this.image = { width: bitmap.width, height: bitmap.height };
    try {
      this.renderer.setImage(bitmap, buildRig(animation.landmarks, this.image));
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  configure(settings: AnimationSettings): void { this.animator.configure(settings); }
  release(): void { this.animator.release(); }
  get finished(): boolean { return this.animator.finished; }

  draw(seconds: number, { adjustments, frame }: Scene): void {
    if (!adjustments) throw new Error('Cena sem ajustes.');
    this.renderer.draw(this.animator.update(seconds), placeImage(this.image, frame, adjustments), frame, adjustments);
  }

  preview(): ImageBitmap { return this.renderer.preview(); }
  readNow(): ArrayBuffer { return this.renderer.readNow(); }
  requestRead(): void { this.renderer.requestRead(); }
  takeRead(): ArrayBuffer | null { return this.renderer.takeRead(); }
  cancelRead(): void { this.renderer.cancelRead(); }
  get reading(): boolean { return this.renderer.reading; }
  dispose(): void { this.renderer.dispose(); }
}
