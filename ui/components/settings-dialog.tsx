import { FolderOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { ASPECTS, FPS_OPTIONS, RESOLUTIONS } from '../../storage/validation.ts';
import type { Studio } from '../lib/use-studio.ts';
import { Button, Dialog, Segmented } from './controls.tsx';

const SHORTCUTS = [
  ['Iniciar ou parar a câmera', 'Ctrl+Enter'], ['Importar imagens', 'Ctrl+I'], ['Pesquisar', 'Ctrl+F'],
  ['Imagem anterior ou próxima', 'PageUp / PageDown'], ['Favoritar', 'F'], ['Renomear', 'F2'], ['Excluir', 'Delete'],
  ['Espelhar', 'Shift+H / Shift+V'], ['Zoom', '+ / -'], ['Restaurar ajustes ou animação', 'Ctrl+R'], ['Ligar ou desligar a animação', 'A'], ['Mover imagem na prévia', 'Setas'],
];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[110px_1fr] items-center"><span className="text-muted">{label}</span>{children}</div>;
}

export function SettingsDialog({ studio, onClose }: { studio: Studio; onClose: () => void }) {
  const { settings, format, camera, updateSettings } = studio;
  const busy = camera.status === 'starting';
  return (
    <Dialog title="Configurações" onClose={onClose} className="w-[480px]">
      <div className="space-y-5 pt-2">
        <Row label="Tema"><Segmented label="Tema" value={settings.theme} options={[{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Escuro' }]} onChange={(theme) => updateSettings({ theme })} /></Row>
        <Row label="Resolução"><Segmented label="Resolução" disabled={busy} value={settings.resolution} options={RESOLUTIONS.map((r) => ({ value: r, label: `${r}p` }))} onChange={(resolution) => updateSettings({ resolution })} /></Row>
        <Row label="Quadros"><Segmented label="Quadros por segundo" disabled={busy} value={settings.fps} options={FPS_OPTIONS.map((f) => ({ value: f, label: `${f} FPS` }))} onChange={(fps) => updateSettings({ fps })} /></Row>
        <Row label="Proporção"><Segmented label="Proporção" disabled={busy} value={settings.aspect} options={ASPECTS.map((a) => ({ value: a, label: a }))} onChange={(aspect) => updateSettings({ aspect })} /></Row>
        <p className="text-xs text-muted">
          Saída: {format.width} × {format.height}. {camera.status === 'live' || busy
            ? 'Mudar estas opções reinicia a câmera. Talvez seja preciso selecioná-la de novo no programa que a usa.'
            : 'Para imagens paradas, 720p a 30 FPS atende bem e consome menos.'}
        </p>
      </div>
      <h3 className="mt-8 mb-4 font-medium">Atalhos</h3>
      <dl className="grid grid-cols-[1fr_auto] gap-y-3">
        {SHORTCUTS.map(([action, keys]) => (
          <div key={action} className="contents"><dt className="text-muted">{action}</dt><dd className="text-right font-mono text-xs">{keys}</dd></div>
        ))}
      </dl>
      <div className="sticky bottom-0 -mx-5 mt-7 -mb-5 flex items-center justify-between border-t border-line bg-panel px-5 py-4">
        <span className="text-xs text-muted">Versão {window.desktop.version}</span>
        <div className="flex gap-2">
          <Button onClick={() => void window.desktop.openDataFolder()} data-tip="Abre a pasta com as cópias das imagens"><FolderOpen size={15} />Abrir biblioteca</Button>
          <Button variant="primary" onClick={onClose}>Fechar</Button>
        </div>
      </div>
    </Dialog>
  );
}
