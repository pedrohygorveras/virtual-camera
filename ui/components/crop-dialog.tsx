import { type KeyboardEvent, type PointerEvent, useRef } from 'react';
import type { CropRect, LibraryImage } from '../../storage/types.ts';
import { moveCrop } from '../lib/crop.ts';
import { Button, Dialog } from './controls.tsx';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Handle = (typeof HANDLES)[number] | 'move';
const FULL: CropRect = { x: 0, y: 0, width: 1, height: 1 };

export function CropDialog({ image, onChange, onClose }: { image: LibraryImage; onChange: (crop: CropRect) => void; onClose: () => void }) {
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; x: number; y: number; from: CropRect } | null>(null);
  const crop = image.adjustments.crop;

  const start = (handle: Handle) => (e: PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, from: crop };
  };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    const box = area.current!.getBoundingClientRect();
    const { handle, x, y, from } = drag.current;
    onChange(moveCrop(from, handle, (e.clientX - x) / box.width, (e.clientY - y) / box.height));
  };
  // Setas movem a área; com Shift, mudam o tamanho.
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!step) return;
    e.preventDefault();
    onChange(moveCrop(crop, e.shiftKey ? 'se' : 'move', step[0]!, step[1]!));
  };
  const percent = (n: number) => `${n * 100}%`;
  return (
    <Dialog title="Recortar imagem" onClose={onClose} className="w-fit">
      <p className="mb-3 text-muted">Arraste a área ou as bordas. O resultado aparece na prévia e na câmera na hora.</p>
      <div className="grid place-items-center rounded-lg bg-base p-3">
        <div ref={area} className="relative" onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          style={{ aspectRatio: `${image.width} / ${image.height}`, width: `min(72vw, 820px, calc((100vh - 270px) * ${image.width / image.height}))` }}>
          <img src={`/image/${image.id}`} alt={image.name} draggable={false} className="size-full" />
          {/* A sombra fica numa camada própria: assim ela é cortada na imagem e as alças das bordas não. */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.6)]" style={{ left: percent(crop.x), top: percent(crop.y), width: percent(crop.width), height: percent(crop.height) }} />
          </div>
          <div role="group" tabIndex={0} aria-label="Área de recorte. Setas movem, Shift e setas redimensionam." onPointerDown={start('move')} onKeyDown={onKeyDown}
            className="absolute cursor-move border border-white"
            style={{ left: percent(crop.x), top: percent(crop.y), width: percent(crop.width), height: percent(crop.height) }}>
            {HANDLES.map((h) => (
              <span key={h} onPointerDown={start(h)} className="absolute grid size-5 -translate-1/2 place-items-center"
                style={{ left: h.includes('w') ? 0 : h.includes('e') ? '100%' : '50%', top: h.startsWith('n') ? 0 : h.startsWith('s') ? '100%' : '50%', cursor: `${h}-resize` }}>
                <span className="size-2.5 rounded-full border border-accent bg-white" />
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 flex justify-between">
        <Button onClick={() => onChange(FULL)}>Usar imagem inteira</Button>
        <Button variant="primary" onClick={onClose}>Concluir</Button>
      </div>
    </Dialog>
  );
}
