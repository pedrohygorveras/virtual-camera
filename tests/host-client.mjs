// Cliente mínimo do protocolo do camera-host, usado nos testes manuais e automatizados.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';

const HOST = path.resolve(import.meta.dirname, '../build/native/camera-host.exe');

export function solidNv12(w, h, [y, u, v]) {
  const frame = Buffer.alloc((w * h * 3) / 2, y);
  for (let i = w * h; i < frame.length; i += 2) { frame[i] = u; frame[i + 1] = v; }
  return frame;
}

export class HostClient {
  constructor() {
    this.child = spawn(HOST, [], { windowsHide: true });
    this.events = [];
    this.waiters = [];
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const event = JSON.parse(line);
      const index = this.waiters.findIndex((w) => w.names.includes(event.event));
      if (index >= 0) this.waiters.splice(index, 1)[0].resolve(event);
      else this.events.push(event);
    });
  }
  wait(...names) {
    const index = this.events.findIndex((e) => names.includes(e.event));
    if (index >= 0) return Promise.resolve(this.events.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`tempo esgotado: ${names}`)), 20000);
      this.waiters.push({ names, resolve: (e) => { clearTimeout(timer); resolve(e); } });
    });
  }
  send(type, ...parts) {
    const body = Buffer.concat(parts);
    const header = Buffer.alloc(8);
    header.writeUInt32LE(type, 0);
    header.writeUInt32LE(body.length, 4);
    this.child.stdin.write(Buffer.concat([header, body]));
  }
  start(w, h, fps, nv12) {
    const format = Buffer.alloc(12);
    [w, h, fps].forEach((n, i) => format.writeUInt32LE(n, i * 4));
    this.send(1, format, nv12);
    return this.wait('started', 'error');
  }
  frame(nv12) { this.send(2, nv12); return this.wait('frame', 'error'); }
  stop() { this.send(3); return this.wait('stopped'); }
  close() { return new Promise((r) => { this.child.once('exit', r); this.child.stdin.end(); }); }
}
