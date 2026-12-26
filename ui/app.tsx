import { type DragEvent, useEffect, useRef, useState } from 'react';
import type { LibraryImage } from '../storage/types.ts';
import { isDefaultImage } from '../storage/validation.ts';
import { AdjustPanel } from './components/adjust-panel.tsx';
import { ConfirmDialog, TooltipLayer } from './components/controls.tsx';
import { CropDialog } from './components/crop-dialog.tsx';
import { LibraryPanel } from './components/library-panel.tsx';
import { PreviewStage } from './components/preview-stage.tsx';
import { SettingsDialog } from './components/settings-dialog.tsx';
import { Toasts } from './components/toasts.tsx';
import { TopBar } from './components/top-bar.tsx';
import { useStudio } from './lib/use-studio.ts';

export function App() {
  const studio = useStudio();
  const [dialog, setDialog] = useState<'settings' | 'crop' | 'close' | null>(null);
  const [deleting, setDeleting] = useState<LibraryImage | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [tab, setTab] = useState('frame');
  const [dragging, setDragging] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { selected, camera } = studio;
  const active = camera.status === 'live' || camera.status === 'starting';

  const latest = useRef({ studio, active, onKey: (_: KeyboardEvent) => {} });
  latest.current = { studio, active, onKey };
  useEffect(() => {
    const key = (e: KeyboardEvent) => latest.current.onKey(e);
    window.addEventListener('keydown', key);
    const off = window.desktop.onCloseRequest(() => {
      void window.desktop.acknowledgeClose();
      if (latest.current.active) setDialog('close');
      else void latest.current.studio.close();
    });
    return () => { window.removeEventListener('keydown', key); off(); };
  }, []);

  function onKey(e: KeyboardEvent) {
    if (document.querySelector('dialog[open], [role=menu]')) return;
    const target = e.target as HTMLElement;
    const typing = target.matches('input:not([type=range]):not([type=radio]):not([type=checkbox]):not([type=color])');
    const run = (action: () => unknown) => { e.preventDefault(); void action(); };
    if (e.ctrlKey && !e.altKey && !e.shiftKey) {
      switch (e.key.toLowerCase()) {
        case 'i': return run(studio.pickImages);
        case 'f': return run(() => searchRef.current?.select());
        case ',': return run(() => setDialog('settings'));
        case 'r': return run(() => { if (tab === 'animate') studio.resetAnimation(); else if (selected) studio.resetAdjustments(); });
        case 'enter': return run(() => { if (camera.status === 'live') void studio.stopCamera(); else if (camera.status !== 'starting' && studio.ready) void studio.startCamera(); });
      }
      return;
    }
    if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'PageDown') return run(() => studio.step(1));
    if (e.key === 'PageUp') return run(() => studio.step(-1));
    if (!selected) return;
    const a = selected.adjustments;
    switch (e.key) {
      case 'F2': return run(() => setRenaming(selected.id));
      case 'Delete': return run(() => { if (selected && !isDefaultImage(selected.id)) setDeleting(selected); });
      case 'f': return run(() => studio.toggleFavorite(selected));
      case 'a': return run(() => studio.canAnimate && studio.updateAnimation({ enabled: !studio.settings.animation.enabled }));
      case 'H': return run(() => studio.adjust({ flipX: !a.flipX }));
      case 'V': return run(() => studio.adjust({ flipY: !a.flipY }));
      case '+': case '=': return run(() => studio.adjust({ zoom: Math.min(5, a.zoom * 1.1) }));
      case '-': return run(() => studio.adjust({ zoom: Math.max(0.1, a.zoom / 1.1) }));
    }
  }

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  return (
    <div className="flex h-full flex-col"
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDragging(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const files = [...e.dataTransfer.files]; if (files.length > 0) void studio.importFiles(files); }}>
      <TopBar camera={camera} onSettings={() => setDialog('settings')} />
      <div className="grid min-h-0 flex-1 grid-cols-[232px_minmax(0,1fr)_252px] xl:grid-cols-[272px_minmax(0,1fr)_292px]">
        <LibraryPanel studio={studio} searchRef={searchRef} renaming={renaming} setRenaming={setRenaming} onDelete={setDeleting} />
        <PreviewStage studio={studio} />
        <AdjustPanel studio={studio} tab={tab} onTab={setTab} onCrop={() => setDialog('crop')} />
      </div>
      {dragging && (
        <div className="enter pointer-events-none fixed inset-2 top-14 z-20 grid place-items-center rounded-xl border-2 border-dashed border-accent bg-base/80 text-[15px] font-medium">
          Solte para importar
        </div>
      )}
      {dialog === 'settings' && <SettingsDialog studio={studio} onClose={() => setDialog(null)} />}
      {dialog === 'crop' && selected && <CropDialog image={selected} onChange={(crop) => studio.adjust({ crop })} onClose={() => setDialog(null)} />}
      {dialog === 'close' && (
        <ConfirmDialog title="Fechar com a câmera ativa?" text="A transmissão para e a câmera some dos programas que a estão usando." confirm="Fechar" danger
          onConfirm={() => void studio.close()} onClose={() => setDialog(null)} />
      )}
      {deleting && (
        <ConfirmDialog title="Excluir imagem?" text={`“${deleting.name}” sai da biblioteca, junto com os ajustes. O arquivo original no seu computador não é alterado.`} confirm="Excluir" danger
          onConfirm={() => void studio.remove(deleting.id)} onClose={() => setDeleting(null)} />
      )}
      <Toasts toasts={studio.toasts} onDismiss={studio.dismiss} />
      <TooltipLayer />
    </div>
  );
}
