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
  ...(process.platform === 'darwin' ? {
    openProject: (id, target) => ipcRenderer.invoke('helios:open-project', id, target),
    projectTerminal: (id, bounds) => ipcRenderer.invoke('helios:terminal-show', id, bounds),
    terminalLayout: (handle, bounds) => ipcRenderer.send('helios:terminal-layout', handle, bounds),
    onTerminalHidden: callback => {
      const fn = (_event, handle) => callback(handle);
      ipcRenderer.on('helios:terminal-hidden', fn);
      return () => ipcRenderer.removeListener('helios:terminal-hidden', fn);
    },
    onTerminalExcerpt: callback => {
      const fn = (_event, excerpt) => callback(excerpt);
      ipcRenderer.on('helios:terminal-excerpt', fn);
      return () => ipcRenderer.removeListener('helios:terminal-excerpt', fn);
    },
  } : {}),
  onMenu: callback => { const fn = (_event, command) => { if (typeof command === 'string') callback(command); }; ipcRenderer.on('helios:menu', fn); return () => ipcRenderer.removeListener('helios:menu', fn); },
  onOpen: callback => { const fn = (_event, value) => callback(value); ipcRenderer.on('helios:open', fn); return () => ipcRenderer.removeListener('helios:open', fn); }
}));
