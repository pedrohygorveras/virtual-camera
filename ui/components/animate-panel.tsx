import type { ReactNode } from 'react';
import { Check, LoaderCircle, RotateCw } from 'lucide-react';
import type { AnimationMode } from '../../storage/types.ts';
import { ANIMATION_LIMITS, ANIMATION_MODES, DEFAULT_ANIMATION, fromScale, toScale } from '../../storage/validation.ts';
import type { FaceState, Studio } from '../lib/use-studio.ts';
import { Button, Slider, Switch } from './controls.tsx';

/** As miniaturas saem de scripts/mode-previews.mjs, com o mesmo render da câmera. */
const MODES: Record<AnimationMode, { label: string; tip: string }> = {
  natural: { label: 'Escuta natural', tip: 'Expressão relaxada, olhar estável e movimentos suaves de cabeça' },
  attentive: { label: 'Atenção interessada', tip: 'Inclina a cabeça, ergue de leve as sobrancelhas e mantém o olhar atento' },
  thinking: { label: 'Reflexão', tip: 'Desvia o olhar e move a cabeça devagar, com expressão pensativa' },
  positive: { label: 'Reação positiva', tip: 'Sorriso discreto e leves acenos de concordância' },
};


const NOTICES: Partial<Record<FaceState['status'], string>> = {
  none: 'Nenhum rosto encontrado. A imagem continua parada.',
  multiple: 'Há mais de um rosto. A animação só funciona com um.',
  profile: 'O rosto está virado demais. Use uma imagem de frente.',
  failed: 'Não foi possível analisar o rosto. A imagem continua parada.',
};

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 border-t border-line pt-3">
      <h3 className="font-semibold text-accent-fg">{title}</h3>
      {children}
    </section>
  );
}

export function AnimatePanel({ studio }: { studio: Studio }) {
  const { selected, face, canAnimate, settings: { animation }, updateAnimation } = studio;
  if (!selected || !face) return <p className="text-muted">Selecione uma imagem para animar.</p>;
  const notice = NOTICES[face.status];
  const scaled = (key: 'intensity' | 'frequency' | 'speed' | 'blinkSpeed') => ({
    unit: '%', min: 0, max: 100, neutral: 50, fromStart: true, value: toScale(key, animation[key]), disabled: !canAnimate,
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
      <div className="text-[15px]">
        <Switch label="Animar rosto" tip="Ligar ou desligar (A)" checked={canAnimate && animation.enabled} disabled={!canAnimate} onChange={(enabled) => updateAnimation({ enabled })} />
      </div>
      <div role="radiogroup" aria-label="Modo de animação" className={`grid grid-cols-2 gap-2 border-t border-line pt-3 ${canAnimate ? '' : 'opacity-40'}`}>
        {ANIMATION_MODES.map((mode) => (
          <label key={mode} data-tip={MODES[mode].tip}
            className="group relative flex flex-col overflow-hidden rounded-xl border border-line text-muted transition-colors hover:border-line-strong hover:text-fg has-checked:border-accent has-checked:text-fg has-checked:ring-1 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            <input type="radio" name="animation-mode" className="absolute inset-0 opacity-0" checked={animation.mode === mode} disabled={!canAnimate} onChange={() => updateAnimation({ mode })} />
            <img src={`/modes/${mode}.webp`} alt="" draggable={false} className="pointer-events-none aspect-[8/7] w-full object-cover" />
            <span className="flex flex-1 items-center justify-center px-0.5 py-1.5 text-center text-[11px] leading-tight font-medium">{MODES[mode].label}</span>
            <span className="pointer-events-none absolute top-1.5 right-1.5 grid size-5 scale-75 place-items-center rounded-full bg-accent text-white opacity-0 transition group-has-checked:scale-100 group-has-checked:opacity-100"><Check size={13} strokeWidth={3} /></span>
          </label>
        ))}
      </div>
      <Group title="Movimento">
        <Slider label="Intensidade" {...scaled('intensity')} />
        <Slider label="Frequência" {...scaled('frequency')} />
        <Slider label="Velocidade" {...scaled('speed')} />
      </Group>
      <Group title="Piscadas">
        <Slider label="Piscar a cada" unit="s" min={ANIMATION_LIMITS.blinkInterval[0]} max={ANIMATION_LIMITS.blinkInterval[1]} neutral={DEFAULT_ANIMATION.blinkInterval} fromStart
          value={animation.blinkInterval} disabled={!canAnimate} onChange={(blinkInterval) => updateAnimation({ blinkInterval })} />
        <Slider label="Velocidade da piscada" {...scaled('blinkSpeed')} />
      </Group>
    </>
  );
}
