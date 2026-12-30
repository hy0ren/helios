const { contextBridge, ipcRenderer, webUtils } = require('electron');
const documentURL = process.isMainFrame && location.href.split('#')[0];
const previewBridge = {
  previewTabs: true,
  projectPreview: (id, address, previousHandle, header) => ipcRenderer.invoke('helios:preview-show', id, address, previousHandle, header),
  previewLayout: (handle, bounds) => ipcRenderer.send('helios:preview-layout', handle, bounds),
  previewLoad: (handle, address) => ipcRenderer.invoke('helios:preview-load', handle, address),
  previewAddress: handle => ipcRenderer.invoke('helios:preview-address', handle),
  previewScreenshot: handle => ipcRenderer.invoke('helios:preview-screenshot', handle),
  previewAttach: handle => ipcRenderer.invoke('helios:preview-screenshot', handle, 'draft'),
  previewViewport: (handle,mode) => ipcRenderer.invoke('helios:preview-viewport', handle,mode),
  previewConsole: (handle,version) => ipcRenderer.invoke('helios:preview-console',handle,version),
  previewNetwork: (handle,version) => ipcRenderer.invoke('helios:preview-network',handle,version),
  previewClearNetwork: handle => ipcRenderer.invoke('helios:preview-clear-network',handle),
  previewFind: (handle,query,direction) => ipcRenderer.invoke('helios:preview-find',handle,query,direction),
  previewStopFind: handle => ipcRenderer.send('helios:preview-stop-find',handle),
  onPreviewOpenFind: callback => {
    const fn=(_event,handle)=>callback(handle);
    ipcRenderer.on('helios:preview-open-find',fn);
    return ()=>ipcRenderer.removeListener('helios:preview-open-find',fn);
  },
  previewClearConsole: handle => ipcRenderer.invoke('helios:preview-clear-console',handle),
  previewNavigate: (handle,offset) => ipcRenderer.invoke('helios:preview-navigate',handle,offset),
  previewPick: handle => ipcRenderer.invoke('helios:preview-pick',handle),
  previewCancelPick: handle => ipcRenderer.invoke('helios:preview-cancel-pick',handle),
  onPreviewState: callback => {
    const fn = (_event, handle, state, navigation) => callback(handle,state,navigation);
    ipcRenderer.on('helios:preview-state', fn);
    return () => ipcRenderer.removeListener('helios:preview-state', fn);
  },
};
const remoteOrigin = process.argv.find(arg=>arg.startsWith('--helios-remote-preview='))?.slice('--helios-remote-preview='.length);
if (remoteOrigin && documentURL===remoteOrigin+'/') {
  contextBridge.exposeInMainWorld('heliosRemotePreview',Object.freeze({...previewBridge,
    projectServers:(id,header)=>ipcRenderer.invoke('helios:remote-preview-servers',id,header)
  }));
} else if (documentURL === 'helios://app/__startup/index.html') {
  contextBridge.exposeInMainWorld('heliosDesktop', Object.freeze({
    openRemoteBrain: (address, inBrowser) => ipcRenderer.invoke('helios:open-remote-brain', address, inBrowser),
    onRemoteMenu: callback => { ipcRenderer.on('helios:menu', (_event, command) => { if (command==='remote-brains') callback(); }); }
  }));
} else if (documentURL === 'helios://app/' || documentURL === 'helios://app/__companion/index.html') contextBridge.exposeInMainWorld('heliosDesktop', Object.freeze({
  releaseInfo: () => ipcRenderer.invoke('helios:release-info'),
  updateRelease: action => ipcRenderer.invoke('helios:release-action',action),
  onUpdateProgress: callback => {
    const fn=(_e,message)=>callback(message);
    ipcRenderer.on('helios:release-progress',fn);
    return ()=>ipcRenderer.removeListener('helios:release-progress',fn);
  },
  companion: () => ipcRenderer.invoke('helios:companion', 'open'),
  collapse: () => ipcRenderer.invoke('helios:companion', 'collapse'),
  hide: () => ipcRenderer.invoke('helios:companion', 'hide'),
  showApp: () => ipcRenderer.invoke('helios:companion', 'app'),
  toggleInvisible: () => ipcRenderer.invoke('helios:companion', 'invisible'),
  clickThrough: () => ipcRenderer.invoke('helios:companion', 'through'),
  state: () => ipcRenderer.invoke('helios:companion', 'state'),
  selection: value => ipcRenderer.invoke('helios:selection', value),
  capture: () => ipcRenderer.invoke('helios:capture'),
  transcribe: audio => ipcRenderer.invoke('helios:dictation', audio),
  approve: (id, decision, options = {}) => ipcRenderer.invoke('helios:approve', { id, decision, ...options }),
  submitReview: (id, review) => ipcRenderer.invoke('helios:submit-review', id, review),
  requestReviewers: (id, request) => ipcRenderer.invoke('helios:submit-reviewers', id, request),
  replyToReview: (id, request) => ipcRenderer.invoke('helios:submit-reply', id, request),
  postHostedComment: (id, request) => ipcRenderer.invoke('helios:submit-hosted-comment', id, request),
  updateHostedDiscussion: (id, request) => ipcRenderer.invoke('helios:submit-hosted-resolution', id, request),
  removeWorktree: (id, checkout) => ipcRenderer.invoke('helios:submit-remove-worktree', id, { checkout }),
  removeWorktreeGroup: id => ipcRenderer.invoke('helios:submit-remove-worktree-group', id, {}),
  createCommit: (id, input) => ipcRenderer.invoke('helios:submit-commit', id, input),
  saveProjectFile: (id, input) => ipcRenderer.invoke('helios:submit-save', id, input),
  initializeGit: (id, input) => ipcRenderer.invoke('helios:submit-init', id, input),
  pushBranch: (id, input) => ipcRenderer.invoke('helios:submit-push', id, input),
  publishRepository: (id, input) => ipcRenderer.invoke('helios:submit-publish', id, input),
  restoreCheckpoint: (id, input) => ipcRenderer.invoke('helios:submit-restore', id, input),
  rewindWithRestore: (id, input) => ipcRenderer.invoke('helios:submit-rewind', id, input),
  switchGitBranch: (id, input) => ipcRenderer.invoke('helios:submit-switch-branch', id, input),
  createPullRequest: (id, input) => ipcRenderer.invoke('helios:submit-creation', id, input),
  mergePullRequest: (id, input) => ipcRenderer.invoke('helios:submit-merge', id, input),
  pair: () => ipcRenderer.invoke('helios:pair'),
  ingestToken: () => ipcRenderer.invoke('helios:ingest-token'),
  removePasskey: (id) => ipcRenderer.invoke('helios:remove-passkey', id),
  chooseProjectFolder: () => ipcRenderer.invoke('helios:choose-project-folder'),
  ...(documentURL === 'helios://app/' ? {
    importProjectWorkspace: () => ipcRenderer.invoke('helios:import-workspace'),
    takeProjectFolder: () => ipcRenderer.invoke('helios:take-project-folder'),
    onProjectFolderPending: callback => {
      const notify = () => callback();
      ipcRenderer.on('helios:project-folder-pending', notify);
      return () => ipcRenderer.removeListener('helios:project-folder-pending', notify);
    },
    selectedFilePath: file => webUtils.getPathForFile(file),
    resolveDroppedProjectFolder(file) {
      const path = webUtils.getPathForFile(file);
      return path ? ipcRenderer.invoke('helios:resolve-dropped-project-folder', path)
        : Promise.resolve({ok:false,error:'Choose a folder from Finder.'});
    },
  } : {}),
  openRemoteBrain: (address, inBrowser) => ipcRenderer.invoke('helios:open-remote-brain', address, inBrowser),
  cloneProject: input => ipcRenderer.invoke('helios:clone-project', input),
  cancelClone: id => ipcRenderer.invoke('helios:cancel-clone', id),
  ...previewBridge,
  ...(process.platform === 'darwin' ? {
    openProject: (id, target) => ipcRenderer.invoke('helios:open-project', id, target),
    openProjectFile: (id,target,file,line,repository) => ipcRenderer.invoke('helios:open-project',id,target,file,line,repository),
    projectServers: id => ipcRenderer.invoke('helios:project-servers', id),
    projectTerminal: (id, bounds) => ipcRenderer.invoke('helios:terminal-show', id, bounds),
    terminalSessionChanged: (id, settled, worktreeCreated) => ipcRenderer.send('helios:terminal-session-changed', id, settled, worktreeCreated),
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
  menuShortcuts: values => ipcRenderer.send('helios:menu-shortcuts', values),
  onMenu: callback => { const fn = (_event, command) => { if (typeof command === 'string') callback(command); }; ipcRenderer.on('helios:menu', fn); return () => ipcRenderer.removeListener('helios:menu', fn); },
  onOpen: callback => { const fn = (_event, value) => callback(value); ipcRenderer.on('helios:open', fn); return () => ipcRenderer.removeListener('helios:open', fn); }
}));
