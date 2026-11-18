import { isAbsolute } from 'node:path';
import { tool, type Tool, type ToolContext, type ToolResult, type Sensitivity } from './types.ts';
import { PRIVATE_TITLE, titleFor, type Choice, type HarnessContext } from '../session.ts';
import { EXTERNAL, isExternal } from '../backends/external.ts';

// One project window asks another (Daniel's calls, Nov 17). The harness checks busy, self and local-only senders with the
// message; the asked window works under its own mode and prompts. This side waits, stops and reports.
// A dispatcher (Nov 17) also opens windows in known folders and waits for, reads and stops the ones it opened: the harness
// holds every rule (folders, limits, mode, sensitivity out, whose windows), so the harness tools and Hermes's window token
// (agent-api.ts) share them.
type Answer = { outcome?: string; text: string; touched: string[]; sensitivity: Sensitivity };
export interface Talk {
  list(): { id: string; title: string; cwd: string; backend: string; sensitivity: Sensitivity; state: string }[];
  // Titles come back as the asking window may see them (titleFor); name() reads it when the line is written.
  ask(from: string, to: string, message: string, level: Sensitivity): Promise<{ turnId: string; name(): string; answer: Promise<Answer> }>;
  interrupt(id: string, turnId?: string): Promise<unknown>;
  open(from: string, o: { backend: Choice; cwd: string; text: string }): Promise<{ session: string; title: string }>;
  wait(from: string, to: string): Promise<{ name(): string; answer: Promise<Answer> }>;
  read(from: string, to: string): { title: string; state: string; answer: string; steps: { step: string; ok?: boolean; result?: string }[]; sensitivity: Sensitivity };
  stop(from: string, to: string): Promise<{ title: string; stopped: boolean }>;
}
const HARNESSES = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder', 'Free', ...EXTERNAL];
const WAIT = 30 * 60_000;
const session = { required: ['session'], properties: { session: { type: 'string' } } };
function sender(ctx: ToolContext): HarnessContext {
  if (!ctx.harness) throw new Error('Only a Helios session can talk to other windows');
  return ctx.harness as HarnessContext;
}
// Sensitivity back: Helios's own windows rise to the answer's level (the dispatcher does it before the model sees it).
// Hermes only runs at cloud, so an answer above cloud never reaches it.
const withheld = (me: HarnessContext, level: Sensitivity, title: string) =>
  isExternal(me.session.backend) && level !== 'cloud' ? `${title} answered, but its answer is local-only. Daniel can read it in that window.` : undefined;

