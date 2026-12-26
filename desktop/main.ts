import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, protocol, session, shell, type IpcMainInvokeEvent } from 'electron';
import { JsonFile } from '../storage/json-file.ts';
import { Library } from '../storage/library.ts';
import type { Settings } from '../storage/types.ts';
import { isFrameFormat, sanitizeSettings } from '../storage/validation.ts';
import { CameraService } from './camera-service.ts';

const ORIGIN = 'app://camera';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm',
};
// 'wasm-unsafe-eval' libera só a compilação de WebAssembly, usada na detecção de rosto. O eval de JavaScript segue bloqueado.
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// CAMERA_VIRTUAL_DATA isola os testes da biblioteca real do usuário.
const dataRoot = process.env.CAMERA_VIRTUAL_DATA ?? path.join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'CameraVirtual');
mkdirSync(dataRoot, { recursive: true });
app.setPath('userData', dataRoot);
app.setPath('sessionData', path.join(dataRoot, 'session'));

// O nome do produto tem acento e entra no User-Agent, que só aceita ASCII: sem isto, protocol.handle falha.
app.userAgentFallback = app.userAgentFallback.replace(/[^\x20-\x7e]/g, '');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

const uiRoot = path.join(__dirname, '../ui');
const nativeRoot = app.isPackaged ? path.join(process.resourcesPath, 'native') : path.join(__dirname, '../native');
const defaultImageRoot = app.isPackaged ? path.join(process.resourcesPath, 'default-image') : path.join(__dirname, '../../default-image');
const library = new Library(path.join(dataRoot, 'library'));
const settingsFile = new JsonFile(path.join(dataRoot, 'settings.json'));
let settings: Settings;
let window: BrowserWindow | null = null;
let closing = false;
let closeTimer: NodeJS.Timeout | undefined;

const camera = new CameraService(path.join(nativeRoot, 'camera-host.exe'), (state) => {
  // Com a janela coberta pela chamada, o Chromium reduziria os temporizadores e a animação travaria no ar.
  window?.webContents.setBackgroundThrottling(state.status !== 'live');
  if (window && !window.isDestroyed()) window.webContents.send('camera:state', state);
});

