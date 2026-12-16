import { createElement as h, useEffect, useRef, useState } from 'react';
import { setTimeout as delay } from 'node:timers/promises';
import { Box, useApp, useInput, useStdout } from 'ink';
import { apply, emptyView, type View } from './model.ts';
import { Header, Transcript, PermissionCard, StatusLine, Prompt, Suggestions } from './components.ts';
import { core, MODES, type Theme } from './theme.ts';
import { COMMANDS, DESCRIBE, runCommand, type CommandContext } from '../commands.ts';
import type { Sessions } from '../session.ts';

export interface AppProps {
  api: Sessions; id: string; cwd: string; theme: Theme; first: boolean;
  files(prefix: string): Promise<string[]>;
  online?: boolean | null; caps?: string; mode?: string; backend?: string;
  shell?: CommandContext['shell']; copy?: CommandContext['copy'];
  onTurnEnd?(ms: number): void;
  columns?: number; branch?: string;
}
type ConfigPatch = Parameters<Sessions['config']>[1];
// Same rule the brain will save, shown on the card before Daniel presses "a".
export function ruleFor(name: string, input: any): string | null {
  const m = name === 'bash' ? /^git (status|diff|log|show)(\s|$)/.exec(String(input?.command ?? '')) : null;
  if (m) return `git ${m[1]}`;
  if ((name === 'write_file' || name === 'edit_file') && typeof input?.path === 'string' && /^[A-Za-z0-9_./ -]+$/.test(input.path) && !input.path.startsWith('/') && !input.path.split('/').includes('..')) return `${name === 'write_file' ? 'writes to' : 'edits to'} ${input.path}`;
  return null;
}

