import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { Library } from '../storage/library.ts';
import type { AnimationMode, AnimationSettings } from '../storage/types.ts';
import { ANIMATION_MODES, DEFAULT_ANIMATION, FACE_VERSION, LANDMARK_COUNT, fromScale, parseFaceAnalysis, sanitizeSettings, toScale } from '../storage/validation.ts';
import { BLINK_VARIATION, FaceAnimator, type Pose, POSE_LIMITS } from '../ui/lib/face/animator.ts';
import { mergeFaces, regions, summarize } from '../ui/lib/face/faces.ts';
import { buildRig, curveAt, CURVE_SIZE, FIELD_SIZE, turnRatio } from '../ui/lib/face/rig.ts';

const FPS = 30;
const NAMES = Object.keys(POSE_LIMITS) as (keyof Pose)[];
const avatar = JSON.parse(await readFile(path.join(import.meta.dirname, 'fixtures/avatar-face.json'), 'utf8')) as { landmarks: number[] };

/** Gerador com semente: o teste vê sempre a mesma sequência. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const settings = (change: Partial<AnimationSettings>): AnimationSettings => ({ ...DEFAULT_ANIMATION, enabled: true, ...change });
function record(change: Partial<AnimationSettings>, seconds = 90, seed = 7): Pose[] {
  const animator = new FaceAnimator(settings(change), seeded(seed));
  return Array.from({ length: seconds * FPS }, () => animator.update(1 / FPS));
}
const span = (poses: Pose[], name: keyof Pose) => Math.max(...poses.map((p) => p[name])) - Math.min(...poses.map((p) => p[name]));
const peak = (poses: Pose[], name: keyof Pose) => Math.max(...poses.map((p) => p[name]));
/** Quantas vezes o canal sobe acima do limite. */
const rises = (poses: Pose[], name: keyof Pose, level: number) => poses.filter((p, i) => i > 0 && p[name] >= level && poses[i - 1]![name] < level).length;

