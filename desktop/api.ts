import type { Adjustments, CameraState, FaceAnalysis, FrameFormat, ImportResult, LibraryImage, Settings } from '../storage/types.ts';

/** Superfície exposta à interface pelo preload. Nada além disso cruza o isolamento. */
export interface DesktopApi {
  version: string;
  getLibrary(): Promise<LibraryImage[]>;
  pickImages(): Promise<ImportResult | null>;
  importFiles(files: File[]): Promise<ImportResult>;
  renameImage(id: string, name: string): Promise<LibraryImage>;
  setFavorite(id: string, favorite: boolean): Promise<LibraryImage>;
  saveAdjustments(id: string, adjustments: Adjustments): Promise<LibraryImage>;
  setAvatar(id: string, avatar: boolean): Promise<LibraryImage>;
  getFace(id: string): Promise<FaceAnalysis | null>;
  saveFace(id: string, face: FaceAnalysis): Promise<void>;
  removeImage(id: string): Promise<void>;
  onImportProgress(listener: (progress: { done: number; total: number }) => void): () => void;
  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<Settings>;
  getCameraState(): Promise<CameraState>;
  startCamera(format: FrameFormat, nv12: ArrayBuffer): Promise<void>;
  sendFrame(nv12: ArrayBuffer): Promise<void>;
  stopCamera(): Promise<void>;
  onCameraState(listener: (state: CameraState) => void): () => void;
  /** Avisa quando a janela é minimizada ou restaurada. */
  onWindowVisible(listener: (visible: boolean) => void): () => void;
  openPrivacySettings(): Promise<void>;
  openDataFolder(): Promise<void>;
  onCloseRequest(listener: () => void): () => void;
  /** Avisa que a interface recebeu o pedido e vai decidir. */
  acknowledgeClose(): Promise<void>;
  confirmClose(): Promise<void>;
}
