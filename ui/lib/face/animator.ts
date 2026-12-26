import type { AnimationMode, AnimationSettings } from '../../../storage/types.ts';

/**
 * Pose do rosto em um instante. Ângulos em radianos, deslocamentos em larguras de rosto, o resto de 0 a 1
 * (olhar de -1 a 1). Positivo: direita da imagem, para baixo; `lift` positivo sobe os ombros.
 */
export interface Pose {
  yaw: number; pitch: number; roll: number;
  shiftX: number; shiftY: number;
  sway: number; lift: number; tilt: number;
  gazeX: number; gazeY: number;
  smile: number; raise: number; furrow: number; squint: number;
  /** Fechamento da pálpebra: 0 como na imagem, 1 fechada. */
  lid: number;
}
type Channel = keyof Pose;
type Target = Partial<Pose>;

/** `tau`: tempo de resposta em segundos. `max`: limite anatômico, que nenhuma intensidade ultrapassa. */
const CHANNELS: Record<Channel, { tau: number; max: number }> = {
  yaw: { tau: 0.15, max: 0.11 }, pitch: { tau: 0.11, max: 0.1 }, roll: { tau: 0.2, max: 0.055 },
  shiftX: { tau: 0.3, max: 0.07 }, shiftY: { tau: 0.3, max: 0.05 },
  sway: { tau: 0.35, max: 0.06 }, lift: { tau: 0.35, max: 0.05 }, tilt: { tau: 0.35, max: 0.025 },
  gazeX: { tau: 0.022, max: 1 }, gazeY: { tau: 0.022, max: 1 },
  smile: { tau: 0.24, max: 1 }, raise: { tau: 0.13, max: 1 }, furrow: { tau: 0.18, max: 1 }, squint: { tau: 0.2, max: 0.8 },
  lid: { tau: 0.12, max: 0.35 },
};
export const POSE_LIMITS = Object.fromEntries(Object.entries(CHANNELS).map(([name, { max }]) => [name, max])) as unknown as Readonly<Pose>;
const NAMES = Object.keys(CHANNELS) as Channel[];

/** `ease`: multiplica o tempo de resposta do corpo. Acima de 1 o movimento é mais lento; os olhos não mudam. */
interface Step { to: Target; hold: number; blink?: boolean; ease?: number }
type Random = () => number;
interface Dice { range(min: number, max: number): number; side(): number; chance(p: number): boolean }

/** Acenos que perdem força, cada um com profundidade e duração próprias. */
function nods(d: Dice, count: number, depth: number, extra: Target): Step[] {
  const steps: Step[] = [];
  for (let i = 0; i < count; i++, depth *= d.range(0.6, 0.85)) {
    steps.push(
      { to: { ...extra, pitch: depth }, hold: d.range(0.26, 0.4), ease: 1.15 },
      { to: { ...extra, pitch: -depth * d.range(0.05, 0.2) }, hold: d.range(0.26, 0.42), ease: 1.3 },
    );
  }
  return steps;
}