describe('comportamentos', () => {
  it.each(ANIMATION_MODES)('%s: respeita os limites, pisca e nunca dá salto', (mode) => {
    for (const seed of [1, 2, 3]) {
      const poses = record({ mode, intensity: 150, frequency: 200, speed: 150 }, 60, seed);
      // Junta as falhas e confere uma vez: um expect por valor levaria meio minuto.
      const problems: string[] = [];
      for (const [i, pose] of poses.entries()) for (const name of NAMES) {
        const limit = name === 'lid' ? 1 : POSE_LIMITS[name] + 1e-9;
        if (!(Math.abs(pose[name]) <= limit)) problems.push(`${name} fora do limite no quadro ${i}`);
        // Olhar e pálpebra são rápidos de verdade; o resto do corpo não.
        const quick = name.startsWith('gaze') || name === 'lid';
        if (i > 0 && !quick && Math.abs(pose[name] - poses[i - 1]![name]) > POSE_LIMITS[name] * 0.32) problems.push(`${name} saltou no quadro ${i}`);
      }
      expect(problems).toEqual([]);
      // Pisca, mas pouco, mesmo com frequência e velocidade no máximo.
      const blinks = poses.flatMap((p, i) => (i > 0 && p.lid >= 0.7 && poses[i - 1]!.lid < 0.7 ? [i / FPS] : []));
      expect(blinks.length).toBeGreaterThanOrEqual(4);
      expect(blinks.length).toBeLessThanOrEqual(9);
      expect(Math.min(...blinks.slice(1).map((t, i) => t - blinks[i]!))).toBeGreaterThanOrEqual(DEFAULT_ANIMATION.blinkInterval * BLINK_VARIATION[0] - 0.1);
    }
  });

  it('cada modo faz o movimento que o nome promete', () => {
    const run = Object.fromEntries(ANIMATION_MODES.map((mode) => [mode, [1, 2, 3].flatMap((seed) => record({ mode }, 90, seed))])) as Record<AnimationMode, Pose[]>;
    const mean = (mode: AnimationMode, name: keyof Pose) => run[mode].reduce((sum, p) => sum + p[name], 0) / run[mode].length;
    expect(span(run.natural, 'lift')).toBeGreaterThan(0.01); // respiração
    expect(span(run.natural, 'yaw')).toBeGreaterThan(0.03);
    expect(peak(run.natural, 'smile') + peak(run.natural, 'raise') + peak(run.natural, 'furrow')).toBe(0); // relaxada
    // Olhar estável: na maior parte do tempo os olhos seguem a tela, já descontado o giro da cabeça.
    const steady = (mode: AnimationMode) => run[mode].filter((p) => Math.abs(p.gazeX + 2.6 * p.yaw) < 0.12).length / run[mode].length;
    expect(steady('natural')).toBeGreaterThan(0.9);
    expect(steady('attentive')).toBeGreaterThan(0.9);
    expect(steady('thinking')).toBeLessThan(0.8);
    expect(peak(run.attentive, 'raise')).toBeGreaterThan(0.6);
    expect(Math.min(...run.attentive.slice(FPS * 2).map((p) => p.raise))).toBeLessThan(0.3); // não congela a sobrancelha no alto
    expect(span(run.attentive, 'roll')).toBeGreaterThan(0.06); // inclina para os dois lados
    expect(span(run.thinking, 'gazeX')).toBeGreaterThan(0.8);
    expect(span(run.thinking, 'gazeY')).toBeGreaterThan(0.5);
    expect(peak(run.thinking, 'furrow')).toBeGreaterThan(0.4);
    expect(peak(run.positive, 'smile')).toBeGreaterThan(0.6);
    expect(mean('positive', 'smile')).toBeGreaterThan(0.2);
    expect(rises(run.positive, 'pitch', 0.03)).toBeGreaterThan(15); // acenos em 4,5 minutos
  });

  it.each(ANIMATION_MODES)('%s: varia, sem repetir a mesma sequência nem parar', (mode) => {
    const poses = record({ mode }, 240);
    // Compara a trajetória da cabeça com ela mesma atrasada: um ciclo fixo daria correlação perto de 1.
    const yaw = poses.map((p) => p.yaw + p.roll + p.pitch);
    const average = yaw.reduce((a, b) => a + b, 0) / yaw.length;
    const wave = yaw.map((v) => v - average);
    const power = wave.reduce((a, b) => a + b * b, 0) / wave.length;
    for (let lag = 5 * FPS; lag <= 60 * FPS; lag += 5) {
      let sum = 0;
      for (let i = lag; i < wave.length; i++) sum += wave[i]! * wave[i - lag]!;
      expect(sum / (wave.length - lag) / power, `atraso de ${lag / FPS} s`).toBeLessThan(0.6);
    }
    // Nenhum trecho de um segundo fica congelado.
    for (let i = FPS * 2; i + FPS < poses.length; i += FPS) expect(NAMES.reduce((sum, name) => sum + span(poses.slice(i, i + FPS), name), 0)).toBeGreaterThan(0.003);
  });

  it('intensidade, frequência e velocidade mudam o resultado', () => {
    expect(peak(record({ mode: 'positive', intensity: 40 }), 'smile')).toBeLessThan(peak(record({ mode: 'positive' }), 'smile') * 0.6);
    const nods = (change: Partial<AnimationSettings>) => [1, 2, 3, 4].reduce((sum, seed) => sum + rises(record({ mode: 'positive', ...change }, 300, seed), 'pitch', 0.03), 0);
    expect(nods({ frequency: 200 })).toBeGreaterThan(nods({ frequency: 50 }) * 1.5);
    const fastest = (speed: number) => { const p = record({ mode: 'positive', speed }); return Math.max(...p.slice(1).map((v, i) => Math.abs(v.pitch - p[i]!.pitch))); };
    expect(fastest(150)).toBeGreaterThan(fastest(50) * 1.3);
  });

  it('intervalo e velocidade da piscada obedecem aos controles, sem depender dos outros', () => {
    const count = (change: Partial<AnimationSettings>) => rises(record({ mode: 'natural', ...change }, 300), 'lid', 0.7);
    expect(count({ blinkInterval: 4 })).toBeGreaterThan(60);
    expect(count({ blinkInterval: 20 })).toBeLessThan(20);
    expect(Math.abs(count({ frequency: 200, speed: 150 }) - count({}))).toBeLessThanOrEqual(3); // só o sorteio muda
    const closing = (blinkSpeed: number) => record({ mode: 'natural', blinkSpeed }, 300).filter((p) => p.lid > 0.2).length;
    expect(closing(50)).toBeGreaterThan(closing(150) * 2);
    // Encurtar o intervalo vale na hora.
    const animator = new FaceAnimator(settings({ mode: 'natural', blinkInterval: 30 }), seeded(1));
    for (let i = 0; i < 10 * FPS; i++) animator.update(1 / FPS);
    animator.configure(settings({ mode: 'natural', blinkInterval: 3 }));
    expect(peak(Array.from({ length: 5 * FPS }, () => animator.update(1 / FPS)), 'lid')).toBeGreaterThan(0.7);
  });

  it('a escala da tela vai de 0 a 100, com o padrão em 50', () => {
    expect([0, 50, 100].map((n) => fromScale('intensity', n))).toEqual([0, 100, 150]);
    expect([0, 50, 100].map((n) => fromScale('frequency', n))).toEqual([50, 100, 200]);
    for (let n = 0; n <= 100; n++) expect(toScale('frequency', fromScale('frequency', n))).toBeCloseTo(n);
    expect(peak(record({ mode: 'positive', intensity: 0 }), 'smile')).toBe(0);
  });

  it('trocar de modo não dá salto, e desligar volta ao rosto original', () => {
    const animator = new FaceAnimator(settings({ mode: 'positive' }), seeded(5));
    let previous = animator.update(0);
    for (let i = 0; i < 900; i++) {
      if (i % 45 === 0) animator.configure(settings({ mode: ANIMATION_MODES[(i / 45) % ANIMATION_MODES.length]! }));
      const pose = animator.update(1 / FPS);
      for (const name of ['yaw', 'pitch', 'roll', 'smile', 'raise', 'furrow', 'sway'] as const) {
        expect(Math.abs(pose[name] - previous[name]), name).toBeLessThan(POSE_LIMITS[name] * 0.32);
      }
      previous = pose;
    }
    animator.release();
    let steps = 0;
    while (!animator.finished && steps++ < 60) previous = animator.update(1 / FPS);
    expect(animator.finished).toBe(true);
    for (const name of NAMES) expect(Math.abs(previous[name])).toBe(0);
    animator.configure(settings({}));
    expect(animator.finished).toBe(false);
  });

  it('aguenta pausa longa entre quadros', () => {
    const animator = new FaceAnimator(settings({}), seeded(1));
    animator.update(1 / FPS);
    for (const name of NAMES) expect(Number.isFinite(animator.update(3600)[name])).toBe(true);
  });
});

