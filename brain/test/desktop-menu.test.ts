import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { installMenu } from '../../desktop/menu.mjs';
import { createRemoteBrains } from '../../desktop/remote-brains.mjs';
import { STARTUP_URL, startupAsset } from '../../desktop/startup.mjs';

function fixture() {
  let url = 'helios://app/', loading = false, destroyed = false, top = false, installed: any;
  const sent: unknown[] = [], windows: string[] = [], companions: string[] = [];
  const main = { isDestroyed: () => destroyed, isAlwaysOnTop: () => top, setAlwaysOnTop: (value: boolean) => { top = value; },
    webContents: { getURL: () => url, isLoadingMainFrame: () => loading, send: (...args: unknown[]) => sent.push(args) } };
  const companion = { open: () => companions.push('open'), collapse: () => companions.push('collapse'), hide: () => companions.push('hide') };
  const Menu = { buildFromTemplate: (items: any[]) => {
    const find = (list: any[], id: string): any => list.map(item => item.id === id ? item : item.submenu && find(item.submenu, id)).find(Boolean);
    return { items, getMenuItemById: (id: string) => find(items, id) };
  }, setApplicationMenu: (value: any) => { installed = value; } };
  const refresh = installMenu({ Menu, platform: 'darwin', getMain: () => main, showMain: () => windows.push('show'), getCompanion: () => companion });
  return { sent, windows, companions, refresh, menu: () => installed, item: (id: string) => installed.getMenuItemById(id),
    url: (value: string) => { url = value; refresh(); }, loading: (value: boolean) => { loading = value; refresh(); }, destroy: () => { destroyed = true; refresh(); } };
}

test('the remote Brain launcher returns the HTTPS origin without the pairing code', async () => {
  const launches: string[] = [];
  const open = createRemoteBrains({external: (url: string) => { launches.push(url); }});
  const origin = 'https://studio.tailnet.ts.net', pair = origin+'/#/pair/fixture_pairing_code123';
  for (const rejected of ['http://studio.tailnet.ts.net','http://localhost:4100','helios://app/',
    'https://studio.tailnet.ts.net@outside.example', 'https://studio.tailnet.ts.net.outside.example',
    origin+':444',origin+'/api/people',origin+'/?key=1',origin+'/#/projects']) {
    assert.equal((await open(rejected,true)).ok,false,rejected);
  }
  assert.deepEqual(await open(origin,true),{ok:true,origin});
  assert.deepEqual(await open(pair,true),{ok:true,origin});
  assert.deepEqual(launches,[origin+'/#/chats/start',pair]);
});

test('native menus provide app actions, standard editing roles and distinct chat/window shortcuts', () => {
  const f = fixture();
  assert.deepEqual(f.menu().items.map((m: any) => m.label), ['Helios', 'File', 'Edit', 'View', 'Window']);
  assert.equal(f.item('new-chat').accelerator, 'CmdOrCtrl+N');
  assert.equal(f.item('new-chat-tab').accelerator, 'CmdOrCtrl+T');
  assert.equal(f.item('close-chat').accelerator, 'CmdOrCtrl+W');
  assert.equal(f.item('close-window').accelerator, 'CmdOrCtrl+Shift+W');
  assert.equal(f.item('reopen-closed-tab').accelerator, 'CmdOrCtrl+Shift+T');
  assert.equal(f.item('reopen-preview-tab').accelerator, undefined);
  const roles = f.menu().items.flatMap((m: any) => m.submenu || []).map((m: any) => m.role);
  for (const role of ['undo', 'redo', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'selectAll', 'reload', 'resetZoom', 'zoomIn', 'zoomOut', 'togglefullscreen', 'minimize', 'zoom']) assert.ok(roles.includes(role), role);
  for (const id of ['new-chat', 'new-project', 'new-section', 'new-pillar', 'search', 'settings', 'toggle-sidebar', 'toggle-panel', 'go-trash', 'go-chats', 'next-chat', 'previous-chat']) {
    f.item(id).click(); assert.deepEqual(f.sent.at(-1), ['helios:menu', id]);
  }
  const places = f.menu().items.find((m: any) => m.label === 'View').submenu.find((m: any) => m.label === 'Go to').submenu;
  assert.equal(places[places.findIndex((m: any) => m.label === 'Chats') + 1].label, 'Map');
  assert.equal(f.item('go-map').accelerator, undefined); f.item('go-map').click(); assert.deepEqual(f.sent.at(-1), ['helios:menu', 'go-map']);
  f.refresh.setShortcuts([['new-chat-tab','Alt+Meta+Digit7'],['new-chat',''],['toggle-terminal','Meta+KeyK'],['close-window','Meta+KeyT']]);
  assert.equal(f.item('new-chat-tab').accelerator, 'Alt+Command+7');
  assert.equal(f.item('new-chat').accelerator, undefined);
  assert.equal(f.item('toggle-terminal').accelerator, 'Control+`');
  assert.equal(f.item('close-window').accelerator, 'CmdOrCtrl+Shift+W');
  f.item('new-chat-tab').click(); assert.deepEqual(f.sent.at(-1), ['helios:menu','new-chat-tab']);
});

