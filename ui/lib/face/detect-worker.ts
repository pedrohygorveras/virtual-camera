import { FaceLandmarker } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import type { FaceAnalysis } from '../../../storage/types.ts';
import { mergeFaces, regions, summarize } from './faces.ts';

const scope = self as unknown as { postMessage(message: FaceAnalysis | null): void; onmessage: ((e: MessageEvent<string>) => void) | null };
/** O modelo trabalha em 192 a 256 pixels: decodificar mais do que isto por região só gastaria memória. */
const MAX_SIDE = 960;

// O motor escreve avisos informativos como se fossem erros. Os erros de verdade continuam aparecendo.
const reportError = console.error.bind(console);
console.error = (...args: unknown[]) => { if (!String(args[0]).startsWith('INFO:')) reportError(...args); };

async function analyze(url: string): Promise<FaceAnalysis> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const bitmap = await createImageBitmap(await response.blob());
  const landmarker = await FaceLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
    baseOptions: { modelAssetPath: '/face/face_landmarker.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numFaces: 4,
  });
  const found: number[][] = [];
  for (const region of regions(bitmap.width, bitmap.height)) {
    const scale = Math.min(1, MAX_SIDE / Math.max(region.width, region.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(region.width * scale)), Math.max(1, Math.round(region.height * scale)));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#808080'; // transparência viraria preto e confundiria o modelo
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height);
    for (const face of landmarker.detect(canvas).faceLandmarks) {
      found.push(face.flatMap((p) => [
        (region.x + p.x * region.width) / bitmap.width,
        (region.y + p.y * region.height) / bitmap.height,
        (p.z * region.width) / bitmap.width,
      ]));
    }
  }
  return summarize(mergeFaces(found));
}

scope.onmessage = ({ data }) => {
  analyze(data).then((face) => scope.postMessage(face)).catch((error: unknown) => {
    console.warn('Detecção de rosto falhou:', error);
    scope.postMessage(null);
  });
};