const GESTURES = {
  /** Movimento lento e pequeno de cabeça, com os olhos firmes na tela. */
  settle: (d: Dice): Step[] => [{ to: { yaw: d.range(-0.035, 0.035), pitch: d.range(-0.014, 0.02), roll: d.range(-0.018, 0.018) }, hold: d.range(1.6, 3.6), ease: d.range(1.8, 2.8) }],

  /** Os olhos saem da tela por um instante e voltam. */
  glance: (d: Dice): Step[] => {
    const gazeX = d.side() * d.range(0.14, 0.3);
    return [{ to: { gazeX, gazeY: d.range(-0.08, 0.14), yaw: gazeX * 0.05 }, hold: d.range(0.4, 1), ease: 1.5 }];
  },

  acknowledge: (d: Dice): Step[] => nods(d, d.chance(0.35) ? 2 : 1, d.range(0.03, 0.05), {}),

  /** A nova posição demora a voltar: é assim que alguém se ajeita na cadeira. */
  posture: (d: Dice): Step[] => {
    const side = d.side();
    const end: Target = { sway: side * d.range(0.02, 0.04), shiftX: side * d.range(0.022, 0.045), tilt: side * d.range(0.005, 0.013), roll: -side * d.range(0.006, 0.018), yaw: -side * d.range(0.01, 0.025) };
    return [
      { to: { ...end, lift: d.range(0.02, 0.034), shiftY: -0.015, pitch: -0.01 }, hold: d.range(0.8, 1.3), ease: 1.5 },
      { to: { ...end, lift: 0.004 }, hold: d.range(2.5, 5), ease: 1.8 },
    ];
  },

  /** Inclina a cabeça, ergue as sobrancelhas e sustenta o olhar; a sobrancelha relaxa antes da cabeça. */
  lean: (d: Dice): Step[] => {
    const side = d.side();
    const to: Target = { roll: side * d.range(0.03, 0.048), yaw: side * d.range(0.008, 0.028), pitch: d.range(-0.016, 0.008), shiftX: side * d.range(0, 0.018), shiftY: 0.008 };
    const raise = d.range(0.55, 0.85);
    return [{ to: { ...to, raise, smile: d.range(0, 0.15) }, hold: d.range(1.1, 2.2), ease: 1.5 }, { to: { ...to, raise: raise * 0.35 }, hold: d.range(1.4, 3.2), ease: 1.7 }];
  },

  brows: (d: Dice): Step[] => [{ to: { raise: d.range(0.4, 0.75), pitch: d.range(-0.02, -0.006) }, hold: d.range(0.45, 1.1), ease: 1.2 }],

  /** Os olhos saem primeiro e a cabeça vai atrás, devagar, com mais de um ponto de fixação antes de voltar. */
  ponder: (d: Dice): Step[] => {
    const side = d.side();
    const down = d.chance(0.4);
    const body: Target = { yaw: side * d.range(0.025, 0.055), pitch: down ? d.range(0.015, 0.035) : d.range(-0.028, -0.01), roll: side * d.range(-0.012, 0.024), furrow: d.range(0.3, 0.6), squint: d.range(0.1, 0.25) };
    const steps: Step[] = [];
    for (let i = Math.round(d.range(2, 3)); i > 0; i--) {
      steps.push({ to: { ...body, gazeX: side * d.range(0.42, 0.75), gazeY: down ? d.range(0.3, 0.6) : d.range(-0.5, -0.2) }, hold: d.range(0.7, 1.7), ease: 2.4, blink: steps.length === 0 && d.chance(0.6) });
    }
    steps.push({ to: { furrow: body.furrow! * 0.4, roll: body.roll! * 0.5 }, hold: d.range(0.5, 1.2), ease: 2.2, blink: true });
    return steps;
  },

  smile: (d: Dice): Step[] => {
    const smile = d.range(0.5, 0.75);
    const roll = d.range(-0.022, 0.022);
    return [
      { to: { smile, squint: 0.4 * smile, raise: d.range(0.05, 0.2), pitch: d.range(-0.014, 0.004), roll }, hold: d.range(1.8, 3.4), ease: 1.5 },
      { to: { smile: smile * 0.4, squint: 0.1, roll: roll * 0.5 }, hold: d.range(0.7, 1.4), ease: 2.2 },
    ];
  },

  agree: (d: Dice): Step[] => {
    const smile = d.range(0.2, 0.5);
    const extra: Target = { smile, squint: smile * 0.35, roll: d.range(-0.012, 0.012) };
    return [...nods(d, Math.round(d.range(1.5, 3.4)), d.range(0.05, 0.075), extra), { to: extra, hold: d.range(0.5, 1.3), ease: 1.8 }];
  },
} satisfies Record<string, (dice: Dice) => Step[]>;
type Gesture = keyof typeof GESTURES;

interface Behavior {
  /** Expressão de fundo, mantida entre os gestos. Oscila de leve, para não parecer uma máscara. */
  base: Target;
  /** Peso de cada gesto no sorteio. O mesmo gesto nunca sai duas vezes seguidas. */
  gestures: Partial<Record<Gesture, number>>;
  /** Intervalo entre gestos, em segundos. */
  gap: readonly [number, number];
  /** Quanto a cabeça oscila sozinha. */
  drift: number;
  /** Faixa sorteada para a intensidade de cada gesto. */
  strength: readonly [number, number];
}

const BEHAVIORS: Record<AnimationMode, Behavior> = {
  natural: { base: { lid: 0.04 }, gestures: { settle: 5, posture: 2, acknowledge: 1, glance: 1 }, gap: [2, 5.5], drift: 1, strength: [0.7, 1] },
  attentive: { base: { raise: 0.2, squint: 0.06 }, gestures: { lean: 5, brows: 2, acknowledge: 2, settle: 1 }, gap: [1.2, 3.6], drift: 0.7, strength: [0.75, 1] },
  thinking: { base: { furrow: 0.14, squint: 0.06 }, gestures: { ponder: 6, settle: 2, posture: 1 }, gap: [1.2, 3.4], drift: 0.9, strength: [0.75, 1] },
  positive: { base: { smile: 0.24, squint: 0.08, raise: 0.06 }, gestures: { smile: 4, agree: 4, settle: 1, posture: 1 }, gap: [1.4, 4], drift: 0.85, strength: [0.75, 1] },
};

