import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * O MediaPipe envia métricas de uso ao Google. Nada pode sair do computador, então o envio é retirado do código.
 * A compilação falha se uma versão nova da biblioteca mudar esse trecho.
 */
function removeMediapipeTelemetry(): Plugin {
  const edits: [RegExp, string][] = [
    [/flush\(t,e\)\{if\(this\.error\)/g, 'flush(t,e){this.j=[];t?.();return;if(this.error)'],
    [/"https:\/\/odml\.pa\.googleapis\.com\/v1\/log"/g, '""'],
    // Endereço padrão para baixar o motor; o aplicativo sempre usa a cópia local.
    [/"https:\/\/www\.gstatic\.com\/mediapipe\/[^"]*"/g, '""'],
  ];
  return {
    name: 'remove-mediapipe-telemetry',
    transform(code, id) {
      if (!id.includes('@mediapipe/tasks-vision/vision_bundle')) return null;
      for (const [pattern, replacement] of edits) {
        if (code.match(pattern)?.length !== 1) this.error('Os envios do MediaPipe mudaram: revise vite.config.ts.');
        code = code.replace(pattern, replacement);
      }
      return { code, map: null };
    },
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && /https?:\/\/[\w.]*(googleapis|gstatic)\.com/.test(file.code)) this.error(`Endereço externo em ${file.fileName}.`);
      }
    },
  };
}

export default defineConfig({
  root: 'ui',
  base: '/',
  plugins: [react(), tailwindcss()],
  worker: { format: 'es', plugins: () => [removeMediapipeTelemetry()] },
  build: { outDir: '../build/ui', emptyOutDir: true, target: 'chrome142', modulePreload: { polyfill: false } },
});
