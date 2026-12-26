import type { Adjustments } from '../../../storage/types.ts';
import type { Placement, Size } from '../geometry.ts';
import type { Pose } from './animator.ts';
import { CURVE_REACH, CURVE_SIZE, type FaceRig, FIELD_REACH, FIELD_SIZE } from './rig.ts';

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

/**
 * Desenha o quadro final percorrendo o caminho inverso: para cada pixel da saída, desfaz enquadramento, movimento da
 * cabeça e do corpo, expressão e pálpebras, até achar o ponto da imagem original. Assim a pálpebra cobre o olho de
 * verdade, em vez de esmagá-lo, e o que não se mexe sai idêntico ao original.
 */
const WARP = `#version 300 es
precision highp float;
uniform sampler2D uImage, uRelief, uMouth, uCurves;
uniform mat3 uToImage;         // pixel da saída -> pixel da imagem
uniform vec2 uImageSize;
uniform vec4 uSource;          // recorte visível: x, y, direita, base
uniform float uLod;
uniform vec2 uOrigin, uRight;
uniform float uWidth;
uniform vec3 uHead;
uniform float uChin;
uniform vec4 uEyes[2];         // centro e eixo
uniform vec3 uIris[2];
uniform vec4 uTurn;            // yaw, pitch, roll, subida dos ombros
uniform vec4 uMove;            // deslocamento da cabeça (x, y), do corpo e inclinação dos ombros
uniform vec4 uFace;            // sorriso, sobrancelha erguida, franzida, pálpebra de baixo
uniform vec3 uLook;            // olhar (x, y) e fechamento
uniform vec3 uBackground, uColor; // cor de fundo; brilho, contraste e saturação
out vec4 color;

vec2 toFace(vec2 p) { p -= uOrigin; return vec2(dot(p, uRight), dot(p, vec2(-uRight.y, uRight.x))) / uWidth; }
vec2 toImage(vec2 f) { f *= uWidth; return uOrigin + f.x * uRight + f.y * vec2(-uRight.y, uRight.x); }

vec4 field(sampler2D map, vec2 f) {
  vec2 uv = f / ${FIELD_REACH.toFixed(3)} * 0.5 + 0.5;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
  return texture(map, uv) * edge.x * edge.y;
}

/** Quanto cada ponto andou por causa da cabeça e do corpo. */
vec2 bodyMotion(vec2 f) {
  float radius = length(vec2(f.x, f.y - uHead.x) / uHead.yz);
  float head = 1.0 - smoothstep(0.95, 1.8, radius);
  float neck = uChin + 0.42;
  float depth = field(uRelief, f).r;
  vec2 motion = uMove.xy + uTurn.xy * (depth + 0.12) + uTurn.z * vec2(max(neck - f.y, 0.0), f.x);
  float torso = smoothstep(uChin - 0.1, uChin + 0.75, f.y) * (1.0 - smoothstep(1.6, 3.0, abs(f.x)));
  vec2 body = vec2(uMove.z + f.x * uTurn.w * 0.12, uMove.w * clamp(f.x, -2.0, 2.0) - uTurn.w);
  // A borda da imagem fica parada: não existe imagem além dela para mostrar.
  vec2 p = toImage(f);
  vec2 gap = min(p, uImageSize - p) / (0.16 * uWidth);
  float border = smoothstep(0.0, 1.0, min(gap.x, gap.y));
  return (motion * head + body * torso * (1.0 - 0.6 * head)) * border;
}

vec2 expression(vec2 f) {
  vec4 relief = field(uRelief, f);
  return uFace.x * field(uMouth, f).rg + vec2(0.0, uFace.y * relief.g) + uFace.z * relief.ba;
}

/**
 * Pele da pálpebra: t vai da âncora (0) aos cílios (1), e travel é o quanto a pálpebra desce. Só a parte lisa entre a
 * dobra e os cílios estica, como em um olho de verdade. Resolve a inversa por bissecção.
 */
float unfold(float target, float travel) {
  float from = 0.0, to = 1.0;
  for (int i = 0; i < 9; i++) {
    float t = (from + to) * 0.5;
    if (t + travel * smoothstep(0.42, 0.97, t) < target) from = t; else to = t;
  }
  return (from + to) * 0.5;
}

/** Acha a origem na pele de cima, na de baixo e no globo ocular, e devolve quanto do globo aparece. */
float eye(int i, vec2 f, out vec2 skin, out vec2 under, out float join, out vec2 ball, out float shade) {
  skin = under = ball = f; join = 0.0; shade = 1.0;
  vec2 axis = uEyes[i].zw;
  float size = dot(axis, axis);
  vec2 d = f - uEyes[i].xy;
  vec2 e = vec2(dot(d, axis), dot(d, vec2(-axis.y, axis.x))) / size;
  if (abs(e.x) > 0.62 || abs(e.y) > 1.2) return 0.0;
  float row = (float(i) + 0.5) / 2.0;
  #define CURVE(x) texture(uCurves, vec2((x) / ${CURVE_REACH.toFixed(3)} * 0.5 + 0.5, row))
  vec4 c = CURVE(e.x);                     // âncora, pálpebra de cima, de baixo, curso do fechamento
  float opening = max(c.z - c.y, 0.0);
  float travel = c.w * uLook.z * 0.9;
  float high = c.y + travel;
  float low = max(c.z - opening * (0.22 * uFace.w + 0.1 * uLook.z), high);

  float seam = (high + low) * 0.5;
  float pixel = max(exp2(uLod), 1.0) / (uWidth * sqrt(size));
  float above = e.y, below = e.y;
  if (e.y > c.x) {
    float band = max(c.y - c.x, 1e-4);
    above = e.y < high ? c.x + band * unfold((e.y - c.x) / band, travel / band) : c.y;
  }
  float end = c.z + 0.32;
  if (e.y < end) {
    float rim = 0.03 * uLook.z; // esconde o fio de branco do olho que sobra na borda da pálpebra de baixo
    below = end - (0.32 - rim) * clamp((end - e.y) / (end - low), 0.0, 1.0);
  }
  mat2 back = mat2(axis, vec2(-axis.y, axis.x));
  skin = uEyes[i].xy + back * vec2(e.x, above);
  under = uEyes[i].xy + back * vec2(e.x, below);
  join = smoothstep(seam - pixel * 0.75, seam + pixel * 0.75, e.y);

  // A íris desliza e o branco se acomoda até os cantos, que ficam parados.
  vec2 look = uLook.xy * vec2(0.15, uLook.y < 0.0 ? 0.045 : 0.075);
  vec2 iris = uIris[i].xy + look;
  float reach = length((e - iris) * vec2(1.0, 0.8));
  float grip = 1.0 - smoothstep(uIris[i].z * 1.15, uIris[i].z * 1.15 + 0.27, reach);
  grip *= smoothstep(0.5, 0.4, abs(e.x));
  vec2 g = e - look * grip;
  vec4 s = CURVE(g.x);
  float inset = 0.06 * max(s.z - s.y, 0.0);
  // Só vale para o que mudou de lugar: olhando para a frente, o olho sai idêntico ao original.
  g.y = mix(g.y, clamp(g.y, s.y + inset, max(s.z - inset, s.y + inset)), step(1e-5, length(look) * grip));
  ball = uEyes[i].xy + back * g;

  shade = 1.0 - 0.4 * min(uLook.z * 5.0, 1.0) * exp(-max(e.y - high, 0.0) / 0.05); // sombra dos cílios
  float shown = smoothstep(high - pixel * 0.5, high + pixel * 0.5, e.y) * (1.0 - smoothstep(low - pixel * 0.5, low + pixel * 0.5, e.y));
  return shown * step(1e-3, low - high);
}

vec4 sampleImage(vec2 p) { return textureLod(uImage, p / uImageSize, uLod); }

void main() {
  vec2 p = (uToImage * vec3(gl_FragCoord.xy, 1.0)).xy;
  float texel = exp2(uLod);
  vec2 inside = clamp(min(p - uSource.xy, uSource.zw - p) / texel + 0.5, 0.0, 1.0);
  float coverage = inside.x * inside.y;
  vec4 image = vec4(0.0);
  if (coverage > 0.0) {
    vec2 f = toFace(p), q = f;
    for (int i = 0; i < 4; i++) q = f - bodyMotion(q);
    f = q;
    if (max(abs(f.x), abs(f.y)) < 1.0) {
      for (int i = 0; i < 3; i++) q = f - expression(q);
      vec2 skin, under, ball;
      float join, shade;
      float shown = eye(q.x < (uEyes[0].x + uEyes[1].x) * 0.5 ? 0 : 1, q, skin, under, join, ball, shade);
      image = sampleImage(toImage(join < 1.0 ? skin : under));
      if (join > 0.0 && join < 1.0) image = mix(image, sampleImage(toImage(under)), join);
      if (shown > 0.0) {
        vec4 globe = sampleImage(toImage(ball));
        image = mix(image, vec4(globe.rgb * shade, globe.a), shown);
      }
    } else image = sampleImage(toImage(q));
    image *= coverage;
  }
  // Mesma ordem e fórmulas de filter: brightness() contrast() saturate() do canvas.
  vec3 rgb = image.a > 0.0 ? image.rgb / image.a : vec3(0.0);
  rgb = clamp(rgb * uColor.x, 0.0, 1.0);
  rgb = clamp((rgb - 0.5) * uColor.y + 0.5, 0.0, 1.0);
  rgb = clamp(mix(vec3(dot(rgb, vec3(0.213, 0.715, 0.072))), rgb, uColor.z), 0.0, 1.0);
  color = vec4(mix(uBackground, rgb, image.a), 1.0);
}`;

