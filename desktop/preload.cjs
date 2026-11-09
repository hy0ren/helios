const { contextBridge, ipcRenderer } = require('electron');
if (process.isMainFrame) contextBridge.exposeInMainWorld('heliosDesktop', Object.freeze({
  companion: () => ipcRenderer.invoke('helios:companion', 'open'),
  collapse: () => ipcRenderer.invoke('helios:companion', 'collapse'),
  hide: () => ipcRenderer.invoke('helios:companion', 'hide'),
  showApp: () => ipcRenderer.invoke('helios:companion', 'app'),
  state: () => ipcRenderer.invoke('helios:companion', 'state'),
  selection: value => ipcRenderer.invoke('helios:selection', value),
  capture: () => ipcRenderer.invoke('helios:capture'),
  transcribe: audio => ipcRenderer.invoke('helios:dictation', audio),
  approve: (id, decision, options = {}) => ipcRenderer.invoke('helios:approve', { id, decision, ...options }),
  pair: () => ipcRenderer.invoke('helios:pair'),
  onMenu: callback => { const fn = (_event, command) => { if (typeof command === 'string') callback(command); }; ipcRenderer.on('helios:menu', fn); return () => ipcRenderer.removeListener('helios:menu', fn); },
  onOpen: callback => { const fn = (_event, value) => callback(value); ipcRenderer.on('helios:open', fn); return () => ipcRenderer.removeListener('helios:open', fn); }
}));
