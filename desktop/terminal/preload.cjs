const { contextBridge, ipcRenderer } = require('electron');
if (process.isMainFrame) contextBridge.exposeInMainWorld('heliosTerminal', Object.freeze({
  state: () => ipcRenderer.invoke('helios:terminal-state'),
  control: (action, value, tab, handle) => ipcRenderer.invoke('helios:terminal-control', action, value, tab, handle),
  onOutput: callback => { ipcRenderer.on('helios:terminal-output', (_event, value) => callback(value)); },
  onCycle: callback => { ipcRenderer.on('helios:terminal-cycle', (_event, delta) => callback(delta)); },
}));
