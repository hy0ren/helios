import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Delta, Usage } from '../../cli/stream.ts';
import { CLAUDE_LOGIN_REQUIRED } from '../../cli/claude.ts';
import type { Level } from '../../capabilities.ts';
import type { Tool } from '../tools/index.ts';
import type { HarnessContext, HarnessEvent } from '../session.ts';
import { MAX_STEPS, type LocalMessage } from './local.ts';
import { tokensOf } from '../context-usage.ts';
import { HISTORY_BYTES, historyNotice, historyLine, portableHistory } from './history.ts';

export type Provider = (opts: { prompt: string; cwd: string; signal: AbortSignal; model?: string; effort?: Level; fast?: boolean; ultra?: boolean; image?: string; images?: string[] }) => AsyncIterable<Delta>;
export class CapHit extends Error { resetsAt?: string; constructor(resetsAt?: string) { super('Usage limit reached'); this.resetsAt = resetsAt; } }
export class SensitivityRaised extends Error {}

// Claude and Codex stay tool-free (Phase 2 adapters); they answer with one JSON reply per call,
// which may batch several tool calls, and Helios's dispatcher executes each one.
export const MAX_BATCH = 8;
export function protocol(tools: Pick<Tool, 'name' | 'schema'>[]): string {
  return `Your own built-in tools are switched off on purpose. Helios runs the tools below for you and sends back the results.
Reply with exactly one JSON object and nothing else:
- To use tools: {"say":"<optional one short line for Daniel>","tools":[{"name":"<tool>","input":{...}}, ...]}. Batch up to ${MAX_BATCH} independent calls (for example several reads) in one reply; they run in order.
- When the task is done: {"final":"<your answer for Daniel>"}.
Tools:
${tools.map(t => `- ${t.name}: ${JSON.stringify(t.schema)}`).join('\n')}`;
}
export type Call = { name: string; input: Record<string, unknown> };
export type Proposal = { say?: string; tools: Call[] } | { final: string };
const callOf = (t: any, tools: Pick<Tool, 'name'>[]): Call | null =>
  t && typeof t === 'object' && !Array.isArray(t) && Object.keys(t).every(k => k === 'name' || k === 'input') && typeof t.name === 'string'
    && tools.some(x => x.name === t.name) && t.input && typeof t.input === 'object' && !Array.isArray(t.input) ? { name: t.name, input: t.input } : null;
