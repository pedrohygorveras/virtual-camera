import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { CameraState, FrameFormat } from '../storage/types.ts';

const START = 1, FRAME = 2, STOP = 3;
const TIMEOUT_MS = 20_000;

interface HostEvent { event: string; stage?: string; code?: string }

/** Controla o camera-host.exe, dono da câmera virtual. O processo só existe enquanto é necessário. */
export class CameraService {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending: { names: string[]; resolve: (e: HostEvent) => void; reject: (e: Error) => void } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  state: CameraState = { status: 'stopped' };

  constructor(private readonly hostPath: string, private readonly onState: (state: CameraState) => void) {}

  start(format: FrameFormat, nv12: Buffer): Promise<void> {
    return this.enqueue(async () => {
      this.setState({ status: 'starting' });
      const header = Buffer.alloc(12);
      header.writeUInt32LE(format.width, 0);
      header.writeUInt32LE(format.height, 4);
      header.writeUInt32LE(format.fps, 8);
      try {
        const reply = await this.request(START, ['started'], header, nv12);
        this.setState(reply.event === 'started' ? { status: 'live', format } : describeFailure(reply));
      } catch {
        this.kill();
        this.setState({ status: 'error', message: 'O componente da câmera não respondeu. Tente iniciar de novo.' });
      }
    });
  }

  /** Troca o quadro transmitido. Quadros de um formato antigo são descartados. */
  frame(nv12: Buffer): Promise<void> {
    return this.enqueue(async () => {
      if (this.state.status !== 'live') return;
      const { width, height } = this.state.format;
      if (nv12.length !== (width * height * 3) / 2) return;
      await this.request(FRAME, ['frame'], nv12);
    });
  }

  stop(): Promise<void> {
    return this.enqueue(async () => {
      if (this.child) {
        await this.request(STOP, ['stopped']).catch(() => undefined);
        this.kill();
      }
      this.setState({ status: 'stopped' });
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private request(type: number, names: string[], ...parts: Buffer[]): Promise<HostEvent> {
    const child = this.child ?? this.launch();
    const size = parts.reduce((total, p) => total + p.length, 0);
    const header = Buffer.alloc(8);
    header.writeUInt32LE(type, 0);
    header.writeUInt32LE(size, 4);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => settle(() => reject(new Error('timeout'))), TIMEOUT_MS);
      const settle = (done: () => void) => { clearTimeout(timer); this.pending = null; done(); };
      this.pending = {
        names: [...names, 'error'],
        resolve: (e) => settle(() => resolve(e)),
        reject: (e) => settle(() => reject(e)),
      };
      for (const part of [header, ...parts]) child.stdin.write(part);
    });
  }

  private launch(): ChildProcessWithoutNullStreams {
    const child = spawn(this.hostPath, [], { windowsHide: true });
    this.child = child;
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.child !== child) return;
      let event: HostEvent;
      try { event = JSON.parse(line) as HostEvent; } catch { return; }
      if (this.pending?.names.includes(event.event)) this.pending.resolve(event);
      else if (event.event === 'removed') this.fail('O Windows removeu a câmera. Inicie a transmissão novamente.');
    });
    child.stderr.resume();
    child.stdin.on('error', () => undefined); // o evento de saída trata a falha
    const ended = () => {
      if (this.child !== child) return;
      this.fail('O componente da câmera parou de funcionar. Inicie a transmissão novamente.');
    };
    child.once('error', ended);
    child.once('exit', ended);
    return child;
  }

  private fail(message: string): void {
    this.kill();
    if (this.pending) this.pending.reject(new Error(message));
    this.setState({ status: 'error', message });
  }

  /** Fechar a entrada faz o processo remover a câmera e sair; o kill é só garantia. */
  private kill(): void {
    const child = this.child;
    this.child = null;
    if (!child) return;
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 4000);
    child.once('exit', () => clearTimeout(timer));
  }

  private setState(state: CameraState): void {
    this.state = state;
    this.onState(state);
  }
}

function describeFailure({ code = '', stage = '' }: HostEvent): CameraState {
  switch (code.toLowerCase()) {
    case '0x80040154':
      return { status: 'error', message: 'A câmera não está registrada no Windows. Execute o instalador novamente.' };
    case '0x80070005':
      return { status: 'error', message: 'O Windows bloqueou a câmera. Permita o acesso em Privacidade e segurança > Câmera.', action: 'privacy' };
    default:
      return { status: 'error', message: `Não foi possível iniciar a câmera (etapa: ${stage}, código ${code}).` };
  }
}