describe('preparação do rosto', () => {
  const rig = buildRig(avatar.landmarks, { width: 1672, height: 941 });

  it('mede olhos e pálpebras no avatar', () => {
    expect(turnRatio(avatar.landmarks)).toBeLessThan(1.5);
    expect(rig.eyes[0].center[0]).toBeLessThan(0);
    expect(rig.eyes[1].center[0]).toBeGreaterThan(0);
    for (let row = 0; row < 2; row++) {
      const middle = (row * CURVE_SIZE + CURVE_SIZE / 2) * 4;
      const [anchor, up, low, travel] = rig.curves.slice(middle, middle + 4);
      expect(anchor).toBeLessThan(up!);
      expect(low! - up!).toBeGreaterThan(0.15);
      expect(travel).toBeGreaterThanOrEqual(low! - up! - 1e-6);
    }
  });

  it('os campos são finitos, limitados e zeram nas bordas', () => {
    for (const map of [rig.relief, rig.mouth]) {
      expect(map.every((n) => Number.isFinite(n) && Math.abs(n) < 1)).toBe(true);
      for (let i = 0; i < FIELD_SIZE; i++) for (let c = 1; c < 4; c++) expect(Math.abs(map[i * 4 + c]!)).toBeLessThan(1e-3);
    }
  });

  it('a curva passa pelos pontos sem ondular', () => {
    const points = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 0 }];
    for (const p of points) expect(curveAt(points, p.x)).toBeCloseTo(p.y);
    for (let x = 0; x <= 3; x += 0.05) expect(curveAt(points, x)).toBeLessThanOrEqual(1 + 1e-9);
  });
});

