import { WebContentsView, clipboard, ipcMain, session } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { projectActions, readT3Actions } from './terminal/actions.mjs';
import { projectActionOutput } from './terminal/action-output.mjs';
import { projectActionReceipts } from './terminal/action-receipts.mjs';
import { terminalHistory } from './terminal/history.mjs';
import { createScreen } from './terminal/screen.mjs';
import { findProjectServers } from './terminal/servers.mjs';
import { nativeBounds } from './native-view.mjs';

const asset = new URL('./terminal/index.html', import.meta.url);
const preload = fileURLToPath(new URL('./terminal/preload.cjs', import.meta.url));
const helper = fileURLToPath(new URL('./terminal/pty.py', import.meta.url));
const limit = 64_000;
const maxTabs = 4, maxShells = 12;
const maxPendingActionTabs = 24;
const sessionId = /^chat-[a-f0-9-]{36}$/;
const validSplitRatio = value => Number.isInteger(value) && value >= 25 && value <= 75;
const denied = () => ({ ok:false, error:'Forbidden' });
const rowsText = rows => (rows.length ? rows.map(row=>row.map(([text])=>text).join('').trimEnd()).join('\n')+'\n' : '').slice(-limit);

export function projectTerminalShortcut(event,input,owner) {
  if (input.type !== 'keyDown' || !input.control || input.alt || input.meta || input.shift ||
    (input.code !== 'Backquote' && input.key !== '`')) return;
  event.preventDefault();
  if (!input.isAutoRepeat) owner.send('helios:menu','toggle-terminal');
}

// Keep escape sequences out of the transcript across stream chunk boundaries.
function plainOutput() {
  let mode = '', carriage = false;
  return text => {
    const lines = [];
    for (const char of text) {
      if (mode === 'string') { if (char === '\x07' || char === '\x9c') mode = ''; else if (char === '\x1b') mode = 'end string'; continue; }
      if (mode === 'end string') { mode = char === '\\' ? '' : 'string'; continue; }
      if (mode === 'CSI') { if (char >= '@' && char <= '~') mode = ''; continue; }
      if (mode === 'ESC') {
        mode = char === '[' ? 'CSI' : ']P_^X'.includes(char) ? 'string' : '';
        continue;
      }
      if (char === '\x1b') { mode = 'ESC'; continue; }
      if (char === '\x9b') { mode = 'CSI'; continue; }
      if ('\x90\x98\x9d\x9e\x9f'.includes(char)) { mode = 'string'; continue; }
      if (carriage) { if (char !== '\n') lines.push('\n'); carriage = false; }
      if (char === '\r') carriage = true;
      else if (char === '\n' || char === '\t' || char >= ' ' && !/[\x7f-\x9f]/.test(char)) lines.push(char);
    }
    return lines.join('');
  };
}

