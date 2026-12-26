import { Settings as SettingsIcon } from 'lucide-react';
import type { CameraState } from '../../storage/types.ts';
import { IconButton } from './controls.tsx';

const STATUS: Record<CameraState['status'], { text: string; dot: string }> = {
  stopped: { text: 'Câmera parada', dot: 'bg-white/40' },
  starting: { text: 'Iniciando câmera', dot: 'bg-amber-400 animate-pulse' },
  live: { text: 'Câmera ativa', dot: 'bg-emerald-400' },
  error: { text: 'Falha na câmera', dot: 'bg-rose-400' },
};

export function TopBar({ camera, onSettings }: { camera: CameraState; onSettings: () => void }) {
  const status = STATUS[camera.status];
  return (
    // Os 138px à direita são dos botões nativos da janela.
    <header className="drag-region flex h-12 shrink-0 items-center gap-3 bg-bar text-white pr-[146px] pl-4">
      <img src="/icon.svg" alt="" className="size-[22px]" />
      <h1 className="text-sm font-semibold">Câmera Virtual</h1>
      <span className="-ml-1 text-xs text-white/70" aria-label={`Versão ${window.desktop.version}`}>v{window.desktop.version}</span>
      <div role="status" className="ml-auto flex items-center gap-2 text-white/80">
        <span className={`size-2 rounded-full transition-colors ${status.dot}`} />
        {status.text}
      </div>
      <IconButton label="Configurações" shortcut="Ctrl+," className="no-drag text-white/80! hover:bg-white/15! hover:text-white!" onClick={onSettings}><SettingsIcon size={17} /></IconButton>
    </header>
  );
}
