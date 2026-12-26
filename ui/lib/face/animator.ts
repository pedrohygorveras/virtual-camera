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

interface Step { to: Target; hold: number; blink?: boolean }
type Random = () => number;
interface Dice { range(min: number, max: number): number; side(): number; chance(p: number): boolean }

const GESTURES = {
  settle: (d: Dice): Step[] => [{ to: { yaw: d.range(-0.03, 0.03), pitch: d.range(-0.012, 0.018), roll: d.range(-0.012, 0.012) }, hold: d.range(1.5, 3.5) }],

  glance: (d: Dice): Step[] => {
    const steps: Step[] = [];
    for (let i = Math.round(d.range(1, 3)); i > 0; i--) {
      const gazeX = d.range(-0.32, 0.32);
      steps.push({ to: { gazeX, gazeY: d.range(-0.12, 0.2), yaw: gazeX * 0.04 }, hold: d.range(0.5, 1.6) });
    }
    return steps;
  },

  nod: (d: Dice): Step[] => {
    const steps: Step[] = [];
    let depth = d.range(0.055, 0.08);
    for (let i = Math.round(d.range(2, 3)); i > 0; i--, depth *= 0.72) {
      steps.push({ to: { pitch: depth, smile: 0.12 }, hold: d.range(0.24, 0.32) }, { to: { pitch: -0.012, smile: 0.12 }, hold: d.range(0.22, 0.3) });
    }
    return steps;
  },

  /** Fixações da esquerda para a direita e volta rápida ao começo da linha seguinte. */
  read: (d: Dice): Step[] => {
    const steps: Step[] = [];
    const lines = Math.round(d.range(2, 4));
    for (let line = 0; line < lines; line++) {
      const stops = Math.round(d.range(4, 6));
      for (let i = 0; i < stops; i++) {
        const gazeX = -0.5 + (i / (stops - 1)) * d.range(0.85, 1);
        steps.push({ to: { gazeX, gazeY: 0.05 + line * 0.13, yaw: gazeX * 0.03, pitch: 0.008 + line * 0.004 }, hold: d.range(0.2, 0.36), blink: i === 0 && line > 0 && d.chance(0.35) });
      }
    }
    return steps;
  },

  think: (d: Dice): Step[] => {
    const side = d.side();
    const down = d.chance(0.6);
    const to: Target = { gazeX: side * d.range(0.5, 0.85), gazeY: down ? d.range(0.45, 0.75) : d.range(-0.35, -0.15), yaw: side * 0.045, pitch: down ? 0.035 : -0.015, roll: side * 0.014, furrow: 0.4 };
    return [{ to, hold: d.range(1.4, 2.8), blink: true }, { to: { furrow: 0.12 }, hold: 0.3, blink: true }];
  },

  smile: (d: Dice): Step[] => {
    const smile = d.range(0.7, 1);
    return [{ to: { smile, squint: 0.35 * smile, raise: 0.12, pitch: -0.008 }, hold: d.range(1.6, 3) }, { to: { smile: smile * 0.4, squint: 0.1 }, hold: 0.7 }];
  },

  focus: (d: Dice): Step[] => {
    const side = d.side();
    return [{ to: { furrow: d.range(0.75, 1), squint: 0.35, lid: 0.1, roll: side * d.range(0.028, 0.042), pitch: 0.022, yaw: side * 0.015, shiftY: 0.01 }, hold: d.range(2.2, 4) }];
  },

  /** A nova posição demora a voltar: é assim que alguém se ajeita na cadeira. */
  posture: (d: Dice): Step[] => {
    const side = d.side();
    const end: Target = { sway: side * d.range(0.025, 0.045), shiftX: side * d.range(0.03, 0.05), tilt: side * d.range(0.006, 0.014), roll: -side * d.range(0.008, 0.02), yaw: -side * 0.02 };
    return [{ to: { ...end, lift: 0.035, shiftY: -0.02, pitch: -0.012 }, hold: d.range(0.7, 1.1), blink: d.chance(0.5) }, { to: { ...end, lift: 0.004 }, hold: d.range(2.5, 4.5) }];
  },

  interest: (d: Dice): Step[] => {
    const side = d.side();
    return [{ to: { raise: d.range(0.75, 1), roll: side * d.range(0.03, 0.045), yaw: side * 0.02, pitch: -0.012, smile: 0.2, shiftY: 0.008 }, hold: d.range(1.3, 2.4) }];
  },
} satisfies Record<string, (dice: Dice) => Step[]>;
type Gesture = keyof typeof GESTURES;