/** Mesma conta de nv12.ts, feita na GPU: cada pixel de saída leva quatro bytes. */
const NV12 = `#version 300 es
precision highp float;
uniform sampler2D uFrame;
out vec4 bytes;
vec3 rgb(ivec2 p) { return floor(texelFetch(uFrame, p, 0).rgb * 255.0 + 0.5); }
float luma(ivec2 p) { return floor((dot(rgb(p), vec3(66.0, 129.0, 25.0)) + 4224.0) / 256.0); }
vec2 chroma(ivec2 p) {
  vec3 s = rgb(p) + rgb(p + ivec2(1, 0)) + rgb(p + ivec2(0, 1)) + rgb(p + ivec2(1, 1));
  return floor((vec2(dot(s, vec3(-38.0, -74.0, 112.0)), dot(s, vec3(112.0, -94.0, -18.0))) + 131584.0) / 1024.0);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int height = textureSize(uFrame, 0).y;
  int x = at.x * 4;
  if (at.y < height) bytes = vec4(luma(ivec2(x, at.y)), luma(ivec2(x + 1, at.y)), luma(ivec2(x + 2, at.y)), luma(ivec2(x + 3, at.y)));
  else { int y = (at.y - height) * 2; bytes = vec4(chroma(ivec2(x, y)), chroma(ivec2(x + 2, y))); }
  bytes /= 255.0;
}`;

