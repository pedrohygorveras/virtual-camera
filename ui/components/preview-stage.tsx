import { CircleStop, ImagePlus, LoaderCircle, TriangleAlert, Video } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, type WheelEvent, useEffect, useRef } from 'react';
import type { Studio } from '../lib/use-studio.ts';
import { Button } from './controls.tsx';

const clampOffset = (n: number) => Math.min(2, Math.max(-2, n));
const clampZoom = (n: number) => Math.min(5, Math.max(0.1, n));

export function PreviewStage({ studio }: { studio: Studio }) {
  const { camera, format, renderer, selected, images, ready } = studio;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  useEffect(() => { renderer.attach(canvasRef.current); }, [renderer]);

  const live = camera.status === 'live';
  const a = selected?.adjustments;

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!a || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, offsetX: a.offsetX, offsetY: a.offsetY };
  };
  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    studio.adjust({
      offsetX: clampOffset(drag.current.offsetX + (e.clientX - drag.current.x) / box.width),
      offsetY: clampOffset(drag.current.offsetY + (e.clientY - drag.current.y) / box.height),
    });
  };
  const onWheel = (e: WheelEvent) => { if (a) studio.adjust({ zoom: clampZoom(a.zoom * Math.exp(-e.deltaY / 800)) }); };
  const onKeyDown = (e: KeyboardEvent) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!move || !a) return;
    e.preventDefault();
    const amount = e.shiftKey ? 0.05 : 0.01;
    studio.adjust({ offsetX: clampOffset(a.offsetX + move[0]! * amount), offsetY: clampOffset(a.offsetY + move[1]! * amount) });
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-col bg-base p-5 pt-3">
      <div className="flex h-8 shrink-0 items-center justify-between">
        <span className="truncate text-muted">{selected?.name ?? (ready ? 'Nenhuma imagem selecionada' : '')}</span>
        <span className={`flex items-center gap-1.5 font-medium text-live transition-opacity ${live ? '' : 'opacity-0'}`} aria-hidden={!live}>
          <span className="size-1.5 rounded-full bg-live" />Ao vivo
        </span>
      </div>
      <div className="@container-size grid min-h-0 flex-1 place-items-center">
        <div className="relative grid aspect-video w-[min(100cqw,calc(100cqh*16/9))] place-items-center overflow-hidden rounded-xl border border-line bg-panel">
          <canvas ref={canvasRef} tabIndex={a ? 0 : -1} role="img" aria-label="Prévia da câmera. Use as setas para mover a imagem."
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
            onWheel={onWheel} onKeyDown={onKeyDown}
            style={{ aspectRatio: `${format.width} / ${format.height}` }}
            className={`absolute inset-0 m-auto h-full w-auto ${a ? 'cursor-grab active:cursor-grabbing' : ''}`} />
          {studio.loadingImage && (
            <span role="status" aria-label="Carregando imagem" className="enter absolute right-3 bottom-3 rounded-lg bg-base/80 p-2 text-muted"><LoaderCircle size={16} className="animate-spin" /></span>
          )}
          {/* Cores fixas: o fundo aqui é o quadro neutro da câmera, escuro nos dois temas. */}
          {ready && images.length === 0 && (
            <div className="enter absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center">
              <ImagePlus size={28} strokeWidth={1.5} className="text-zinc-400" />
              <div>
                <p className="text-[15px] font-medium text-zinc-50">Arraste imagens para cá</p>
                <p className="text-zinc-400">JPG ou PNG. Elas ficam guardadas só neste computador.</p>
              </div>
              <Button onClick={() => void studio.pickImages()}>Importar imagens</Button>
            </div>
          )}
        </div>
      </div>
      {camera.status === 'error' && (
        <div role="alert" className="enter mt-3 flex items-center gap-3 rounded-lg border border-alert-line bg-alert px-3.5 py-2.5">
          <TriangleAlert size={17} className="shrink-0 text-danger" />
          <p className="flex-1 select-text">{camera.message}</p>
          {camera.action === 'privacy' && <Button onClick={() => void window.desktop.openPrivacySettings()}>Abrir privacidade</Button>}
        </div>
      )}
      <div className="mt-4 flex shrink-0 items-center justify-between gap-4">
        <span className="font-mono text-xs text-muted">{format.width} × {format.height} · {format.fps} FPS</span>
        {live ? (
          <Button className="h-10 min-w-40" onClick={() => void studio.stopCamera()} data-tip="Parar câmera (Ctrl+Enter)"><CircleStop size={17} />Parar câmera</Button>
        ) : (
          <Button variant="primary" className="h-10 min-w-40" disabled={!ready || camera.status === 'starting'} onClick={() => void studio.startCamera()} data-tip="Iniciar câmera (Ctrl+Enter)">
            {camera.status === 'starting' ? <LoaderCircle size={17} className="animate-spin" /> : <Video size={17} />}
            {camera.status === 'starting' ? 'Iniciando' : 'Iniciar câmera'}
          </Button>
        )}
      </div>
    </main>
  );
}
