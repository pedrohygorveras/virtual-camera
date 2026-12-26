import { copyFile, open, readFile, rename } from 'node:fs/promises';

/**
 * Arquivo JSON com gravação atômica. A versão anterior fica em `.bak` e é usada
 * se o arquivo principal estiver ilegível (queda de energia, disco cheio).
 */
export class JsonFile {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  /** `undefined` quando não existe nenhuma versão legível. */
  async read(): Promise<unknown> {
    for (const path of [this.path, `${this.path}.bak`]) {
      try {
        return JSON.parse(await readFile(path, 'utf8')) as unknown;
      } catch {
        /* tenta a próxima cópia */
      }
    }
    return undefined;
  }

  /** As gravações são enfileiradas para nunca se sobreporem. */
  write(value: unknown): Promise<void> {
    const text = JSON.stringify(value, null, 1);
    const task = this.queue.then(() => this.replace(text));
    this.queue = task.catch(() => undefined);
    return task;
  }

  /** Espera as gravações pendentes. */
  flush(): Promise<void> {
    return this.queue;
  }

  private async replace(text: string): Promise<void> {
    const temporary = `${this.path}.tmp`;
    const file = await open(temporary, 'w');
    try {
      await file.writeFile(text, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      JSON.parse(await readFile(this.path, 'utf8'));
      await copyFile(this.path, `${this.path}.bak`);
    } catch {
      /* primeira gravação ou arquivo corrompido: preserva o .bak existente */
    }
    await rename(temporary, this.path);
  }
}
