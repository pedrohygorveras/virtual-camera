import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopApi } from '../../desktop/api.ts';
import type { Adjustments, AnimationSettings, CameraState, FaceAnalysis, ImportResult, LibraryImage, Settings } from '../../storage/types.ts';
import { DEFAULT_ADJUSTMENTS, DEFAULT_ANIMATION, DEFAULT_SETTINGS, frameFormat } from '../../storage/validation.ts';
import { detectFace } from './face/detect.ts';
import { filterImages } from './library-view.ts';
import { Renderer } from './renderer.ts';

declare global { interface Window { desktop: DesktopApi } }
const desktop = window.desktop;
const SAVE_DELAY = 350;
/** Passar rápido pela biblioteca não dispara uma análise por imagem. */
const DETECT_DELAY = 400;

/** Situação do rosto na imagem selecionada. */
export type FaceState = { status: 'loading' | 'failed' } | FaceAnalysis;

export interface Toast { id: number; tone: 'info' | 'success' | 'error'; text: string; details?: string[] }

/** Estado e ações do aplicativo. Os componentes só exibem e chamam o que está aqui. */
export function useStudio() {
  const [ready, setReady] = useState(false);
  const [images, setImages] = useState<LibraryImage[]>([]);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [camera, setCamera] = useState<CameraState>({ status: 'stopped' });
  const [search, setSearch] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [shownUrl, setShownUrl] = useState<string | null>(null);
  const [faceResult, setFaceResult] = useState<{ id: string; face: FaceState } | null>(null);
  const [faceAttempt, setFaceAttempt] = useState(0);
  const [renderer] = useState(() => new Renderer((nv12) => desktop.sendFrame(nv12)));
  const pendingSave = useRef<{ id: string; adjustments: Adjustments; timer: number } | null>(null);
  const latestSettings = useRef(settings);
  const toastId = useRef(0);

  const selected = images.find((i) => i.id === settings.selectedId) ?? null;
  const visible = useMemo(() => filterImages(images, { search, onlyFavorites, sort: settings.sort, ascending: settings.ascending }),
    [images, search, onlyFavorites, settings.sort, settings.ascending]);
  const { aspect, resolution, fps } = settings;
  const format = useMemo(() => frameFormat({ aspect, resolution, fps }), [aspect, resolution, fps]);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const notify = useCallback((tone: Toast['tone'], text: string, details?: string[]) => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, tone, text, details }]);
    window.setTimeout(() => dismiss(id), tone === 'error' ? 9000 : 4500);
  }, [dismiss]);
  const guard = useCallback(async (task: () => Promise<unknown>, message: string) => {
    try { await task(); } catch { notify('error', message); }
  }, [notify]);

  const flushSave = useCallback(async () => {
    const pending = pendingSave.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingSave.current = null;
    await guard(() => desktop.saveAdjustments(pending.id, pending.adjustments), 'Não foi possível salvar os ajustes da imagem.');
  }, [guard]);

  useEffect(() => {
    void Promise.all([desktop.getLibrary(), desktop.getSettings(), desktop.getCameraState()]).then(([library, stored, state]) => {
      setImages(library);
      latestSettings.current = stored;
      setSettings(stored);
      setCamera(state);
      setReady(true);
    });
    const offs = [desktop.onCameraState(setCamera), desktop.onImportProgress(setProgress)];
    return () => offs.forEach((off) => off());
  }, []);

  useEffect(() => {
    renderer.onShown = setShownUrl;
    renderer.onAnimationError = () => notify('error', 'A animação parou por uma falha de vídeo. A imagem parada continua no ar. Desligue e ligue a animação para tentar de novo.');
    renderer.onImageError = () => notify('error', 'Não foi possível abrir a imagem selecionada.');
  }, [renderer, notify]);

  const imageUrl = selected ? `/image/${selected.id}` : null;
  const adjustments = selected?.adjustments ?? null;

  // Detecta o rosto uma vez por imagem; depois disso o resultado vem do disco.
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    if (!selectedId) return;
    let current = true;
    const show = (face: FaceState) => { if (current) setFaceResult({ id: selectedId, face }); };
    const timer = window.setTimeout(() => void (async () => {
      try {
        const saved = await desktop.getFace(selectedId);
        if (saved || !current) { if (saved) show(saved); return; }
        const found = await detectFace(`/image/${selectedId}`);
        show(found ?? { status: 'failed' });
        if (found) await desktop.saveFace(selectedId, found);
      } catch { show({ status: 'failed' }); }
    })(), DETECT_DELAY);
    show({ status: 'loading' });
    return () => { current = false; window.clearTimeout(timer); };
  }, [selectedId, faceAttempt]);
  const face: FaceState | null = !selected ? null : faceResult?.id === selected.id ? faceResult.face : { status: 'loading' };
  const landmarks = face && 'landmarks' in face && face.status === 'single' ? face.landmarks : null;
  const canAnimate = landmarks !== null && selected?.avatar === true;
  const { animation } = settings;
  const animating = canAnimate && animation.enabled;

  useEffect(() => {
    if (!ready) return;
    const active = animating && landmarks ? { settings: animation, landmarks, fps: format.fps } : null;
    renderer.setScene({ imageUrl, adjustments, frame: { width: format.width, height: format.height }, animation: active });
  }, [ready, renderer, imageUrl, adjustments, format, animating, animation, landmarks]);

  useEffect(() => {
    let shown = true;
    const update = () => renderer.setVisible(shown && !document.hidden);
    const off = desktop.onWindowVisible((visible) => { shown = visible; update(); });
    document.addEventListener('visibilitychange', update);
    return () => { off(); document.removeEventListener('visibilitychange', update); };
  }, [renderer]);

  // Só envia quadros quando a câmera está no ar com o mesmo tamanho da prévia.
  const liveFormat = camera.status === 'live' ? camera.format : null;
  const inSync = liveFormat !== null && liveFormat.width === format.width && liveFormat.height === format.height;
  useEffect(() => renderer.setLive(inSync), [renderer, inSync]);

  const updateSettings = useCallback((change: Partial<Settings>) => {
    const next = { ...latestSettings.current, ...change };
    latestSettings.current = next;
    setSettings(next);
    void guard(() => desktop.saveSettings(next), 'Não foi possível salvar as configurações.');
  }, [guard]);
  const updateAnimation = useCallback((change: Partial<AnimationSettings>) =>
    updateSettings({ animation: { ...latestSettings.current.animation, ...change } }), [updateSettings]);

  /** Só os controles: o modo escolhido e a animação ligada continuam. */
  const resetAnimation = useCallback(() => {
    const { enabled, mode } = latestSettings.current.animation;
    updateAnimation({ ...DEFAULT_ANIMATION, enabled, mode });
  }, [updateAnimation]);
  const animationChanged = JSON.stringify({ ...animation, enabled: false, mode: DEFAULT_ANIMATION.mode }) !== JSON.stringify(DEFAULT_ANIMATION);

  const select = useCallback((id: string | null) => {
    void flushSave();
    updateSettings({ selectedId: id });
  }, [flushSave, updateSettings]);

  const startCamera = useCallback(() => guard(async () => {
    const { nv12, frame } = await renderer.capture();
    await desktop.startCamera({ width: frame.width, height: frame.height, fps }, nv12);
  }, 'Não foi possível iniciar a câmera.'), [guard, renderer, fps]);
  const stopCamera = useCallback(() => guard(() => desktop.stopCamera(), 'Não foi possível parar a câmera.'), [guard]);

  // Resolução, proporção e FPS fazem parte do dispositivo: mudar exige recriar a câmera.
  const outdated = liveFormat !== null && (!inSync || liveFormat.fps !== fps);
  useEffect(() => { if (outdated) void startCamera(); }, [outdated, startCamera]);

  const replaceImage = (image: LibraryImage) => setImages((list) => list.map((i) => (i.id === image.id ? image : i)));

  const finishImport = useCallback((result: ImportResult | null) => {
    if (!result) return;
    const { imported, duplicates, rejected } = result;
    if (imported.length > 0) setImages((list) => [...list, ...imported]);
    const target = imported[0] ?? duplicates[0]?.existing;
    if (target) select(target.id);
    if (imported.length > 0) notify('success', imported.length === 1 ? 'Imagem importada.' : `${imported.length} imagens importadas.`);
    if (duplicates.length > 0) {
      notify('info', duplicates.length === 1 ? 'Esta imagem já está na biblioteca.' : `${duplicates.length} imagens já estavam na biblioteca.`,
        duplicates.map((d) => `${d.file} é igual a “${d.existing.name}”`));
    }
    if (rejected.length > 0) {
      notify('error', rejected.length === 1 ? 'Um arquivo foi recusado.' : `${rejected.length} arquivos foram recusados.`,
        rejected.map((r) => `${r.file}: ${r.reason}`));
    }
  }, [notify, select]);

  const runImport = useCallback(async (task: () => Promise<ImportResult | null>) => {
    await guard(async () => finishImport(await task()), 'Não foi possível importar as imagens.');
    setProgress(null);
  }, [guard, finishImport]);
  const pickImages = useCallback(() => runImport(() => desktop.pickImages()), [runImport]);
  const importFiles = useCallback((files: File[]) => runImport(() => desktop.importFiles(files)), [runImport]);

  const adjust = useCallback((change: Partial<Adjustments>) => {
    if (!selected) return;
    const next = { ...(pendingSave.current?.id === selected.id ? pendingSave.current.adjustments : selected.adjustments), ...change };
    if (pendingSave.current) window.clearTimeout(pendingSave.current.timer);
    pendingSave.current = { id: selected.id, adjustments: next, timer: window.setTimeout(() => void flushSave(), SAVE_DELAY) };
    setImages((list) => list.map((i) => (i.id === selected.id ? { ...i, adjustments: next } : i)));
  }, [selected, flushSave]);
  const resetAdjustments = useCallback(() => adjust(structuredClone(DEFAULT_ADJUSTMENTS) as Adjustments), [adjust]);

  const rename = (id: string, name: string) => guard(async () => replaceImage(await desktop.renameImage(id, name)), 'Não foi possível renomear a imagem.');
  const toggleFavorite = (image: LibraryImage) =>
    guard(async () => replaceImage(await desktop.setFavorite(image.id, !image.favorite)), 'Não foi possível atualizar o favorito.');

  const setAvatar = (id: string, avatar: boolean) => {
    setImages((list) => list.map((i) => (i.id === id ? { ...i, avatar } : i)));
    return guard(() => desktop.setAvatar(id, avatar), 'Não foi possível salvar a confirmação.');
  };

  const remove = (id: string) => guard(async () => {
    if (pendingSave.current?.id === id) {
      window.clearTimeout(pendingSave.current.timer);
      pendingSave.current = null;
    }
    const position = visible.findIndex((i) => i.id === id);
    await desktop.removeImage(id);
    setImages((list) => list.filter((i) => i.id !== id));
    if (settings.selectedId === id) select((visible[position + 1] ?? visible[position - 1])?.id ?? null);
    notify('success', 'Imagem excluída da biblioteca.');
  }, 'Não foi possível excluir a imagem.');

  const step = (delta: number) => {
    if (visible.length === 0) return;
    const at = visible.findIndex((i) => i.id === settings.selectedId);
    const next = visible[at < 0 ? 0 : Math.min(visible.length - 1, Math.max(0, at + delta))];
    if (next && next.id !== settings.selectedId) select(next.id);
  };

  const close = async () => { await flushSave(); await desktop.confirmClose(); };

  return {
    ready, images, visible, selected, settings, format, camera, search, onlyFavorites, progress, toasts, renderer,
    loadingImage: ready && shownUrl !== imageUrl,
    setSearch, setOnlyFavorites, updateSettings, select, step, pickImages, importFiles, adjust, resetAdjustments,
    face, canAnimate, animating, updateAnimation, resetAnimation, animationChanged, setAvatar, retryFace: () => setFaceAttempt((n) => n + 1),
    rename, toggleFavorite, remove, startCamera, stopCamera, dismiss, close, flushSave,
  };
}

export type Studio = ReturnType<typeof useStudio>;