export function createSessionTools(o: { harness: () => Talk; waitMs?: number }): Tool[] {
  // ask and wait: the answer, the 30-minute limit, and Stop (which interrupts the target only for ask).
  async function settle(ctx: ToolContext, me: HarnessContext, name: () => string, answer: Promise<Answer>, stop?: () => Promise<unknown>): Promise<ToolResult> {
    let timer: ReturnType<typeof setTimeout> | undefined, onAbort = () => {};
    const stopped = new Promise<'stopped'>(r => { onAbort = () => r('stopped'); ctx.signal.addEventListener('abort', onAbort, { once: true }); if (ctx.signal.aborted) r('stopped'); });
    const late = new Promise<'late'>(r => { timer = setTimeout(() => r('late'), o.waitMs ?? WAIT); });
    try {
      const r = await Promise.race([answer, stopped, late]);
      if (r === 'stopped') { await stop?.(); return { ok: false, output: 'Stopped' }; }
      if (r === 'late') return { ok: false, output: `${name()} hasn't answered yet.` };   // it keeps working
      if (r.outcome === 'interrupted') return { ok: false, output: `${name()} was stopped.` };
      const held = withheld(me, r.sensitivity, name());
      if (held) return { ok: true, output: held };
      return { ok: r.outcome !== 'error', output: (r.text || '(no answer)') + (r.touched.length ? `\n\nFiles touched: ${r.touched.join(', ')}` : ''), touched: r.touched, sensitivity: r.sensitivity };
    } finally { clearTimeout(timer); ctx.signal.removeEventListener('abort', onAbort); }
  }
  const list = tool('list_sessions', 'read', { properties: {} }, async () => {}, async (_input, ctx) => {
    const me = sender(ctx);
    // A window above this one's level keeps its title and folder to itself: they can hold local-only words.
    const rows = o.harness().list().filter(s => s.id !== me.session.id).map(s => titleFor(s, me.getSensitivity()) === PRIVATE_TITLE
      ? { id: s.id, title: PRIVATE_TITLE, model: s.backend, busy: s.state !== 'idle' }
      : { id: s.id, title: s.title, folder: s.cwd, model: s.backend, busy: s.state !== 'idle' });
    return { ok: true, output: rows.length ? JSON.stringify(rows) : 'No other windows are open.' };
  });
  // Risk write: Ask first asks Daniel, Accept edits (or an earlier Always allow) sends, Plan refuses. Daniel's call, Nov 17.
  const ask = tool('ask_session', 'write', { required: ['session', 'message'], properties: { session: { type: 'string' }, message: { type: 'string' } } },
    async input => { if (!input.message.trim() || input.message.length > 100_000) throw new Error('Give the window a message'); },
    async (input, ctx) => {
      const me = sender(ctx), talk = o.harness();
      const { turnId, name, answer } = await talk.ask(me.session.id, input.session, input.message, me.getSensitivity());
      return settle(ctx, me, name, answer, () => talk.interrupt(input.session, turnId));
    });
  // Risk read: opening needs no prompt (Daniel's call, Nov 17); the harness refuses it in Plan.
  const open = tool('open_session', 'read', { required: ['harness', 'folder', 'task'], properties: { harness: { type: 'string', enum: HARNESSES }, folder: { type: 'string' }, task: { type: 'string' } } },
    async input => {
      if (!HARNESSES.includes(input.harness)) throw new Error(`harness is one of ${HARNESSES.join(', ')}`);
      if (!isAbsolute(input.folder)) throw new Error('Give the folder as an absolute path');
      if (!input.task.trim() || input.task.length > 100_000) throw new Error('Give the window a task');
    },
    async (input, ctx) => {
      const r = await o.harness().open(sender(ctx).session.id, { backend: input.harness, cwd: input.folder, text: input.task });
      return { ok: true, output: JSON.stringify(r), session: r.session };
    });
  const wait = tool('wait_session', 'read', session, async () => {}, async (input, ctx) => {
    const me = sender(ctx), { name, answer } = await o.harness().wait(me.session.id, input.session);
    return settle(ctx, me, name, answer);
  });
  const read = tool('read_session', 'read', session, async () => {}, async (input, ctx) => {
    const me = sender(ctx), r = o.harness().read(me.session.id, input.session), held = withheld(me, r.sensitivity, r.title);
    if (held) return { ok: true, output: JSON.stringify({ state: r.state, answer: held, steps: [] }) };
    return { ok: true, output: JSON.stringify({ state: r.state, answer: r.answer, steps: r.steps }), sensitivity: r.sensitivity };
  });
  const stop = tool('stop_session', 'read', session, async () => {}, async (input, ctx) => {
    const r = await o.harness().stop(sender(ctx).session.id, input.session);
    return { ok: true, output: r.stopped ? `Stopped ${r.title}.` : `${r.title} isn't working.` };
  });
  return [
    { ...list, description: 'List the other project windows: id, title, folder, model and whether each is busy.' },
    { ...ask, description: 'Send another project window a message and wait for its answer. It works under its own rules and returns its answer and the files it touched.' },
    { ...open, description: 'Open a new project window on a harness, in a folder Helios already knows, and give it a task. Returns at once with { session, title }, so several can work in parallel; follow them with wait_session or read_session.' },
    { ...wait, description: 'Wait for a window you opened to finish its current turn. Returns its answer and the files it touched.' },
    { ...read, description: 'Look at a window you opened without waiting: its state (working, waiting on Daniel, idle), its last answer and its last ten steps.' },
    { ...stop, description: 'Stop the current turn of a window you opened.' },
  ];
}