async function serve(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const image = /^\/(thumb|image)\/([\w-]+)$/.exec(url.pathname);
  let file: string | null;
  if (image) {
    file = await library.filePath(image[2]!, image[1] === 'thumb' ? 'thumb' : 'render');
  } else {
    file = path.join(uiRoot, decodeURIComponent(url.pathname));
    if (!file.startsWith(uiRoot + path.sep)) file = null;
  }
  if (!file) return new Response(null, { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {
        'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'content-security-policy': CSP,
        'x-content-type-options': 'nosniff',
        // As miniaturas não mudam; a imagem cheia fica fora do cache para não ocupar memória e disco.
        'cache-control': image?.[1] === 'thumb' ? 'max-age=31536000, immutable' : 'no-store',
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/** Registra um canal que só responde à página do próprio aplicativo. */
function handle(channel: string, handler: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Origem não permitida.');
    return handler(...args);
  });
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Texto esperado.');
  return value;
}

function frameBytes(value: unknown): Buffer {
  if (!(value instanceof ArrayBuffer)) throw new TypeError('Quadro inválido.');
  return Buffer.from(value);
}

const progress = (done: number, total: number) => window?.webContents.send('library:progress', { done, total });

// Mesmas cores de --color-bar em ui/index.css.
const titleBar = () => ({ color: settings.theme === 'light' ? '#0F4C75' : '#0D3551', symbolColor: '#FFFFFF', height: 47 });

function applyTheme(): void {
  if (nativeTheme.themeSource === settings.theme) return;
  nativeTheme.themeSource = settings.theme;
  window?.setTitleBarOverlay(titleBar());
}

function registerHandlers(): void {
  handle('library:list', () => library.list());
  handle('library:pick', async () => {
    const result = await dialog.showOpenDialog(window!, {
      title: 'Importar imagens',
      buttonLabel: 'Importar',
      filters: [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png'] }],
      properties: ['openFile', 'multiSelections'],
    });
    return result.canceled ? null : library.import(result.filePaths, progress);
  });
  handle('library:import', (files) => {
    if (!Array.isArray(files)) throw new TypeError('Lista de arquivos esperada.');
    return library.import(files.map(text), progress);
  });
  handle('library:rename', (id, name) => library.rename(text(id), text(name)));
  handle('library:favorite', (id, favorite) => library.setFavorite(text(id), favorite === true));
  handle('library:adjust', (id, adjustments) => library.setAdjustments(text(id), adjustments));
  handle('library:avatar', (id, avatar) => library.setAvatar(text(id), avatar === true));
  handle('library:face', (id) => library.getFace(text(id)));
  handle('library:face-save', (id, face) => library.saveFace(text(id), face));
  handle('library:remove', (id) => library.remove(text(id)));
  handle('settings:get', () => settings);
  handle('settings:save', async (value) => {
    settings = sanitizeSettings(value);
    applyTheme();
    await settingsFile.write(settings);
    return settings;
  });
  handle('camera:state', () => camera.state);
  handle('camera:start', (format, nv12) => {
    if (!isFrameFormat(format)) throw new TypeError('Formato de câmera inválido.');
    return camera.start(format, frameBytes(nv12));
  });
  handle('camera:frame', (nv12) => camera.frame(frameBytes(nv12)));
  handle('camera:stop', () => camera.stop());
  handle('app:privacy', () => shell.openExternal('ms-settings:privacy-webcam'));
  handle('app:data-folder', () => shell.openPath(path.join(dataRoot, 'library')).then(() => undefined));
  handle('app:close-ack', () => { clearTimeout(closeTimer); closeTimer = undefined; });
  handle('app:close', () => { closing = true; window?.close(); });
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1360,
    height: 820,
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: settings.theme === 'light' ? '#F1F5F8' : '#0A1016',
    title: 'Câmera Virtual',
    icon: path.join(uiRoot, 'icon.png'),
    titleBarStyle: 'hidden',
    // Botões nativos: mantêm os layouts de encaixe do Windows 11.
    titleBarOverlay: titleBar(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      additionalArguments: [`--app-version=${app.getVersion()}`],
    },
  });
  window.removeMenu();
  window.once('ready-to-show', () => window?.show());
  window.on('close', (event) => {
    if (closing) return;
    // A interface salva o que falta e confirma se a câmera estiver no ar. Se não responder, fecha assim mesmo.
    event.preventDefault();
    window?.webContents.send('app:close-request');
    closeTimer ??= setTimeout(() => { closing = true; window?.close(); }, 3000);
  });
  // Ao vivo, a página não percebe sozinha que foi minimizada, porque a redução em segundo plano está desligada.
  window.on('minimize', () => window?.webContents.send('window:visible', false));
  window.on('restore', () => window?.webContents.send('window:visible', true));
  window.on('closed', () => { window = null; });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  // Sem a interface não há como parar a câmera nem confirmar o fechamento.
  window.webContents.on('render-process-gone', () => { closing = true; app.quit(); });
  void window.loadURL(`${ORIGIN}/index.html`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  let cleaned = false;
  app.on('before-quit', (event) => {
    if (cleaned) return;
    event.preventDefault();
    void Promise.allSettled([camera.stop(), library.flush(), settingsFile.flush()]).then(() => { cleaned = true; app.quit(); });
  });
  void app.whenReady().then(async () => {
    app.setAppUserModelId('br.com.cameravirtual.app');
    const current = session.defaultSession;
    current.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    current.setPermissionCheckHandler(() => false);
    // O aplicativo é totalmente local: qualquer requisição de rede é cancelada.
    current.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^(app|devtools|blob|data):/.test(details.url) }));
    protocol.handle('app', serve);
    await library.load();
    settings = sanitizeSettings(await settingsFile.read());
    // Sem a imagem padrão o aplicativo ainda funciona: a falha não pode impedir a abertura.
    const defaultId = await library.ensureDefault(defaultImageRoot).catch((error: unknown) => { console.error('Imagem padrão indisponível.', error); return null; });
    if (!settings.selectedId || !library.get(settings.selectedId)) settings.selectedId = defaultId;
    applyTheme();
    registerHandlers();
    createWindow();
  }).catch((error: unknown) => {
    dialog.showErrorBox('Câmera Virtual', `Não foi possível abrir o aplicativo.\n\n${error instanceof Error ? error.message : String(error)}`);
    closing = true;
    app.exit(1);
  });
}