test('only the remote menu command reaches the bundled startup page', async () => {
  const f = fixture();
  for (const url of ['data:text/html,Starting', 'helios://app/__companion/index.html', 'https://example.com/', 'helios://app.evil/', 'helios://app/other', STARTUP_URL+'?other=1']) {
    f.url(url); assert.equal(f.item('new-chat').enabled, false); f.item('new-chat').click();
    assert.equal(f.item('remote-brains').enabled, false); f.item('remote-brains').click();
  }
  assert.deepEqual(f.sent, []);
  f.url(STARTUP_URL);
  assert.equal(f.item('new-chat').enabled, false); f.item('new-chat').click();
  assert.equal(f.item('remote-brains').enabled, true); f.item('remote-brains').click();
  assert.deepEqual(f.sent.splice(0), [['helios:menu', 'remote-brains']]);
  const asset = await startupAsset(new Request(STARTUP_URL));
  assert.equal(asset?.status,200);
  assert.match(asset?.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  assert.equal((await startupAsset(new Request(STARTUP_URL,{method:'POST'})))?.status,404);
  assert.equal((await startupAsset(new Request(STARTUP_URL+'?anything')))?.status,404);
  f.url('helios://app/#/chats/start'); f.loading(true);
  assert.equal(f.item('new-chat').enabled, false); f.item('new-chat').click(); assert.deepEqual(f.sent, []);
  f.loading(false); assert.equal(f.item('new-chat').enabled, true); f.item('new-chat').click();
  assert.deepEqual(f.sent, [['helios:menu', 'new-chat']]);
  f.destroy(); assert.equal(f.item('new-chat').enabled, false);
});

test('companion and window menu controls use native actions without renderer privileges', () => {
  const f = fixture(); f.item('ask-helios').click(); f.item('show-orb').click(); f.item('hide-orb').click(); f.item('show-main').click();
  assert.deepEqual(f.companions, ['open', 'collapse', 'hide']); assert.deepEqual(f.windows, ['show']); assert.deepEqual(f.sent, []);
  f.item('always-on-top').click({ checked: true }); f.refresh(); assert.equal(f.item('always-on-top').checked, true);
});

const bridgeSource = await readFile(new URL('../../app/shell/48-desktop.js', import.meta.url), 'utf8');
const commandSource = await readFile(new URL('../../app/shell/44-commands.js', import.meta.url), 'utf8');
test('renderer menu commands use existing UI actions and ignore unknown or modal-blocked commands', () => {
  let receive: any, modal: object | null = null;
  const calls: any[] = [], buttons = new Map(['tb-side', 'tb-back', 'tb-fwd'].map(id => [id, { click: () => calls.push(id) }]));
  const H = { current: { section: 'chats', page: 'start' }, sections: [], on() {}, dialogs: { addProject: () => calls.push('project'), addSection: () => calls.push('section'), addPillar: () => calls.push('pillar') },
    navigate: (...args: unknown[]) => calls.push(args), openSettings: () => calls.push('settings'), search: { open: () => calls.push('search') },
    panel: { isOpen: () => true, open: () => calls.push('open-panel'), toggle: () => calls.push('toggle-panel'), ask: () => calls.push('focus-chat'),
      tabs: { open: () => calls.push('new-chat'), list: () => [{ id: 'tab-1', active: true }], close: (id: string) => calls.push(['close', id]), next: () => calls.push('next'), prev: () => calls.push('prev') } } };
  const desktop = { onMenu: (fn: any) => { receive = fn; } };
  const context = { navigator:{platform:'MacIntel'}, window: { Helios: H, heliosDesktop: desktop, addEventListener() {} },
    document: { addEventListener() {}, querySelectorAll: () => modal ? [modal] : [], getElementById: (id: string) => buttons.get(id) } };
  runInNewContext(commandSource,context);
  runInNewContext(bridgeSource,context);
  receive('new-chat'); assert.deepEqual(calls, ['new-chat', 'focus-chat']);
  receive('new-project'); receive('search'); receive('toggle-sidebar'); receive('go-trash'); receive('next-chat'); receive('close-chat');
  assert.ok(calls.includes('project')); assert.ok(calls.includes('search')); assert.ok(calls.includes('tb-side')); assert.ok(calls.includes('next'));
  assert.deepEqual(calls.at(-1), ['close', 'tab-1']);
  const count = calls.length; receive('arbitrary-code'); modal = {}; receive('new-chat'); receive('go-trash'); assert.equal(calls.length, count);
  const fileDialog = {};
  Object.assign(H, {live:true,workspace:{windows:()=>[{focused:true,pane:{projectFileDialog:fileDialog,searchProjectContents:()=>calls.push('project-content-search')}}]}});
  receive('project-content-search');
  assert.equal(calls.length,count,'project search respects other dialogs');
  modal = fileDialog;
  receive('project-content-search');
  assert.equal(calls.at(-1),'project-content-search','project search can toggle its own dialog');
});
