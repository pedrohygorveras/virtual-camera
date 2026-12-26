import type { FaceAnalysis } from '../../../storage/types.ts';

const TIMEOUT_MS = 40_000;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Analisa uma imagem por vez, em um worker que nasce e morre com a análise: o modelo ocupa mais de 100 MB e, com o
 * resultado guardado, não precisa ficar na memória. `null` quando a análise falha.
 */
export function detectFace(imageUrl: string): Promise<FaceAnalysis | null> {
  const task = queue.then(() => new Promise<FaceAnalysis | null>((resolve) => {
    const worker = new Worker(new URL('./detect-worker.ts', import.meta.url), { type: 'module' });
    const finish = (result: FaceAnalysis | null) => { clearTimeout(timer); worker.terminate(); resolve(result); };
    const timer = setTimeout(() => finish(null), TIMEOUT_MS);
    worker.onmessage = ({ data }: MessageEvent<FaceAnalysis | null>) => finish(data);
    worker.onerror = () => finish(null);
    worker.postMessage(imageUrl);
  }));
  queue = task;
  return task;
}