describe('contagem de rostos', () => {
  const moved = (dx: number, scale = 1) => avatar.landmarks.map((n, i) => (i % 3 === 0 ? n * scale + dx : n * scale));

  it('junta o mesmo rosto e separa rostos diferentes', () => {
    expect(mergeFaces([moved(0), moved(0.01), moved(0.005, 0.98)])).toHaveLength(1);
    expect(mergeFaces([moved(-0.3), moved(0.3)])).toHaveLength(2);
    expect(summarize([]).status).toBe('none');
    expect(summarize([moved(-0.3), moved(0.3)])).toEqual({ version: FACE_VERSION, status: 'multiple', landmarks: [] });
    expect(summarize([avatar.landmarks]).landmarks).toHaveLength(LANDMARK_COUNT * 3);
  });

  it('recusa rosto de perfil', () => {
    const profile = [...avatar.landmarks];
    profile[3] = profile[454 * 3]! - 0.005; // ponta do nariz junto da lateral
    expect(summarize([profile]).status).toBe('profile');
  });

  it('as regiões cobrem a imagem sem sair dela', () => {
    for (const r of regions(1000, 500)) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(1000.001);
      expect(r.y + r.height).toBeLessThanOrEqual(500.001);
    }
  });
});

describe('persistência da detecção', () => {
  it('guarda, recupera, valida e apaga junto com a imagem', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'camera-virtual-face-'));
    const library = new Library(path.join(base, 'library'));
    await library.load();
    await sharp({ create: { width: 40, height: 40, channels: 3, background: 'red' } }).png().toFile(path.join(base, 'a.png'));
    const { id, avatar: confirmed } = (await library.import([path.join(base, 'a.png')])).imported[0]!;
    expect(confirmed).toBe(false);
    expect(await library.getFace(id)).toBeNull();
    const face = summarize([avatar.landmarks]);
    await library.saveFace(id, face);
    await library.setAvatar(id, true);
    const other = new Library(path.join(base, 'library'));
    await other.load();
    expect(await other.getFace(id)).toEqual(face);
    expect(other.get(id)!.avatar).toBe(true);
    await expect(other.saveFace(id, { version: FACE_VERSION, status: 'single', landmarks: [1] })).rejects.toThrow('inválida');
    await expect(other.saveFace('../fora', face)).rejects.toThrow();
    await other.remove(id);
    await expect(readFile(path.join(base, 'library/faces', `${id}.json`))).rejects.toThrow();
    await rm(base, { recursive: true, force: true, maxRetries: 5 });
  });

  it('descarta análise de outra versão e corrige configurações', () => {
    expect(parseFaceAnalysis({ version: FACE_VERSION + 1, status: 'none' })).toBeNull();
    expect(parseFaceAnalysis({ version: FACE_VERSION, status: 'single', landmarks: Array(LANDMARK_COUNT * 3).fill(NaN) })).toBeNull();
    expect(parseFaceAnalysis({ version: FACE_VERSION, status: 'multiple', landmarks: [1, 2] })).toEqual({ version: FACE_VERSION, status: 'multiple', landmarks: [] });
    expect(sanitizeSettings({ animation: { enabled: 1, mode: 'x', intensity: 999, speed: 0, blinkInterval: 1 } }).animation).toEqual({ enabled: false, mode: 'natural', intensity: 150, frequency: 100, speed: 50, blinkInterval: 3, blinkSpeed: 100 });
    expect(sanitizeSettings({}).animation).toEqual(DEFAULT_ANIMATION);
    expect(DEFAULT_ANIMATION.mode).toBe('natural');
    // Modos da versão 1.1: os removidos viram Escuta natural, sem perder os controles.
    for (const mode of ['relaxed', 'agreeing', 'reading', 'smiling', 'focused', 'posture', 'interested']) expect(sanitizeSettings({ animation: { enabled: true, mode, intensity: 80 } }).animation).toMatchObject({ enabled: true, mode: 'natural', intensity: 80 });
    for (const mode of ANIMATION_MODES) expect(sanitizeSettings({ animation: { mode } }).animation.mode).toBe(mode);
  });
});