const BLINK = { close: 0.075, hold: 0.035, open: 0.17 };
/** O intervalo escolhido varia nesta faixa, para não parecer um relógio. Nem um gesto que pede piscada fura o mínimo. */
export const BLINK_VARIATION = [0.7, 1.3] as const;
/** Ritmo da volta ao repouso, mais lento que o gesto. */
const REST_EASE = 2;
const smooth = (t: number) => t * t * (3 - 2 * t);

export const NEUTRAL_POSE: Readonly<Pose> = Object.fromEntries(NAMES.map((n) => [n, 0])) as unknown as Pose;

/**
 * Mecanismo único dos quatro comportamentos: cada modo só escolhe alvos, e molas criticamente amortecidas levam o
 * rosto até eles. Por isso trocar de modo ou desligar no meio de um gesto nunca causa salto.
 */
export class FaceAnimator {
  private readonly value: Pose = { ...NEUTRAL_POSE };
  private readonly velocity: Pose = { ...NEUTRAL_POSE };
  private settings: AnimationSettings;
  private readonly dice: Dice;
  private readonly phases: number[];
  private steps: Step[] = [];
  /** Ponto de repouso da cabeça, sorteado a cada gesto: ela nunca volta exatamente ao mesmo lugar. */
  private stance: Target = {};
  private ease = REST_EASE;
  /** Pequeno salto dos olhos em torno do ponto que observam. */
  private readonly saccade = { x: 0, y: 0, wait: 1 };
  private strength = 1;
  private wait = 0.6;
  private last: Gesture | null = null;
  private blinkAt = 3;
  private sinceBlink = Infinity;
  private blinkTime = -1;
  private time = 0;
  private breath = 0;
  /** 0 parado, 1 ativo. Some e volta aos poucos ao desligar e ligar. */
  private presence = 0;
  private active = true;

  constructor(settings: AnimationSettings, random: Random = Math.random) {
    this.settings = settings;
    this.dice = {
      range: (min, max) => min + random() * (max - min),
      side: () => (random() < 0.5 ? -1 : 1),
      chance: (p) => random() < p,
    };
    this.phases = Array.from({ length: 12 }, () => random() * Math.PI * 2);
  }

  configure(settings: AnimationSettings): void {
    if (settings.mode !== this.settings.mode) {
      this.steps = [];
      this.wait = 0.35; // a mudança de modo aparece logo na prévia
      this.last = null;
      this.stance = {};
      this.ease = REST_EASE;
    }
    // Encurtar o intervalo vale já, sem esperar a piscada que estava marcada.
    this.blinkAt = Math.min(this.blinkAt, settings.blinkInterval * BLINK_VARIATION[1]);
    this.settings = settings;
    this.active = true;
  }

  /** Volta à imagem original aos poucos. */
  release(): void { this.active = false; }
  get finished(): boolean { return !this.active && this.presence === 0; }

  update(seconds: number): Pose {
    const dt = Math.min(0.1, Math.max(0, seconds)); // depois de uma pausa, continua de onde parou
    const { mode, intensity, frequency, speed } = this.settings;
    const behavior = BEHAVIORS[mode];
    const pace = speed / 100;
    const calm = Math.sqrt(pace); // respiração e piscada variam menos que os gestos
    this.time += dt * calm;
    this.presence = Math.min(1, Math.max(0, this.presence + (this.active ? dt / 0.6 : -dt / 0.5)));

    const target = this.nextTarget(behavior, dt * pace, frequency / 100);
    const amount = intensity / 100;
    for (const name of NAMES) {
      const { tau, max } = CHANNELS[name];
      const goal = ((behavior.base[name] ?? 0) + (this.stance[name] ?? 0) + (target[name] ?? 0) * this.strength) * amount;
      this.spring(name, Math.min(max, Math.max(-max, goal)), name.startsWith('gaze') ? dt : (dt * pace) / this.ease, tau);
    }
    return this.compose(behavior, dt, dt * calm, amount);
  }

  private nextTarget(behavior: Behavior, dt: number, frequency: number): Target {
    const step = this.steps[0];
    if (step) {
      step.hold -= dt;
      if (step.hold > 0) return step.to;
      this.steps.shift();
      if (this.steps[0]) return this.begin(this.steps[0]);
      this.wait = this.dice.range(...behavior.gap) / frequency;
      this.stance = { yaw: this.dice.range(-0.016, 0.016), pitch: this.dice.range(-0.007, 0.007), roll: this.dice.range(-0.01, 0.01), shiftX: this.dice.range(-0.01, 0.01), sway: this.dice.range(-0.006, 0.006) };
      this.ease = REST_EASE;
      return {};
    }
    this.wait -= dt;
    if (this.wait > 0) return {};
    this.last = this.pick(behavior);
    this.strength = this.dice.range(...behavior.strength);
    this.steps = GESTURES[this.last](this.dice);
    return this.begin(this.steps[0]!);
  }