export function App(p: AppProps) {
  const { exit } = useApp(); const { stdout } = useStdout();
  const width = Math.max(40, p.columns ?? stdout?.columns ?? 80);
  const [session, setSession] = useState(() => ({ id: p.id })), active = useRef(session);
  const { id } = session;
  const currentSession = () => active.current === session;
  // Like the buffer, the key handler reads the newest view from a ref, never a render-old copy.
  const [view, setViewState] = useState<View>(emptyView), viewRef = useRef<View>(emptyView());
  const setView = (next: View | ((v: View) => View)) => { const n = typeof next === 'function' ? next(viewRef.current) : next; viewRef.current = n; setViewState(n); };
  // The buffer lives in a ref so keys that arrive before a re-render (a paste, a busy machine) see the latest text.
  const [lines, setShown] = useState(['']), buffer = useRef(['']);
  const setLines = (next: string[]) => { buffer.current = next; setShown(next); };
  const [hint, setHint] = useState('');
  const [streamError, setStreamError] = useState('');
  const [hidden, setHidden] = useState(''), [found, setFound] = useState<string[]>([]);
  const [mode, setShownMode] = useState(p.mode ?? 'default'), modeRef = useRef(p.mode ?? 'default');
  const setMode = (next: string) => { modeRef.current = next; setShownMode(next); };
  const configTail = useRef(Promise.resolve());
  // The chosen model shows at once; the strip switches to what actually ran once the next turn reports it.
  const [chosen, setChosen] = useState<{ backend: string; seq: number }>({ backend: p.backend ?? '', seq: 0 });
  const [frame, setFrame] = useState(0);
  const [now, setNow] = useState(Date.now());
  const history = useRef<string[]>([]), cursor = useRef(-1), lastCtrlC = useRef(0), turnStart = useRef(0), compacting = useRef('');

  useEffect(() => {
    const controller = new AbortController();
    const live = () => !controller.signal.aborted && currentSession();
    let wait = 1000;
    const connected = () => { if (live()) { setStreamError(''); wait = 1000; } };
    (async () => {
      while (live()) {
        try {
          for await (const e of p.api.events(id, viewRef.current.seq, controller.signal, connected)) {
            if (!live()) return;
            connected(); setView(v => apply(v, e));
          }
          if (live()) setStreamError('Event stream closed. Reconnecting…');
        } catch (e) { if (live()) setStreamError(`${(e as Error).message} Reconnecting…`); }
        if (live()) { await delay(wait, undefined, { signal: controller.signal }).catch(() => {}); wait = Math.min(wait * 2, 30000); }
      }
    })();
    return () => controller.abort();
  }, [session]);
  // Measured when a session opens, a turn starts or ends, the model changes, or an idle session does (a rewind, a compaction).
  // During a turn the brain reports each model call itself. The pause lets a replay finish first.
  const busy = view.state !== 'idle';
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const r = await p.api.context(id).catch(() => null);
      if (live) setView(v => ({ ...v, context: !r || r.managed ? null : r.percent }));
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [session, chosen, busy || view.seq]);
  // Only the core moves: ember breathing while thinking.
  useEffect(() => {
    if (view.state === 'idle') return;
    const timer = setInterval(() => { setFrame(f => f + 1); setNow(Date.now()); }, 500);
    return () => clearInterval(timer);
  }, [view.state]);
  useEffect(() => {
    if (view.state !== 'idle' && !turnStart.current) turnStart.current = Date.now();
    if (view.state === 'idle' && turnStart.current) { p.onTurnEnd?.(Date.now() - turnStart.current); turnStart.current = 0; }
  }, [view.state]);

  const say = (text: string, tone: 'info' | 'error' = 'info') => { if (currentSession()) setView(v => ({ ...v, items: [...v.items, { kind: 'note', text, tone, turnId: '' }] })); };
  const send = async (text: string) => { try { await p.api.send(id, text); } catch (e) { say((e as Error).message, 'error'); } };
  const lastReply = () => [...view.items].reverse().find(i => i.kind === 'helios')?.text ?? '';
  const configured = (s: { backend: string }) => {
    if (!currentSession()) return;
    setChosen({ backend: s.backend, seq: viewRef.current.seq });
  };
  const configure = (patch: ConfigPatch | (() => ConfigPatch)) => {
    const request = configTail.current.then(async () => {
      if (!currentSession()) throw new Error('The session has changed.');
      const summary = await p.api.config(id, typeof patch === 'function' ? patch() : patch);
      if (currentSession()) setMode(summary.mode);
      return summary;
    });
    configTail.current = request.then(() => {}, () => {});
    return request;
  };
  const switchTo: CommandContext['switchTo'] = next => {
    if (!currentSession() || next.id === id) return;
    turnStart.current = 0; setView(emptyView()); setStreamError(''); configured(next); setMode(next.mode);
    configTail.current = Promise.resolve();
    active.current = { id: next.id }; setSession(active.current);
  };
  const ctx: CommandContext = { api: { ...p.api, config: (_id, patch) => configure(patch),
    compact: sid => { compacting.current = sid; return p.api.compact(sid).finally(() => { if (compacting.current === sid) compacting.current = ''; }); } }, id, cwd: p.cwd, say, switchTo, exit, lastReply, send, shell: p.shell, copy: p.copy, configured };

  async function submit() {
    const text = buffer.current.join('\n'); if (!text.trim()) return;
    history.current.unshift(text); cursor.current = -1; setLines(['']); setHint('');
    if (text.startsWith('/') || text.startsWith('!')) await runCommand(text.trim(), ctx); else await send(text);
  }
  async function complete() {
    const draft = buffer.current, current = draft.at(-1)!;
    const arg = /^\/model\s+(\S*)$/.exec(current);
    if (buffer.current.length === 1 && arg) {
      const names = ['claude', 'codex', 'local', 'coder', 'general', 'free', 'auto'].filter(n => n.startsWith(arg[1].toLowerCase()));
      if (names.length === 1) setLines([`/model ${names[0]}`]); else setHint(names.join('  '));
      return;
    }
    if (buffer.current.length === 1 && current.startsWith('/') && !current.includes(' ')) {
      const matches = COMMANDS.filter(c => c.startsWith(current));
      if (matches.length === 1) setLines([matches[0] + ' ']); else setHint(matches.join('  '));
      return;
    }
    const at = /(^|\s)@([^\s]*)$/.exec(current); if (!at || at[2].includes(':')) return;
    const matches = await p.files(at[2]).catch(() => []);
    if (!currentSession() || draft !== buffer.current) return;
    if (matches.length === 1) setLines([...draft.slice(0, -1), current.slice(0, current.length - at[2].length) + matches[0]]);
    setHint(matches.length > 1 ? matches.slice(0, 8).join('  ') : matches.length ? '' : 'No matching files');
  }

  // The word being typed that / or @ can preview. Esc hides its preview until the word is gone.
  const word = lines.length === 1 && /^\/\S*$/.test(lines[0]) ? lines[0] : /(?:^|\s)(@[^\s:]*)$/.exec(lines.at(-1)!)?.[1] ?? '';
  useEffect(() => {
    if (!word) setHidden('');
    if (!word.startsWith('@')) { setFound([]); return; }
    let live = true;
    p.files(word.slice(1)).then(names => { if (live) setFound(names); }, () => { if (live) setFound([]); });
    return () => { live = false; };
  }, [word]);
  const options: [string, string][] = !word || (hidden && word.startsWith(hidden)) ? []
    : word.startsWith('/') ? COMMANDS.filter(c => c.startsWith(word)).map(c => [c, DESCRIBE[c]]) : found.map(f => ['@' + f, '']);

  useInput((input, key) => {
    if (!currentSession()) return;
    if (key.ctrl && input === 'c') {
      if (buffer.current.join('')) { setLines(['']); return; }
      // Leaving the terminal never stops the session; it keeps running in the brain.
      if (Date.now() - lastCtrlC.current < 2000) exit(); else { lastCtrlC.current = Date.now(); setHint('Press Ctrl+C again to leave. The session keeps running.'); }
      return;
    }
    // Ctrl+R: the newest earlier prompt containing what's typed so far.
    if (key.ctrl && input === 'r') {
      const query = buffer.current.join('\n'), found = history.current.find(x => x !== query && x.includes(query));
      if (found) setLines(found.split('\n')); else setHint('No earlier prompt matches');
      return;
    }
    const view = viewRef.current;
    if (key.escape && options.length) { setHidden(word); return; }
    if (key.escape) { if (view.state !== 'idle' || compacting.current === id) void p.api.interrupt(id).catch(e => say(e.message, 'error')); return; }
    if (key.tab && key.shift) {
      void configure(() => ({ mode: MODES[((MODES as readonly string[]).indexOf(modeRef.current) + 1) % MODES.length] }))
        .catch(e => say(e.message, 'error'));
      return;
    }
    if (view.permission && !buffer.current.join('')) {
      const decision = input === 'y' ? 'allow' : input === 'a' ? 'always' : input === 'n' ? 'deny' : null;
      if (decision) { void p.api.permission(id, view.permission.id, decision).catch(e => say(e.message, 'error')); return; }
    }
    if (key.tab) { void complete(); return; }
    if (key.return) {
      const last = buffer.current.at(-1)!;
      if (last.endsWith('\\')) setLines([...buffer.current.slice(0, -1), last.slice(0, -1), '']); else void submit();
      return;
    }
    if (key.upArrow || key.downArrow) {
      const h2 = history.current; if (!h2.length) return;
      cursor.current = Math.max(-1, Math.min(h2.length - 1, cursor.current + (key.upArrow ? 1 : -1)));
      setLines(cursor.current < 0 ? [''] : h2[cursor.current].split('\n')); return;
    }
    if (key.backspace || key.delete) { const last = buffer.current.at(-1)!; if (last) setLines([...buffer.current.slice(0, -1), last.slice(0, -1)]); else if (buffer.current.length > 1) setLines(buffer.current.slice(0, -1)); return; }
    if (input && !key.ctrl && !key.meta) setLines([...buffer.current.slice(0, -1), buffer.current.at(-1)! + input]);
  });

  const glow = core(p.theme, view.state === 'running' ? 'running' : view.state === 'waiting' ? 'waiting' : busy ? 'thinking' : 'idle', frame);
  const model = (view.backendSeq > chosen.seq && view.backend ? view.backend : chosen.backend || view.backend).replace('-', ' ').replace(/^local (general|coder)$/i, 'local');
  return h(Box, { flexDirection: 'column', width },
    h(Header, { theme: p.theme, cwd: p.cwd, branch: p.branch, first: p.first, width }),
    h(Transcript, { items: view.items, theme: p.theme, width, core: glow, busy, thinking: view.state === 'thinking', on: model.toLowerCase(), now }),
    view.permission ? h(PermissionCard, { permission: view.permission, theme: p.theme, width, rule: ruleFor(view.permission.name, view.permission.input) }) : null,
    h(Prompt, { theme: p.theme, lines, hint: streamError || hint, width, busy: busy && !view.permission }),
    options.length ? h(Suggestions, { theme: p.theme, options, width }) : null,
    h(StatusLine, { theme: p.theme, width, online: p.online ?? null, model: model.toLowerCase(), mode: mode as any, context: view.context, caps: p.caps ?? '' }));
}