const SCREEN = `#version 300 es
precision highp float;
uniform sampler2D uFrame;
out vec4 color;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); color = texelFetch(uFrame, ivec2(p.x, textureSize(uFrame, 0).y - 1 - p.y), 0); }`;

interface Program { handle: WebGLProgram; uniform(name: string): WebGLUniformLocation | null }

/** Render da animação em WebGL2. Qualquer falha vira exceção: quem chama volta para a imagem parada. */
export class FaceRenderer {
  private readonly canvas = new OffscreenCanvas(16, 16);
  private readonly gl: WebGL2RenderingContext;
  private readonly warp: Program;
  private readonly nv12: Program;
  private readonly screen: Program;
  private readonly textures: WebGLTexture[];
  private readonly frame: { texture: WebGLTexture; buffer: WebGLFramebuffer };
  private readonly packed: { texture: WebGLTexture; buffer: WebGLFramebuffer };
  private readonly pixels: WebGLBuffer;
  private size: Size = { width: 0, height: 0 };
  private fence: WebGLSync | null = null;
  private rig: FaceRig | null = null;
  private image: Size = { width: 1, height: 1 };

  constructor() {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 indisponível.');
    this.gl = gl;
    this.warp = this.program(WARP);
    this.nv12 = this.program(NV12);
    this.screen = this.program(SCREEN);
    this.textures = Array.from({ length: 4 }, () => gl.createTexture());
    this.frame = this.target();
    this.packed = this.target();
    this.pixels = gl.createBuffer();
    gl.bindVertexArray(gl.createVertexArray());
  }

