import { LoaderCircle, RotateCw } from 'lucide-react';
import type { AnimationMode } from '../../storage/types.ts';
import { ANIMATION_LIMITS, ANIMATION_MODES, DEFAULT_ANIMATION, fromScale, toScale } from '../../storage/validation.ts';
import type { FaceState, Studio } from '../lib/use-studio.ts';
import { Button, Slider, Switch } from './controls.tsx';

const MODES: Record<AnimationMode, { label: string; tip: string }> = {
  relaxed: { label: 'Escuta relaxada', tip: 'Respiração, piscadas e pequenos movimentos da cabeça' },
  attentive: { label: 'Atenção à conversa', tip: 'Olhar na tela com movimentos discretos dos olhos' },
  agreeing: { label: 'Concordância', tip: 'Acenos leves com a cabeça' },
  reading: { label: 'Leitura da tela', tip: 'Os olhos percorrem linhas de texto' },
  thinking: { label: 'Reflexão', tip: 'Olha para baixo ou para o lado e volta' },
  smiling: { label: 'Sorriso discreto', tip: 'Sorriso de lábios fechados que relaxa aos poucos' },
  focused: { label: 'Concentração', tip: 'Franze as sobrancelhas e inclina a cabeça' },
  posture: { label: 'Ajuste de postura', tip: 'Muda a posição da cabeça, do pescoço e dos ombros' },
  interested: { label: 'Escuta interessada', tip: 'Ergue as sobrancelhas e inclina a cabeça' },
  natural: { label: 'Natural combinado', tip: 'Alterna todos os outros com intensidade e intervalos variados' },
};

const NOTICES: Partial<Record<FaceState['status'], string>> = {
  none: 'Nenhum rosto encontrado. A imagem continua parada.',
  multiple: 'Há mais de um rosto. A animação só funciona com um.',
  profile: 'O rosto está virado demais. Use uma imagem de frente.',
  failed: 'Não foi possível analisar o rosto. A imagem continua parada.',
};

export function AnimatePanel({ studio }: { studio: Studio }) {
  const { selected, face, canAnimate, settings: { animation }, updateAnimation } = studio;
  if (!selected || !face) return <p className="text-muted">Selecione uma imagem para animar.</p>;
  const notice = NOTICES[face.status];
  const scaled = (key: 'intensity' | 'frequency' | 'speed' | 'blinkSpeed') => ({
    unit: '%', min: 0, max: 100, neutral: 50, value: toScale(key, animation[key]), disabled: !canAnimate,
    onChange: (shown: number) => updateAnimation({ [key]: fromScale(key, shown) }),
  });
  return (
    <>
      {face.status === 'loading' && <p role="status" className="flex items-center gap-2 text-muted"><LoaderCircle size={15} className="animate-spin" />Procurando o rosto</p>}
      {notice && <p role="status" className="rounded-lg border border-line bg-base p-3 text-muted">{notice}</p>}
      {face.status === 'failed' && <Button className="w-full" onClick={studio.retryFace}><RotateCw size={15} />Tentar de novo</Button>}
      {face.status === 'single' && (
        <label className="flex items-start gap-2.5 rounded-lg border border-line bg-base p-3 text-muted">
          <input type="checkbox" checked={selected.avatar} onChange={(e) => void studio.setAvatar(selected.id, e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
          É um avatar ou personagem, não a foto de uma pessoa real
        </label>
      )}
      <Switch label="Animar rosto" tip="Ligar ou desligar (A)" checked={canAnimate && animation.enabled} disabled={!canAnimate} onChange={(enabled) => updateAnimation({ enabled })} />
      <div role="radiogroup" aria-label="Modo de animação" className={`-mx-1.5 ${canAnimate ? '' : 'opacity-40'}`}>
        {ANIMATION_MODES.map((mode) => (
          <label key={mode} data-tip={MODES[mode].tip}
            className="relative flex h-7 items-center rounded-md px-1.5 text-muted transition-colors hover:text-fg has-checked:bg-accent/20 has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-accent">
            <input type="radio" name="animation-mode" className="absolute inset-0 opacity-0" checked={animation.mode === mode} disabled={!canAnimate} onChange={() => updateAnimation({ mode })} />
            {MODES[mode].label}
          </label>
        ))}
      </div>
      <Slider label="Intensidade" {...scaled('intensity')} />
      <Slider label="Frequência" {...scaled('frequency')} />
      <Slider label="Velocidade" {...scaled('speed')} />
      <Slider label="Piscar a cada" unit="s" min={ANIMATION_LIMITS.blinkInterval[0]} max={ANIMATION_LIMITS.blinkInterval[1]} neutral={DEFAULT_ANIMATION.blinkInterval}
        value={animation.blinkInterval} disabled={!canAnimate} onChange={(blinkInterval) => updateAnimation({ blinkInterval })} />
      <Slider label="Velocidade da piscada" {...scaled('blinkSpeed')} />
    </>
  );
}