interface Behavior {
  /** Expressão de fundo, mantida entre os gestos. */
  base: Target;
  gestures: readonly Gesture[];
  /** Intervalo entre gestos, em segundos. */
  gap: readonly [number, number];
  /** Quanto a cabeça oscila sozinha. */
  drift: number;
  /** Faixa sorteada para a intensidade de cada gesto. */
  strength: readonly [number, number];
}

const BEHAVIORS: Record<AnimationMode, Behavior> = {
  relaxed: { base: { lid: 0.05 }, gestures: ['settle'], gap: [3, 7], drift: 1, strength: [0.7, 1] },
  attentive: { base: { raise: 0.14, squint: 0.08 }, gestures: ['glance'], gap: [1, 3.2], drift: 0.6, strength: [0.7, 1] },
  agreeing: { base: { smile: 0.08 }, gestures: ['nod'], gap: [2, 5], drift: 0.7, strength: [0.7, 1] },
  reading: { base: { squint: 0.08 }, gestures: ['read'], gap: [0.4, 1.6], drift: 0.6, strength: [0.85, 1] },
  thinking: { base: {}, gestures: ['think'], gap: [2.5, 5.5], drift: 0.8, strength: [0.75, 1] },
  smiling: { base: { smile: 0.1 }, gestures: ['smile'], gap: [2.5, 6], drift: 0.8, strength: [0.7, 1] },
  focused: { base: { furrow: 0.25, squint: 0.12 }, gestures: ['focus'], gap: [1.5, 4], drift: 0.6, strength: [0.75, 1] },
  posture: { base: {}, gestures: ['posture'], gap: [2, 5], drift: 0.9, strength: [0.7, 1] },
  interested: { base: { raise: 0.1 }, gestures: ['interest'], gap: [2, 5], drift: 0.7, strength: [0.75, 1] },
  natural: { base: { raise: 0.05 }, gestures: ['settle', 'glance', 'nod', 'read', 'think', 'smile', 'focus', 'posture', 'interest'], gap: [1.2, 4.5], drift: 0.9, strength: [0.55, 1] },
};

const BLINK = { close: 0.075, hold: 0.035, open: 0.17 };
/** O intervalo escolhido varia nesta faixa, para não parecer um relógio. Nem um gesto que pede piscada fura o mínimo. */
export const BLINK_VARIATION = [0.7, 1.3] as const;
const smooth = (t: number) => t * t * (3 - 2 * t);

export const NEUTRAL_POSE: Readonly<Pose> = Object.fromEntries(NAMES.map((n) => [n, 0])) as unknown as Pose;

/**
 * Mecanismo único dos dez comportamentos: cada modo só escolhe alvos, e molas criticamente amortecidas levam o
 * rosto até eles. Por isso trocar de modo ou desligar no meio de um gesto nunca causa salto.
 */
export class FaceAnimator {
  private readonly value: Pose = { ...NEUTRAL_POSE };
  private readonly velocity: Pose = { ...NEUTRAL_POSE };
  private settings: AnimationSettings;
  private readonly dice: Dice;
  private readonly phases: number[];
  private steps: Step[] = [];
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
      const goal = ((behavior.base[name] ?? 0) + (target[name] ?? 0) * this.strength) * amount;
      this.spring(name, Math.min(max, Math.max(-max, goal)), name.startsWith('gaze') ? dt : dt * pace, tau);
    }
    return this.compose(behavior, dt, dt * calm, amount);
  }

  private nextTarget(behavior: Behavior, dt: number, frequency: number): Target {
    const step = this.steps[0];
    if (step) {
      step.hold -= dt;
      if (step.hold > 0) return step.to;
      this.steps.shift();
      if (this.steps[0]?.blink) this.startBlink();
      if (this.steps[0]) return this.steps[0].to;
      this.wait = this.dice.range(...behavior.gap) / frequency;
      return {};
    }
    this.wait -= dt;
    if (this.wait > 0) return {};
    const options = behavior.gestures.filter((g) => behavior.gestures.length === 1 || g !== this.last);
    this.last = options[Math.min(options.length - 1, Math.floor(this.dice.range(0, options.length)))]!;
    this.strength = this.dice.range(...behavior.strength);
    this.steps = GESTURES[this.last](this.dice);
    if (this.steps[0]!.blink) this.startBlink();
    return this.steps[0]!.to;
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
    // Os olhos continuam na tela enquanto a cabeça se mexe.
    pose.gazeX += 0.02 * noise(7, 0.5) - 2.6 * pose.yaw;
    pose.gazeY += 0.02 * noise(2, 0.45) - 2.6 * pose.pitch;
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
