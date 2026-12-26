import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { DesktopApi } from './api.ts';

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: unknown, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => { ipcRenderer.off(channel, handler); };
}

const api: DesktopApi = {
  version: process.argv.find((a) => a.startsWith('--app-version='))?.slice(14) ?? '',
  getLibrary: () => ipcRenderer.invoke('library:list'),
  pickImages: () => ipcRenderer.invoke('library:pick'),
  importFiles: (files) => ipcRenderer.invoke('library:import', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  renameImage: (id, name) => ipcRenderer.invoke('library:rename', id, name),
  setFavorite: (id, favorite) => ipcRenderer.invoke('library:favorite', id, favorite),
  saveAdjustments: (id, adjustments) => ipcRenderer.invoke('library:adjust', id, adjustments),
  setAvatar: (id, avatar) => ipcRenderer.invoke('library:avatar', id, avatar),
  getFace: (id) => ipcRenderer.invoke('library:face', id),
  saveFace: (id, face) => ipcRenderer.invoke('library:face-save', id, face),
  removeImage: (id) => ipcRenderer.invoke('library:remove', id),
  onImportProgress: (listener) => subscribe('library:progress', listener),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  getCameraState: () => ipcRenderer.invoke('camera:state'),
  startCamera: (format, nv12) => ipcRenderer.invoke('camera:start', format, nv12),
  sendFrame: (nv12) => ipcRenderer.invoke('camera:frame', nv12),
  stopCamera: () => ipcRenderer.invoke('camera:stop'),
  onCameraState: (listener) => subscribe('camera:state', listener),
  onWindowVisible: (listener) => subscribe('window:visible', listener),
  openPrivacySettings: () => ipcRenderer.invoke('app:privacy'),
  openDataFolder: () => ipcRenderer.invoke('app:data-folder'),
  onCloseRequest: (listener) => subscribe('app:close-request', listener),
  acknowledgeClose: () => ipcRenderer.invoke('app:close-ack'),
  confirmClose: () => ipcRenderer.invoke('app:close'),
};

contextBridge.exposeInMainWorld('desktop', api);