  private begin(step: Step): Target {
    this.ease = step.ease ?? 1;
    if (step.blink) this.startBlink();
    return step.to;
  }

  private pick(behavior: Behavior): Gesture {
    const options = (Object.entries(behavior.gestures) as [Gesture, number][]).filter(([name]) => name !== this.last);
    let ticket = this.dice.range(0, options.reduce((sum, [, weight]) => sum + weight, 0));
    return (options.find(([, weight]) => (ticket -= weight) < 0) ?? options[0]!)[0];
  }

  /** Solução exata da mola criticamente amortecida: estável com qualquer intervalo entre quadros. */
  private spring(name: Channel, goal: number, dt: number, tau: number): void {
    const offset = this.value[name] - goal;
    const slope = this.velocity[name] + offset / tau;
    const decay = Math.exp(-dt / tau);
    this.value[name] = goal + (offset + slope * dt) * decay;
    this.velocity[name] = (this.velocity[name] - (slope * dt) / tau) * decay;
  }

  private startBlink(): void {
    if (this.blinkTime >= 0 || this.sinceBlink < this.settings.blinkInterval * BLINK_VARIATION[0]) return;
    this.blinkTime = 0;
    this.sinceBlink = 0;
  }

  private blink(dt: number): number {
    this.sinceBlink += dt;
    if (this.blinkTime < 0) {
      this.blinkAt -= dt;
      if (this.blinkAt > 0) return 0;
      this.startBlink();
      if (this.blinkTime < 0) return 0;
    }
    this.blinkTime += dt * (this.settings.blinkSpeed / 100);
    const { close, hold, open } = BLINK;
    const t = this.blinkTime;
    if (t < close) return smooth(t / close);
    if (t < close + hold) return 1;
    if (t < close + hold + open) return 1 - smooth((t - close - hold) / open);
    this.blinkTime = -1;
    this.blinkAt = this.settings.blinkInterval * this.dice.range(...BLINK_VARIATION);
    return 0;
  }

  /** Soma aos gestos o que nunca para: respiração, oscilação involuntária, piscadas e compensação do olhar. */
  private compose(behavior: Behavior, seconds: number, dt: number, amount: number): Pose {
    const wave = (i: number, hz: number) => Math.sin(this.time * hz * Math.PI * 2 + this.phases[i]!);
    const noise = (i: number, hz: number) => (wave(i, hz) + 0.6 * wave(i + 1, hz * 1.73) + 0.35 * wave(i + 2, hz * 2.91)) / 1.95;
    const drift = behavior.drift * amount;
    this.breath += dt * 0.24 * (1 + 0.12 * wave(9, 0.05));
    const cycle = this.breath % 1;
    const breath = (cycle < 0.42 ? smooth(cycle / 0.42) : 1 - smooth((cycle - 0.42) / 0.58)) * amount; // expirar demora mais

    const v = this.value;
    const pose: Pose = { ...v };
    pose.yaw += 0.013 * drift * noise(0, 0.11);
    pose.pitch += 0.009 * drift * noise(3, 0.13) - 0.005 * breath;
    pose.roll += 0.006 * drift * noise(6, 0.09);
    pose.shiftX += 0.006 * drift * noise(4, 0.07);
    pose.shiftY -= 0.008 * breath;
    pose.lift += 0.016 * breath;
    // A expressão de fundo respira junto: um valor fixo por muito tempo parece máscara.
    for (const [i, name] of (['smile', 'raise', 'furrow', 'squint'] as const).entries()) pose[name] += (behavior.base[name] ?? 0) * amount * 0.35 * noise(i * 2, 0.08);
    this.saccade.wait -= dt;
    if (this.saccade.wait <= 0) Object.assign(this.saccade, { x: this.dice.range(-0.045, 0.045), y: this.dice.range(-0.03, 0.03), wait: this.dice.range(0.5, 2.4) });
    // Os olhos continuam na tela enquanto a cabeça se mexe.
    pose.gazeX += this.saccade.x * Math.min(1, amount) + 0.01 * noise(7, 0.5) - 2.6 * pose.yaw;
    pose.gazeY += this.saccade.y * Math.min(1, amount) + 0.01 * noise(2, 0.45) - 2.6 * pose.pitch;
    for (const name of NAMES) {
      const { max } = CHANNELS[name];
      pose[name] = Math.min(max, Math.max(-max, pose[name])) * smooth(this.presence);
    }
    // A pálpebra de cima acompanha o olhar para baixo; a piscada fecha o que falta.
    const resting = pose.lid + Math.max(0, pose.gazeY) * 0.28;
    pose.lid = resting + (1 - resting) * this.blink(seconds) * smooth(this.presence);
    return pose;
  }
}