export function registerProjectTerminals({ app, getWindow, isMainPage, folder, reportWorktreeSetup, confirmBackgroundActions, copyText = text=>clipboard.writeText(text) }) {
  const terminalSession = session.fromPartition('helios-project-terminal');
  terminalSession.setPermissionRequestHandler((_wc,_name,done)=>done(false));
  terminalSession.setPermissionCheckHandler(()=>false);
  terminalSession.setDevicePermissionHandler(()=>false);
  terminalSession.setDisplayMediaRequestHandler((_request,done)=>done({}));
  terminalSession.on('will-download',event=>event.preventDefault());
  for (const name of ['select-hid-device','select-usb-device']) {
    terminalSession.on(name,(event,_device,done)=>{event.preventDefault(); done();});
  }
  terminalSession.on('select-serial-port',(event,_ports,_wc,done)=>{event.preventDefault(); done('');});
  const entries = new Map(), ownerVersions = new WeakMap(), shells = new Set();
  const userData = app.getPath('userData');
  const actions = projectActions(userData);
  const actionOutput = projectActionOutput(userData);
  const history = terminalHistory(userData);
  let receipts;
  try { receipts = projectActionReceipts(userData); }
  catch { /* Existing shells and manual actions work independently of automatic runs. */ }
  const sessionRequests = new Map(), claimedSettlements = new Map(), claimedSetups = new Map();
  const backgroundActions = new Map();
  const pendingActionTabs = new Map();
  const setupAttempts = new Map();
  const shellWaiters = new Set();
  let quitting = false;
  app.once('before-quit',()=>{
    quitting = true;
    wakeShellWaiters();
    for (const tab of backgroundActions.keys()) stop(tab);
  });
  let visible, outputTimer, opening = false;
  const status = tab => tab.starting && !tab.child ? 'Starting shell…' : tab.status;
  const outputStatus = ok => ok ? 'Action completed' : 'Action failed';
  const shown = (entry,tab) => entry.active === tab || entry.split?.tabs.includes(tab);
  const pane = tab => ({ tab:tab.id, generation:tab.generation, text:tab.text, status:status(tab), readOnly:!!tab.actionOutput, screen:tab.screen?.snapshot() ?? null });
  const state = entry => {
    const { active, split } = entry, selected = pane(active);
    return {
      path:entry.path, handle:entry.handle, ...selected,
      keepHistory:entry.keepHistory, historyError:entry.historyError,
      tabs:entry.tabs.map(tab=>({ id:tab.id, name:tab.name, status:status(tab) })), canAdd:entry.tabs.length < maxTabs,
      splitRatios:entry.splitRatios,
      split:split ? { direction:split.direction, panes:split.tabs.map(tab=>tab===active?selected:pane(tab)) } : null,
    };
  };
  const send = entry => {
    if (visible === entry && !entry.view.webContents.isDestroyed()) entry.view.webContents.send('helios:terminal-output', state(entry));
  };
  function wakeShellWaiters() {
    for (const resolve of shellWaiters) resolve();
    shellWaiters.clear();
  }
  function releaseShell(tab) {
    if (shells.delete(tab)) wakeShellWaiters();
  }
  function saveHistory(entry) {
    clearTimeout(entry.historyTimer);
    entry.historyTimer = undefined;
    if (!entry.keepHistory || !entry.historyDirty) return;
    history.write(entry.id,{
      path:entry.path, nextTab:entry.nextTab, active:entry.tabs.indexOf(entry.active),
      split:entry.split && {direction:entry.split.direction, indices:entry.split.tabs.map(tab=>entry.tabs.indexOf(tab))},
      splitRatios:entry.splitRatios,
      tabs:entry.tabs.map(tab=>({name:tab.name, rows:tab.screen?.archive() ?? [], actionOutput:tab.actionOutput})),
    });
    entry.historyDirty = false;
  }
  function flushHistory(entry) {
    const previous = entry.historyError;
    try { saveHistory(entry); entry.historyError = undefined; }
    catch { entry.historyError = 'Terminal history could not be saved on this Mac.'; }
    if (previous !== entry.historyError) send(entry);
  }
  function touchHistory(entry) {
    if (!entry.keepHistory || entries.get(entry.id) !== entry) return;
    entry.historyDirty = true;
    if (!entry.historyTimer) {
      entry.historyTimer = setTimeout(()=>flushHistory(entry),1000);
      entry.historyTimer.unref();
    }
  }
  function detach(entry, notify = false) {
    if (visible !== entry) return;
    clearInterval(outputTimer);
    visible = undefined;
    entry.actionPreview = undefined;
    if (entry.owner.isDestroyed()) return;
    entry.owner.contentView.removeChildView(entry.view);
    if (notify) {
      entry.owner.webContents.focus();
      entry.owner.webContents.send('helios:terminal-hidden', entry.handle);
    }
  }
  function stop(tab) {
    const child = tab.child;
    if (!child || tab.status === 'Stopping shell…') return;
    tab.status = 'Stopping shell…';
    child.kill('SIGTERM');
    // Only the helper can end the shell's background jobs, so killing it is the last resort.
    const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
    deadline.unref();
    child.once('close', () => clearTimeout(deadline));
  }
  function selectTab(entry, tab) {
    if (entry.split && !entry.split.tabs.includes(tab)) {
      entry.split.tabs[entry.split.tabs.indexOf(entry.active)] = tab;
    }
    entry.active = tab;
  }
  function makeTab(name) {
    return { id:randomUUID(), name, generation:0, text:'', status:'Shell stopped', columns:110, rows:30 };
  }
  function attachTab(entry, tab) {
    tab.entry = entry;
    entry.tabs.push(tab);
    return tab;
  }
  function addTab(entry, name) {
    return attachTab(entry,makeTab(name ?? 'Shell '+entry.nextTab++));
  }
  function attachActionTabs(entry) {
    let attached = false;
    for (const [tab, location] of pendingActionTabs) {
      if (location.id !== entry.id) continue;
      if (location.path !== entry.path || location.project !== entry.project) {
        pendingActionTabs.delete(tab);
        closeTab(tab);
      } else if (entry.tabs.length < maxTabs) {
        pendingActionTabs.delete(tab);
        attachTab(entry,tab);
        attached = true;
      }
    }
    if (attached) touchHistory(entry);
  }
  function attachActionOutput(entry) {
    if (entry.tabs.length >= maxTabs) return false;
    let attached = false;
    for (const report of actionOutput.read(entry)) {
      if (entry.seenActionOutput.has(report.key)) continue;
      const tab = addTab(entry,report.name);
      const output = report.output.replace(/\r?\n/g,'\r\n');
      tab.actionOutput = {key:report.key,ok:report.ok};
      tab.generation = 1;
      tab.status = outputStatus(report.ok);
      tab.text = plainOutput()(output);
      tab.screen = createScreen(tab.columns,tab.rows);
      tab.screen.write(output);
      entry.seenActionOutput.add(report.key);
      attached = true;
      if (entry.tabs.length >= maxTabs) break;
    }
    if (attached) touchHistory(entry);
    return attached;
  }
  function trimPendingActions() {
    for (const tab of pendingActionTabs.keys()) {
      if (pendingActionTabs.size <= maxPendingActionTabs) break;
      if (!backgroundActions.has(tab)) pendingActionTabs.delete(tab);
    }
  }
  function closeTab(tab) {
    stop(tab);
    clearTimeout(tab.flush);
    tab.flush = undefined;
    tab.entry = undefined;
  }
  function dispose(entry) {
    detach(entry);
    flushHistory(entry);
    for (const tab of entry.tabs) closeTab(tab);
    entry.tabs.length = 0;
    if (entries.get(entry.id) === entry) entries.delete(entry.id);
    if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close();
  }
  function observeOwner(owner) {
    if (ownerVersions.has(owner)) return;
    ownerVersions.set(owner,0);
    owner.webContents.on('did-start-loading',()=>{
      ownerVersions.set(owner, ownerVersions.get(owner) + 1);
      if (visible?.owner === owner) detach(visible);
    });
    owner.once('closed',()=>{
      for (const entry of entries.values()) if (entry.owner === owner) dispose(entry);
    });
  }
  function make(owner, id, path, project, settled) {
    const view = new WebContentsView({ webPreferences:{preload, session:terminalSession, contextIsolation:true, nodeIntegration:false, sandbox:true, webviewTag:false, disableDialogs:true, devTools:false} });
    const wc = view.webContents;
    for (const event of ['will-navigate','will-redirect','will-frame-navigate','will-attach-webview']) wc.on(event,e=>e.preventDefault());
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    const entry = { owner, id, path, project, settled, view, handle:randomUUID(), tabs:[], nextTab:1, splitRatios:{right:50,down:50}, seenActionOutput:new Set() };
    wc.on('before-input-event',(event,input)=>{
      if (visible!==entry || entry.suspended) return;
      if (input.type==='keyDown' && input.meta && input.shift && !input.alt && !input.control &&
          ['BracketLeft','BracketRight'].includes(input.code)) {
        event.preventDefault();
        if (!input.isAutoRepeat) wc.send('helios:terminal-cycle',input.code==='BracketLeft' ? -1 : 1);
        return;
      }
      projectTerminalShortcut(event,input,owner.webContents);
    });
    const saved = history.read(id,path);
    entry.keepHistory = !!saved;
    if (saved) {
      for (const direction of ['right','down']) {
        const ratio = saved.splitRatios?.[direction];
        if (validSplitRatio(ratio)) entry.splitRatios[direction] = ratio;
      }
      for (const {name, rows, actionOutput} of saved.tabs) {
        const tab = addTab(entry,name);
        if (actionOutput) {
          tab.actionOutput = actionOutput;
          tab.generation = 1;
          tab.status = outputStatus(actionOutput.ok);
          entry.seenActionOutput.add(actionOutput.key);
        }
        if (rows.length) {
          tab.screen = createScreen(tab.columns,tab.rows,undefined,rows);
          tab.text = rowsText(rows);
        }
      }
      entry.nextTab = Number.isSafeInteger(saved.nextTab) && saved.nextTab > 0 ? saved.nextTab : entry.tabs.length+1;
      entry.active = (Number.isInteger(saved.active) && entry.tabs[saved.active]) || entry.tabs[0];
      const {direction, indices} = saved.split ?? {};
      if ((direction === 'right' || direction === 'down') && Array.isArray(indices) && indices.length === 2
          && indices.every(index=>Number.isInteger(index) && entry.tabs[index]) && indices[0] !== indices[1]) {
        const tabs = indices.map(index=>entry.tabs[index]);
        if (tabs.includes(entry.active)) entry.split = {direction,tabs};
      }
    } else selectTab(entry,addTab(entry));
    wc.on('render-process-gone',()=>{ if (entries.get(id)===entry) dispose(entry); });
    entries.set(id,entry);
    return entry;
  }
  ipcMain.handle('helios:terminal-show', async (event,id,rect) => {
    if (!isMainPage(event) || process.platform !== 'darwin' || typeof id !== 'string' || !sessionId.test(id)) return denied();
    if (opening) return {ok:false,error:'A project terminal is opening'};
    opening = true;
    try {
      const owner = getWindow(), box = nativeBounds(owner,rect);
      if (!box || box.width < 120 || box.height < 80) throw Error('There is no room to open the terminal');
      observeOwner(owner);
      const version = ownerVersions.get(owner);
      const current = () => isMainPage(event) && owner === getWindow() && ownerVersions.get(owner) === version;
      const {path, project, settled} = await folder(id);
      if (!current()) return denied();
      let entry = entries.get(id);
      if (entry && (entry.path !== path || entry.project !== project)) { dispose(entry); entry = undefined; }
      if (!entry) {
        if (entries.size >= 6) {
          const idle = [...entries.values()].find(item => item !== visible && item.tabs.every(tab=>!shells.has(tab)));
          if (!idle) throw Error('Stop a project shell before opening another terminal');
          dispose(idle);
        }
        entry = make(owner,id,path,project,settled);
        try { await entry.view.webContents.loadURL(asset.href); }
        catch (error) { dispose(entry); throw error; }
      }
      if (!current()) return denied();
      attachActionTabs(entry);
      attachActionOutput(entry);
      if (visible) detach(visible,true);
      entry.handle = randomUUID();
      visible = entry;
      entry.suspended = false;
      entry.view.setVisible(true);
      owner.contentView.addChildView(entry.view);
      entry.view.setBounds(box);
      entry.view.webContents.focus();
      send(entry);
      outputTimer = setInterval(()=>{ if (!entry.suspended && attachActionOutput(entry)) send(entry); },2000);
      outputTimer.unref();
      if (!entry.active.generation) void startShell(entry,entry.active,entry.handle);
      return {ok:true,handle:entry.handle};
    } catch (error) { return {ok:false,error:error.message}; }
    finally { opening = false; }
  });
  ipcMain.on('helios:terminal-session-changed',async (event,id,settledHint,createdHint)=>{
    if (!isMainPage(event) || typeof id !== 'string' || !sessionId.test(id)) return;
    const entry = entries.get(id), owner = getWindow();
    if (entry ? entry.owner !== owner : settledHint !== true && createdHint !== true) return;
    observeOwner(owner);
    const version = ownerVersions.get(owner), request = {};
    sessionRequests.set(id,request);
    try {
      const location = await folder(id);
      const {path,project,settled,settlement,worktreeCreatedAt,setup} = location;
      if (!isMainPage(event) || getWindow() !== owner || ownerVersions.get(owner) !== version ||
          sessionRequests.get(id) !== request) return;
      if (entry && entries.get(id) === entry && path === entry.path && project === entry.project) {
        const shouldSettle = settled && !entry.settled;
        entry.settled = settled;
        if (shouldSettle) {
          for (const tab of entry.tabs) {
            if (tab.stopOnSettle) {
              stop(tab);
              continue;
            }
            const control = tab.child?.stdio[3];
            if (tab.interactive && tab.status === 'Shell running' && tab.child?.stdin.writableLength === 0 &&
                control?.writable && control.writableLength < 1024) control.write('settle\n');
          }
          send(entry);
        }
      }
      if (settled) {
        for (const [tab, job] of backgroundActions) {
          if (tab.stopOnSettle && job.id === id && job.trigger === 'runOnWorktreeCreate') stop(tab);
        }
      }
      if (path !== project) {
        if (settled && settlement) {
          await scheduleActions(id,location,'runOnSettle',settlement.at,settlement.id,claimedSettlements,
            current=>current.settled && current.settlement?.id === settlement.id);
        } else if ((location.setupManaged || setup) && worktreeCreatedAt !== undefined) {
          claimedSetups.set(id,worktreeCreatedAt);
          if (setup?.state === 'pending') await runRequiredSetup(id,location);
          else setupAttempts.delete(id);
        } else if (!settled && worktreeCreatedAt !== undefined) {
          setupAttempts.delete(id);
          await scheduleActions(id,location,'runOnWorktreeCreate',worktreeCreatedAt,worktreeCreatedAt,claimedSetups,
            current=>!current.settled && current.worktreeCreatedAt === worktreeCreatedAt);
        }
      }
    } catch { /* Preserve shells when the session cannot be verified. */ }
    finally { if (sessionRequests.get(id) === request) sessionRequests.delete(id); }
  });
  ipcMain.on('helios:terminal-layout', (event,handle,rect) => {
    if (!visible || !isMainPage(event) || visible.handle !== handle) return;
    if (rect === null) { detach(visible); return; }
    if (rect === false) {
      const terminalFocused = visible.view.webContents.isFocused();
      visible.suspended = true;
      visible.view.setVisible(false);
      if (terminalFocused) visible.owner.webContents.focus();
      return;
    }
    const box = nativeBounds(visible.owner,rect);
    if (box) {
      visible.view.setBounds(box);
      visible.suspended = false;
      visible.view.setVisible(true);
    }
  });
  ipcMain.handle('helios:project-servers',async (event,id)=>{
    if (!isMainPage(event) || process.platform!=='darwin' || typeof id!=='string' || !sessionId.test(id)) return denied();
    const entry = entries.get(id), owner = getWindow();
    if (!entry || entry.owner!==owner) return {ok:true,servers:[]};
    const version = ownerVersions.get(owner);
    const current = () => isMainPage(event) && entries.get(id)===entry && getWindow()===owner && ownerVersions.get(owner)===version;
    try {
      const project = await folder(id);
      if (!current() || entry.path!==project.path || entry.project!==project.project) return denied();
      if (!entry.serverScan) {
        const running = entry.tabs.filter(tab=>tab.child?.pid && tab.child.exitCode===null && tab.child.signalCode===null);
        const roots = new Map(running.map(tab=>[tab.child.pid,tab.name]));
        const children = running.map(tab=>[tab,tab.child]);
        entry.serverScan = findProjectServers(roots).then(servers =>
          children.every(([tab,child])=>entry.tabs.includes(tab) && tab.child===child && child.exitCode===null && child.signalCode===null) ? servers : []
        ).finally(()=>{entry.serverScan=undefined;});
      }
      const servers = await entry.serverScan;
      return current() ? {ok:true,servers} : denied();
    } catch { return {ok:false,error:'Could not check project servers'}; }
  });
  const terminal = event => [...entries.values()].find(entry => entry.view.webContents === event.sender
    && event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === asset.href);
  ipcMain.handle('helios:terminal-state', event => {
    const entry = terminal(event);
    return entry ? state(entry) : null;
  });
  function launch(entry, tab, action) {
    const previousRows = entry.keepHistory ? tab.screen?.archive() : undefined;
    const {HOME,USER,LOGNAME,PATH,LANG,LC_CTYPE,TMPDIR,HELIOS_TERMINAL_SHELL,fish_features} = process.env;
    const env = Object.fromEntries(Object.entries({HOME,USER,LOGNAME,PATH,LANG,LC_CTYPE,TMPDIR,TERM:'xterm-256color',
      HELIOS_TERMINAL_SHELL:action ? undefined : HELIOS_TERMINAL_SHELL,
      fish_features:!action && HELIOS_TERMINAL_SHELL ? fish_features : undefined,
      T3CODE_PROJECT_ROOT:action ? entry.project : undefined}).filter(([,v])=>v!==undefined));
    const args = ['-I',helper,String(tab.columns),String(tab.rows)];
    const stdio = ['pipe','pipe','pipe','pipe'];
    if (action) {
      args.push('--action');
      stdio.push('pipe');
    }
    const child = spawn('/usr/bin/python3',args,{cwd:entry.path,env,stdio});
    tab.child = child;
    tab.interactive = !action;
    tab.stopOnSettle = action?.stopOnSettle === true;
    tab.generation++;
    tab.text = previousRows ? rowsText(previousRows) : '';
    tab.status = 'Shell running';
    const screen=createScreen(tab.columns,tab.rows,reply=>{
      if(tab.child===child&&child.stdin.writable&&child.stdin.writableLength<=32_000)child.stdin.write(reply);
    },previousRows);
    tab.screen=screen;
    touchHistory(entry);
    const clean = plainOutput();
    const append = chunk => {
      tab.text = (tab.text + clean(chunk)).slice(-limit);
      const current = tab.entry;
      if (!tab.flush && current && current === visible && shown(current,tab)) tab.flush = setTimeout(()=>{
        tab.flush=undefined;
        if (tab.entry === current && shown(current,tab)) send(current);
      },80);
    };
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      screen.write(chunk);
      append(chunk);
      if (tab.entry) touchHistory(tab.entry);
    });
    child.stderr.setEncoding('utf8').on('data',append);
    child.stdin.on('error',()=>{});
    child.stdio[3].on('error',()=>{});
    child.once('error',()=>{
      if (tab.child === child) tab.child = undefined;
      releaseShell(tab);
      tab.status='Could not start the project shell';
      if (tab.entry) send(tab.entry);
    });
    child.once('close',(code,signal)=>{
      if (tab.child === child) tab.child = undefined;
      releaseShell(tab);
      if (tab.status !== 'Could not start the project shell') tab.status = tab.status === 'Stopping shell…' || signal || code > 128
        ? 'Shell stopped' : 'Shell exited' + (code ? ' ('+code+')' : '');
      if (tab.entry) send(tab.entry);
    });
    if (action) {
      const script = child.stdio[4];
      script.on('error',()=>{});
      script.end(action.command+'\0');
    }
    return child;
  }
  async function scheduleActions(id, {path,project}, trigger, at, event, claims, isCurrent) {
    if (!receipts || at < receipts.epoch || claims.get(id) === event || brainOwnsActions(project,at)) return;
    const since = trigger+'Since';
    const eligible = actions.read(project).filter(action=>action[trigger] && action[since] < at);
    if (!eligible.length) return;
    const key = JSON.stringify([id,trigger,event]);
    if (!receipts.claim(key,{pid:process.pid})) return;
    claims.set(id,event);
    const ok = await runActions(id,{path,project},trigger,eligible,current=>claims.get(id) === event && isCurrent(current)).catch(()=>false);
    receipts.finish(key,ok?'succeeded':'failed');
  }
  async function runRequiredSetup(id, location) {
    const {setup} = location;
    if (brainOwnsActions(location.project,setup.at)) return;
    const earlier = setupAttempts.get(id);
    let result = earlier?.attempt === setup.attempt ? earlier.result : undefined;
    if (!result) {
      result = (async()=>{
        if (!receipts || setup.at < receipts.epoch) return false;
        const key = JSON.stringify([id,'required-setup',setup.attempt]);
        if (!receipts.claim(key,{pid:process.pid})) {
          const state = receipts.read(key);
          return state==='started' && receipts.running(key) ? undefined : state==='succeeded';
        }
        const eligible = actions.read(location.project).filter(action=>
          action.runOnWorktreeCreate && action.runOnWorktreeCreateSince <= setup.at);
        const ok = await runActions(id,location,'runOnWorktreeCreate',eligible,current=>
          current.setup?.state === 'pending' && current.setup.attempt === setup.attempt).catch(()=>false);
        receipts.finish(key,ok?'succeeded':'failed');
        return ok;
      })().catch(()=>false);
      setupAttempts.set(id,{attempt:setup.attempt,result});
    }
    const ok = await result;
    if (ok===undefined) {
      if (setupAttempts.get(id)?.result===result) setupAttempts.delete(id);
    } else if (!quitting) await reportWorktreeSetup(id,setup.attempt,ok?'ready':'failed');
  }
  function brainOwnsActions(project, at) {
    const background = actions.background(project);
    return !!background && background.enabledAt < at;
  }
  async function runActions(id, {path,project}, trigger, eligible, isCurrent) {
    const since = trigger+'Since';
    let succeeded = true;
    for (const action of eligible) {
      for (;;) {
        if (quitting) return false;
        if (shells.size >= maxShells) await new Promise(resolve=>shellWaiters.add(resolve));
        if (quitting) return false;
        const current = await folder(id);
        if (quitting || current.path !== path || current.project !== project || !isCurrent(current)) return false;
        if (shells.size < maxShells) break;
      }
      const saved = actions.read(project).find(item=>item.id === action.id);
      if (!saved?.[trigger] || saved[since] !== action[since] || saved.command !== action.command) {
        succeeded = false;
        continue;
      }
      const existing = entries.get(id);
      const tab = makeTab(saved.name);
      if (existing?.path === path && existing.project === project && existing.tabs.length < maxTabs) attachTab(existing,tab);
      else pendingActionTabs.set(tab,{id,path,project});
      shells.add(tab);
      backgroundActions.set(tab,{id,trigger});
      trimPendingActions();
      try {
        const child = launch(tab.entry ?? {path,project},tab,saved);
        if (tab.entry) send(tab.entry);
        const cleanExit = await new Promise(resolve=>child.once('close',(code,signal)=>resolve(code===0 && !signal)));
        succeeded &&= cleanExit;
      } catch {
        succeeded = false;
        tab.status = 'Could not start the project action';
        if (tab.entry) send(tab.entry);
      } finally {
        releaseShell(tab);
        backgroundActions.delete(tab);
        trimPendingActions();
      }
    }
    return succeeded;
  }
  async function startShell(entry,tab,handle) {
    if (tab.actionOutput) return denied();
    if (tab.child || tab.starting) return {ok:true};
    if (shells.size >= maxShells) return {ok:false,error:'Stop a project shell before starting another'};
    shells.add(tab);
    tab.starting = true;
    send(entry);
    try {
      if ((await folder(entry.id)).path !== entry.path || entry !== visible || entry.suspended || entry.handle !== handle || !entry.tabs.includes(tab)) return denied();
      launch(entry,tab);
      return {ok:true};
    } catch { return {ok:false,error:'Could not open the project shell'}; }
    finally {
      tab.starting = false;
      if (!tab.child) releaseShell(tab);
      if (entry.tabs.includes(tab)) send(entry);
    }
  }
  ipcMain.handle('helios:terminal-control', async (event,action,value,tabId,handle) => {
    const entry = terminal(event);
    if (!entry || entry !== visible || entry.suspended || entry.handle !== handle) return denied();
    const tab = entry.tabs.find(tab=>tab.id===tabId);
    if (!tab || !shown(entry,tab) || tab!==entry.active && !['history','resize','attach'].includes(action)) return denied();
    if (action === 'keep-history') {
      if (typeof value !== 'boolean') return denied();
      try {
        if (value) {
          entry.keepHistory = entry.historyDirty = true;
          try { saveHistory(entry); }
          catch (error) { entry.keepHistory = entry.historyDirty = false; throw error; }
        } else {
          history.remove(entry.id);
          clearTimeout(entry.historyTimer);
          entry.historyTimer = undefined;
          entry.keepHistory = entry.historyDirty = false;
        }
        entry.historyError = undefined;
        send(entry);
        return {ok:true};
      } catch (error) { return {ok:false,error:error.message}; }
    }
    if (['actions-list','action-save','action-remove','action-run','action-import-preview','action-import','action-background'].includes(action)) {
      if (entry.actionPending) return {ok:false,error:'A project action request is already in progress'};
      entry.actionPending = true;
      try {
        const location = await folder(entry.id);
        const current = () => entry === visible && !entry.suspended && entry.handle === handle && entry.active === tab;
        if (!current() || location.path !== entry.path || location.project !== entry.project) return denied();
        const response = list => ({ok:true,actions:list,background:actions.background(entry.project)});
        if (action === 'actions-list') return response(actions.read(entry.project));
        if (action === 'action-save') return response(actions.save(entry.project,value ?? {}));
        if (action === 'action-remove') return response(actions.remove(entry.project,value));
        if (action === 'action-background') {
          if (typeof value!=='boolean') return denied();
          if (value && !actions.background(entry.project)) {
            if (!await confirmBackgroundActions(entry.owner,entry.project)) {
              return {...response(actions.read(entry.project)),cancelled:true};
            }
            const latest = await folder(entry.id);
            if (!current() || latest.path!==entry.path || latest.project!==entry.project) return denied();
          }
          actions.setBackground(entry.project,value);
          return response(actions.read(entry.project));
        }
        if (action === 'action-import-preview') {
          entry.actionPreview = undefined;
          const {candidates,skipped} = await readT3Actions(entry.path);
          if (!current()) return denied();
          const token = randomUUID();
          entry.actionPreview = {token,candidates,tab};
          return {ok:true,token,candidates,skipped};
        }
        if (action === 'action-import') {
          const preview = entry.actionPreview, indices = value?.indices;
          if (!preview || preview.token !== value?.token || preview.tab !== tab || !Array.isArray(indices)
            || !indices.length || indices.length > preview.candidates.length || new Set(indices).size !== indices.length
            || !indices.every(i=>Number.isInteger(i) && i >= 0 && i < preview.candidates.length)) return denied();
          const result = actions.importActions(entry.project,indices.map(i=>preview.candidates[i]));
          entry.actionPreview = undefined;
          return response(result);
        }
        const saved = actions.read(entry.project).find(item=>item.id===value);
        if (!saved) throw Error('This project action no longer exists');
        if (entry.tabs.length >= maxTabs) throw Error('Close a terminal tab before running a project action');
        if (shells.size >= maxShells) throw Error('Stop a project shell before running another');
        const run = addTab(entry,saved.name);
        run.columns = tab.columns;
        run.rows = tab.rows;
        selectTab(entry,run);
        try {
          launch(entry,run,saved);
          shells.add(run);
        } catch {
          run.status = 'Could not start the project action';
          throw Error(run.status);
        } finally { touchHistory(entry); send(entry); }
        return {ok:true,tab:run.id};
      } catch (e) { return {ok:false,error:e.message}; }
      finally { entry.actionPending = false; }
    }
    if (action === 'attach') {
      if (!tab.screen || value?.generation !== tab.generation || typeof value.text !== 'string') return denied();
      if (value.text.length > 16_384 || Buffer.byteLength(value.text) > 16_384) {
        return {ok:false,error:'Select a smaller terminal excerpt (up to 16 KiB)'};
      }
      const text = value.text.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,'');
      if (!text.trim()) return {ok:false,error:'Select some terminal output first'};
      entry.owner.webContents.focus();
      entry.owner.webContents.send('helios:terminal-excerpt', {id:entry.id,handle,name:tab.name,text});
      return {ok:true};
    }
    if (action === 'history') {
      if (value?.generation !== tab.generation) return denied();
      const page = tab.screen?.history(value.from, value.count);
      return page ? {ok:true,page} : denied();
    }
    if (action === 'copy-output') {
      if (value !== tab.generation) return denied();
      const text=tab.actionOutput || !tab.screen ? tab.text : tab.screen.copyText();
      if (!text?.trim()) return {ok:false,error:'There is no terminal output to copy'};
      copyText(text);
      return {ok:true};
    }
    if (action === 'find') {
      if (!tab.screen || value?.generation!==tab.generation || typeof value.query!=='string' ||
        !value.query.trim() || value.query.length>160) return denied();
      return {ok:true,...tab.screen.find(value.query)};
    }
    if (action === 'hide') { detach(entry,true); return {ok:true}; }
    if (action === 'split-ratio') {
      const {direction,ratio} = value ?? {};
      if (!entry.split || direction !== entry.split.direction || !validSplitRatio(ratio)) return denied();
      if (entry.splitRatios[direction] !== ratio) {
        entry.splitRatios[direction] = ratio;
        touchHistory(entry);
      }
      return {ok:true};
    }
    if (action === 'split') {
      if (value !== 'right' && value !== 'down') return denied();
      let newTab;
      if (entry.split) entry.split.direction = value;
      else {
        const sibling = entry.tabs.find(item=>item!==tab) ?? (newTab = addTab(entry));
        entry.split = { direction:value, tabs:[tab,sibling] };
        entry.active = sibling;
      }
      touchHistory(entry);
      send(entry);
      return newTab ? startShell(entry,newTab,handle) : {ok:true};
    }
    if (action === 'unsplit') {
      entry.split = null;
      touchHistory(entry);
      send(entry);
      return {ok:true};
    }
    if (action === 'tab-new') {
      if (entry.tabs.length >= maxTabs) return {ok:false,error:'Close a shell tab before adding another'};
      const newTab = addTab(entry);
      selectTab(entry,newTab);
      touchHistory(entry);
      send(entry);
      return startShell(entry,newTab,handle);
    }
    if (action === 'tab-select') {
      const selected = entry.tabs.find(item=>item.id === value);
      if (!selected) return denied();
      selectTab(entry,selected);
      touchHistory(entry);
      send(entry);
      return {ok:true};
    }
    if (action === 'tab-move') {
      const {id,target,side} = value ?? {};
      const from = entry.tabs.findIndex(item=>item.id===id);
      const anchor = entry.tabs.findIndex(item=>item.id===target);
      if (from<0 || anchor<0 || !['before','after'].includes(side)) return denied();
      const edge = anchor + (side==='after' ? 1 : 0);
      const to = edge - (from<edge ? 1 : 0);
      if (to!==from) {
        const [moved] = entry.tabs.splice(from,1);
        entry.tabs.splice(to,0,moved);
        touchHistory(entry);
        send(entry);
      }
      return {ok:true};
    }
    if (action === 'tab-rename') {
      const name = typeof value==='string' && value.trim();
      if (!name || name.length>60 || /[\x00-\x1f\x7f-\x9f]/.test(value)) {
        return {ok:false,error:'Enter a tab name of 1 to 60 characters on one line'};
      }
      if (tab.name!==name) {
        tab.name=name;
        touchHistory(entry);
        send(entry);
      }
      return {ok:true};
    }
    if (action === 'tab-close') {
      if (entry.tabs.length === 1) return denied();
      const index = entry.tabs.indexOf(tab);
      entry.tabs.splice(index,1);
      entry.active = entry.split?.tabs.find(item=>item!==tab) ?? entry.tabs[Math.min(index,entry.tabs.length-1)];
      entry.split = null;
      closeTab(tab);
      attachActionTabs(entry);
      attachActionOutput(entry);
      touchHistory(entry);
      flushHistory(entry);
      send(entry);
      return {ok:true};
    }
    if (action === 'stop') { stop(tab); send(entry); return {ok:true}; }
    if (action === 'resize') {
      const columns=value?.columns, rows=value?.rows;
      if (!Number.isInteger(columns)||columns<20||columns>160||!Number.isInteger(rows)||rows<4||rows>55) return denied();
      const size=tab.child?.stdio[3];
      if(size?.writable&&size.writableLength>512)return {ok:false,error:'The shell is busy'};
      tab.columns=columns;tab.rows=rows;tab.screen?.resize(columns,rows);
      if(size?.writable)size.write(columns+' '+rows+'\n');
      send(entry);
      return {ok:true};
    }
    if (action === 'start') return startShell(entry,tab,handle);
    if (action === 'line' && (typeof value !== 'string' || Buffer.byteLength(value) > 16_000 || /[\x00-\x08\x0b-\x1f\x7f]/.test(value))) return {ok:false,error:'Invalid terminal input'};
    if (action === 'keys') {
      if (typeof value !== 'string' || !value || value.includes('\0')) return {ok:false,error:'Invalid terminal keys'};
      if (Buffer.byteLength(value) > 65_536) return {ok:false,error:'Terminal input exceeds 64 KiB. Paste a smaller selection.'};
    }
    if (action === 'mouse-legacy' && (typeof value !== 'string' || value.length!==6 || !/^\x1b\[M[\x20-\xff]{3}$/.test(value))) return denied();
    if (action !== 'line' && action !== 'interrupt' && action !== 'keys' && action !== 'mouse-legacy') return denied();
    const input = tab.child?.stdin;
    if (!input?.writable || tab.status !== 'Shell running' || input.writableLength > 32_000) return {ok:false,error:'The shell is not accepting input'};
    input.write(action === 'interrupt' ? '\x03' : action === 'line' ? value+'\n' : action === 'mouse-legacy' ? Buffer.from(value,'latin1') : value);
    return {ok:true};
  });
  app.on('before-quit',()=>{ for (const entry of [...entries.values()]) dispose(entry); });
}