  setImage(bitmap: ImageBitmap, rig: FaceRig): void {
    const { gl } = this;
    this.rig = rig;
    this.image = { width: bitmap.width, height: bitmap.height };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[0]!);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.sampling(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    const upload = (slot: number, width: number, height: number, data: Float32Array) => {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[slot]!);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, data);
      this.sampling(gl.LINEAR, gl.LINEAR);
    };
    upload(1, FIELD_SIZE, FIELD_SIZE, rig.relief);
    upload(2, FIELD_SIZE, FIELD_SIZE, rig.mouth);
    upload(3, CURVE_SIZE, 2, rig.curves);
    this.check();
  }

  /** Desenha o quadro inteiro, já com enquadramento e cores. */
  draw(pose: Pose, place: Placement, output: Size, a: Adjustments): void {
    const { gl, warp, rig } = this;
    if (!rig) throw new Error('Rosto não preparado.');
    if (gl.isContextLost()) throw new Error('A placa de vídeo reiniciou.');
    this.resize(output);
    const u = warp.uniform;
    gl.useProgram(warp.handle);
    this.textures.forEach((texture, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texture); });
    ['uImage', 'uRelief', 'uMouth', 'uCurves'].forEach((name, i) => gl.uniform1i(u(name), i));

    // Inversa de translate, rotate, scale e drawImage, a sequência usada na imagem parada.
    const scale = place.source.width / place.draw.width;
    const cos = Math.cos(place.radians) * scale, sin = Math.sin(place.radians) * scale;
    const [fx, fy] = [a.flipX ? -1 : 1, a.flipY ? -1 : 1];
    const [cx, cy] = [place.center.x, place.center.y];
    const [mx, my] = [place.source.x + place.source.width / 2, place.source.y + place.source.height / 2];
    gl.uniformMatrix3fv(u('uToImage'), false, [
      fx * cos, -fy * sin, 0,
      fx * sin, fy * cos, 0,
      mx - fx * (cos * cx + sin * cy), my - fy * (-sin * cx + cos * cy), 1,
    ]);
    gl.uniform2f(u('uImageSize'), this.image.width, this.image.height);
    gl.uniform4f(u('uSource'), place.source.x, place.source.y, place.source.x + place.source.width, place.source.y + place.source.height);
    gl.uniform1f(u('uLod'), Math.max(0, Math.log2(scale) - 0.35)); // um pouco mais nítido que o mipmap exato

    gl.uniform2fv(u('uOrigin'), rig.origin);
    gl.uniform2fv(u('uRight'), rig.right);
    gl.uniform1f(u('uWidth'), rig.width);
    gl.uniform3fv(u('uHead'), rig.head);
    gl.uniform1f(u('uChin'), rig.chin);
    gl.uniform4fv(u('uEyes'), rig.eyes.flatMap((e) => [...e.center, ...e.axis]));
    gl.uniform3fv(u('uIris'), rig.eyes.flatMap((e) => e.iris));

    gl.uniform4f(u('uTurn'), pose.yaw, pose.pitch, pose.roll, pose.lift);
    gl.uniform4f(u('uMove'), pose.shiftX, pose.shiftY, pose.sway, pose.tilt);
    gl.uniform4f(u('uFace'), pose.smile, pose.raise, pose.furrow, pose.squint);
    gl.uniform3f(u('uLook'), pose.gazeX, pose.gazeY, pose.lid);
    const hex = Number.parseInt(a.background.slice(1), 16);
    gl.uniform3f(u('uBackground'), (hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
    gl.uniform3f(u('uColor'), a.brightness / 100, a.contrast / 100, a.saturation / 100);
    this.pass(this.frame.buffer, output.width, output.height);
  }

  /** Prévia do último quadro desenhado. */
  preview(): ImageBitmap {
    const { gl, screen } = this;
    gl.useProgram(screen.handle);
    this.useFrame(screen);
    this.pass(null, this.size.width, this.size.height);
    return this.canvas.transferToImageBitmap();
  }

  /** Lê o último quadro em NV12 na hora, esperando a GPU. */
  readNow(): ArrayBuffer {
    const { gl } = this;
    this.pack();
    const out = new Uint8Array(this.byteLength);
    gl.readPixels(0, 0, this.size.width / 4, (this.size.height * 3) / 2, gl.RGBA, gl.UNSIGNED_BYTE, out);
    this.check();
    return out.buffer;
  }

  /** Pede a leitura sem travar a GPU. O resultado sai em `takeRead`. */
  requestRead(): void {
    const { gl } = this;
    this.pack();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pixels);
    gl.readPixels(0, 0, this.size.width / 4, (this.size.height * 3) / 2, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.cancelRead();
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  get reading(): boolean { return this.fence !== null; }

  /** `null` enquanto a GPU não termina. */
  takeRead(): ArrayBuffer | null {
    const { gl, fence } = this;
    if (!fence) return null;
    if (gl.isContextLost()) throw new Error('A placa de vídeo reiniciou.');
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return null;
    this.cancelRead();
    const out = new Uint8Array(this.byteLength);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pixels);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return out.buffer;
  }

  cancelRead(): void {
    if (this.fence) this.gl.deleteSync(this.fence);
    this.fence = null;
  }

  /** Devolve a memória de vídeo na hora, sem esperar o coletor de lixo. */
  dispose(): void { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }

  private get byteLength(): number { return (this.size.width * this.size.height * 3) / 2; }

  private pack(): void {
    const { gl, nv12 } = this;
    gl.useProgram(nv12.handle);
    this.useFrame(nv12);
    this.pass(this.packed.buffer, this.size.width / 4, (this.size.height * 3) / 2);
  }

  private useFrame(program: Program): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frame.texture);
    gl.uniform1i(program.uniform('uFrame'), 0);
  }

  private pass(target: WebGLFramebuffer | null, width: number, height: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private resize({ width, height }: Size): void {
    if (this.size.width === width && this.size.height === height) return;
    const { gl } = this;
    this.cancelRead(); // a leitura pendente é do tamanho antigo
    this.size = { width, height };
    this.canvas.width = width;
    this.canvas.height = height;
    for (const [target, w, h] of [[this.frame, width, height], [this.packed, width / 4, (height * 3) / 2]] as const) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.sampling(gl.NEAREST, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pixels);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.byteLength, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.check();
  }

  private sampling(min: number, mag: number): void {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private target(): { texture: WebGLTexture; buffer: WebGLFramebuffer } {
    return { texture: this.gl.createTexture(), buffer: this.gl.createFramebuffer() };
  }

  private program(fragment: string): Program {
    const { gl } = this;
    const handle = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader inválido.');
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle) ?? 'Programa inválido.');
    const known = new Map<string, WebGLUniformLocation | null>();
    return {
      handle,
      uniform: (name) => {
        if (!known.has(name)) known.set(name, gl.getUniformLocation(handle, name));
        return known.get(name)!;
      },
    };
  }

  private check(): void {
    const error = this.gl.getError();
    if (error !== this.gl.NO_ERROR) throw new Error(`Falha do WebGL (${error}).`);
  }
}
