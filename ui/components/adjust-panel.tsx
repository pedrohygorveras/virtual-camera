// Na Lucide, "FlipVertical2" é o desenho de lados opostos na horizontal, e vice-versa.
import { Crop, FlipHorizontal2, FlipVertical2, Frame, Palette, RotateCcw, RotateCw, ScanFace, Undo2 } from 'lucide-react';
import type { FitMode } from '../../storage/types.ts';
import { DEFAULT_ADJUSTMENTS } from '../../storage/validation.ts';
import type { Studio } from '../lib/use-studio.ts';
import { AnimatePanel } from './animate-panel.tsx';
import { Button, IconButton, Segmented, Slider } from './controls.tsx';
import { type Tab, Tabs } from './tabs.tsx';

const MODES: { value: FitMode; label: string; tip: string }[] = [
  { value: 'fill', label: 'Preencher', tip: 'Ocupa o quadro inteiro e corta as sobras' },
  { value: 'fit', label: 'Ajustar', tip: 'Mostra a imagem inteira com fundo ao redor' },
  { value: 'crop', label: 'Recortar', tip: 'Mostra só a área que você escolher' },
];

/** Gira em passos de 90° e mantém o valor entre -180 e 180. */
const turn = (rotation: number, by: number) => ((((rotation + by + 180) % 360) + 360) % 360) - 180;

interface AdjustPanelProps { studio: Studio; tab: string; onTab: (id: string) => void; onCrop: () => void }

export function AdjustPanel({ studio, tab, onTab, onCrop }: AdjustPanelProps) {
  const { selected, adjust } = studio;
  const a = selected?.adjustments ?? DEFAULT_ADJUSTMENTS;
  const disabled = !selected;
  const changed = JSON.stringify(a) !== JSON.stringify(DEFAULT_ADJUSTMENTS);
  // Para criar uma aba, basta acrescentar um item aqui.
  const tabs: Tab[] = [
    {
      id: 'frame', label: 'Enquadrar', icon: Frame, content: (
        <>
          <Segmented label="Modo de enquadramento" value={a.mode} options={MODES} disabled={disabled} onChange={(mode) => { adjust({ mode }); if (mode === 'crop') onCrop(); }} />
          {a.mode === 'crop' && <Button className="w-full" disabled={disabled} onClick={onCrop}><Crop size={15} />Editar recorte</Button>}
          <Slider label="Zoom" unit="%" min={10} max={500} neutral={100} value={a.zoom * 100} disabled={disabled} onChange={(v) => adjust({ zoom: v / 100 })} />
          <Slider label="Horizontal" unit="%" min={-100} max={100} neutral={0} value={a.offsetX * 100} disabled={disabled} onChange={(v) => adjust({ offsetX: v / 100 })} />
          <Slider label="Vertical" unit="%" min={-100} max={100} neutral={0} value={a.offsetY * 100} disabled={disabled} onChange={(v) => adjust({ offsetY: v / 100 })} />
        </>
      ),
    },
    {
      id: 'rotate', label: 'Girar', icon: RotateCw, content: (
        <>
          <Slider label="Ângulo" unit="°" min={-180} max={180} neutral={0} value={a.rotation} disabled={disabled} onChange={(rotation) => adjust({ rotation })} />
          <div className="flex gap-1.5">
            <IconButton label="Girar 90° à esquerda" disabled={disabled} onClick={() => adjust({ rotation: turn(a.rotation, -90) })}><RotateCcw size={16} /></IconButton>
            <IconButton label="Girar 90° à direita" disabled={disabled} onClick={() => adjust({ rotation: turn(a.rotation, 90) })}><RotateCw size={16} /></IconButton>
            <IconButton label="Espelhar na horizontal" shortcut="Shift+H" active={a.flipX} disabled={disabled} className="ml-auto" onClick={() => adjust({ flipX: !a.flipX })}><FlipVertical2 size={16} /></IconButton>
            <IconButton label="Espelhar na vertical" shortcut="Shift+V" active={a.flipY} disabled={disabled} onClick={() => adjust({ flipY: !a.flipY })}><FlipHorizontal2 size={16} /></IconButton>
          </div>
        </>
      ),
    },
    {
      id: 'color', label: 'Cor', icon: Palette, content: (
        <>
          <Slider label="Brilho" unit="%" min={0} max={200} neutral={100} value={a.brightness} disabled={disabled} onChange={(brightness) => adjust({ brightness })} />
          <Slider label="Contraste" unit="%" min={0} max={200} neutral={100} value={a.contrast} disabled={disabled} onChange={(contrast) => adjust({ contrast })} />
          <Slider label="Saturação" unit="%" min={0} max={200} neutral={100} value={a.saturation} disabled={disabled} onChange={(saturation) => adjust({ saturation })} />
          <label className={`flex items-center justify-between text-muted ${disabled ? 'opacity-40' : ''}`}>
            Cor de fundo
            <span className="flex items-center gap-2 font-mono text-xs text-fg">
              {a.background.toUpperCase()}
              <input type="color" value={a.background} disabled={disabled} onChange={(e) => adjust({ background: e.target.value })}
                className="h-7 w-10 rounded-lg border border-line bg-base p-0.5 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0" />
            </span>
          </label>
        </>
      ),
    },
    { id: 'animate', label: 'Animar', icon: ScanFace, content: <AnimatePanel studio={studio} /> },
  ];
  return (
    <aside aria-label="Ajustes" className="flex min-h-0 flex-col border-l border-line bg-panel">
      <Tabs label="Ajustes da imagem" tabs={tabs} active={tab} onActive={onTab} />
      <div className="border-t border-line p-3">
        {tab === 'animate' ? (
          <Button className="w-full" disabled={!studio.animationChanged} onClick={studio.resetAnimation} data-tip="Volta os controles da animação ao padrão e mantém o modo (Ctrl+R)"><Undo2 size={15} />Restaurar animação</Button>
        ) : (
          <Button className="w-full" disabled={disabled || !changed} onClick={studio.resetAdjustments} data-tip="Volta esta imagem ao original (Ctrl+R)"><Undo2 size={15} />Restaurar ajustes</Button>
        )}
      </div>
    </aside>
  );
}