export function parseProposal(text: string, tools: Pick<Tool, 'name'>[]): Proposal {
  // The proposal is the whole reply, or a JSON block that starts on its own line and ends the reply
  // (models often narrate a sentence first). JSON inside a sentence is never a proposal.
  const unfence = (t: string) => /^\s*```(?:json)?\s*([\s\S]*?)```\s*$/.exec(t)?.[1] ?? t;
  let value: any;
  for (const start of [0, ...[...text.matchAll(/\n(?=\s*(?:```(?:json)?\s*)?\{)/g)].map(m => m.index! + 1)]) {
    // Codex often drops the final closing brace; only that (at most two, at the very end) is repaired.
    const body = unfence(text.slice(start)).trim();
    for (const fix of ['', '}', '}}']) { try { value = JSON.parse(body + fix); break; } catch {} }
    if (value !== undefined) break;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1 && typeof value.final === 'string') return { final: value.final };
    const say = typeof value.say === 'string' && value.say.length <= 500 ? value.say.trim() : undefined;
    if (keys.every(k => ['say', 'tool', 'tools'].includes(k)) && (value.say === undefined || say !== undefined)) {
      // {"tool":{...}} is the single-call form; {"tools":[...]} batches. Every call must be valid, or none run.
      const list = 'tools' in value ? value.tools : 'tool' in value ? [value.tool] : null;
      if (Array.isArray(list) && list.length >= 1 && list.length <= MAX_BATCH && !('tool' in value && 'tools' in value)) {
        const calls = list.map(t => callOf(t, tools));
        if (calls.every(Boolean)) return { ...(say ? { say } : {}), tools: calls as Call[] };
      }
    }
  }
  // Anything else is shown as text and never executed.
  return { final: text.trim() };
}

export async function* ask(provider: Provider, prompt: string, ctx: Pick<HarnessContext, 'signal' | 'getSensitivity' | 'image' | 'images'>): AsyncGenerator<HarnessEvent, { text: string; usage?: Usage }> {
  const cwd = await mkdtemp(join(tmpdir(), 'helios-harness-'));
  try {
    if (ctx.getSensitivity() !== 'cloud') throw new SensitivityRaised();
    const {signal,image,images} = ctx;
    let text = '', done = false, usage: Usage | undefined;
    for await (const d of provider({ prompt, cwd, signal, ...(images ? { images } : image ? { image } : {}) })) {
      if (d.kind === 'text') { text += d.text; if (text.length > 200_000) throw new Error('Cloud reply too large'); }
      else if (d.kind === 'thinking') yield { t: 'thinking', v: d.text };
      else if (d.kind === 'error') { if (d.cap) throw new CapHit(d.cap.resetsAt); throw new Error(d.message === CLAUDE_LOGIN_REQUIRED ? CLAUDE_LOGIN_REQUIRED : 'Model request failed'); }
      else if (d.kind === 'done') { done = true; usage = d.usage; }
    }
    if (!done) throw new Error('Model request failed');
    return { text, usage };
  } finally { await rm(cwd, { recursive: true, force: true }); }
}

// Older tool output is trimmed so each step's prompt stays bounded; the newest results stay whole.
const KEEP_WHOLE = 6, TRIMMED = 1500;
function render(entries: { text: string; result?: boolean }[], whole = KEEP_WHOLE): string {
  const results = entries.filter(e => e.result).length;
  let seen = 0;
  return entries.map(e => {
    if (!e.result || results - ++seen < whole || e.text.length <= TRIMMED) return e.text;
    return e.text.slice(0, TRIMMED) + `\n[${e.text.length - TRIMMED} more characters trimmed; run the tool again if you need them]`;
  }).join('\n\n');
}

export async function* cloudTurn(provider: Provider, tools: Tool[], system: string, ctx: HarnessContext, text: string, steps = { used: 0 }, done: LocalMessage[] = [],
  o: { historyBytes?: number; room?: number; called?(call: { messages: number; reply: number; usage?: Usage }): void | Promise<void> } = {}): AsyncIterable<HarnessEvent> {
  const retained = portableHistory(ctx.history, o.historyBytes ?? HISTORY_BYTES.cloud);
  const entries: { text: string; result?: boolean }[] = retained.lines.map(line => ({ text: historyLine(line) }));
  if (retained.shortened) entries.unshift({ text: historyNotice(!!ctx.readProjectHistory) });
  entries.push({ text: `Daniel: ${text}` });
  async function steer(finishing = false) {
    const next = await ctx.takeSteering?.(finishing);
    if (!next) return false;
    entries.push({text:`Daniel: ${next}`});
    done.push({role:'user',content:next});
    return true;
  }
  while (true) {
    // Every call rechecks: a private result must never reach the next cloud prompt.
    if (ctx.getSensitivity() !== 'cloud') throw new SensitivityRaised();
    await steer();
    let whole = KEEP_WHOLE, conversation = render(entries);
    while (o.room !== undefined && whole > 1 && tokensOf(conversation) > o.room) conversation = render(entries, --whole);   // a long history leaves less for results
    const { text: reply, usage } = yield* ask(provider, `${system}\n\n${protocol(tools)}\n\n${conversation}`, ctx);
    await o.called?.({ messages: tokensOf(conversation), reply: tokensOf(reply), usage });
    const proposal = parseProposal(reply, tools);
    if (await steer('final' in proposal)) continue;
    if ('final' in proposal) { if (proposal.final) yield { t: 'text', v: proposal.final }; return; }
    if (proposal.say) { yield { t: 'text', v: proposal.say + '\n' }; entries.push({ text: `Helios: ${proposal.say}` }); }
    for (const call of proposal.tools) {
      if (steps.used >= MAX_STEPS) throw new Error('Step limit reached');
      steps.used++;
      const result = await ctx.runTool(call.name, call.input) as { ok: boolean; output: string };
      entries.push({ text: `Helios used ${call.name} ${JSON.stringify(call.input)}` }, { text: `Tool result (${result.ok ? 'ok' : 'failed'}): ${result.output}`, result: true });
      const id = `cloud-${steps.used}`;
      done.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.input) } }] }, { role: 'tool', tool_call_id: id, content: result.output });
    }
  }
}
