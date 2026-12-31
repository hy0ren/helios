import type { Vault, Note } from '../vault.ts';
import type { EventLog } from '../log.ts';
import type { Delta } from '../cli/stream.ts';
import type { Extra } from '../local-llm.ts';
import { localEndpoint, LLAMA_REQUIRED, type LocalEndpoint, type LocalModels } from '../omlx.ts';
import { route } from '../router.ts';
import { DAILY } from './prompts.ts';
import type { Quote } from '../connectors/markets.ts';
import type { Headline } from '../connectors/news.ts';

export interface Sources {
  mail(): Promise<any[]>; events(date: string): Promise<any[]>; holdings(): Promise<any[]>;
  quotes(symbols: string[]): Promise<Quote[]>; headlines(): Promise<Headline[]>;
  people?(date: string): Promise<{ id: string; name: string; why: string }[]>;
  commitments?(): Promise<{ items: { title: string; due: string; source: string }[]; unavailable: string[] }>;
  wellness?(date: string): Promise<string[]>;
}
export interface DailyOptions {
  vault: Pick<Vault, 'write'>; log: Pick<EventLog, 'append'>; sources: Sources;
  models: LocalModels;
  local(url: LocalEndpoint, messages: { role: 'system' | 'user'; content: string }[], signal: AbortSignal, o?: { maxTokens?: number; extra?: Extra }): AsyncIterable<Delta>;
  // Only for asserting the routing; a briefing is always a summarize request.
  route?: typeof route;
}
// Mail sync looks back 2 days; older threads (archived, or long settled) stop reaching the briefing a day after that.
const MAIL_DAYS = 3;
const UNAVAILABLE: Record<keyof Sources, string> = { commitments: 'Commitments', mail: 'Email', events: 'Calendar', holdings: 'Holdings', quotes: 'Markets', headlines: 'News', people: 'People', wellness: 'Wellness' };
async function attempt<T>(name: keyof Sources, fn: () => Promise<T>, missing: string[]): Promise<T | null> {
  try { return await fn(); }
  catch (e) { missing.push(`${UNAVAILABLE[name]} unavailable: ${(e as Error).message}`); return null; }
}

export function createDaily(o: DailyOptions) {
  const pick = o.route ?? route;
  async function compose(input: object, signal: AbortSignal): Promise<{ headline: string; prose: string; why: string[] }> {
    const r = pick({ kind: 'summarize', choice: 'Auto', sensitivity: 'local', internet: false, caps: { capped: () => false } });
    // The briefing holds mail and money: it is written on the Studio, never by a cloud model.
    if ('wait' in r || r.target !== 'local-general') throw new Error('Briefing must run on Local general');
    const url = localEndpoint(o.models, 'general', true); if (!url) throw new Error(o.models.endpoint ? LLAMA_REQUIRED : 'Local general is not loaded');
    let text = '', done = false;
    for await (const d of o.local(url, [{ role: 'system', content: DAILY }, { role: 'user', content: JSON.stringify(input) }], signal, { maxTokens: 3000, extra: { chat_template_kwargs: { enable_thinking: false } } })) {
      if (d.kind === 'text') text += d.text; else if (d.kind === 'error') throw new Error('Local general failed'); else if (d.kind === 'done') done = true;
    }
    if (!done) throw new Error('Local general failed');
    const json = /\{[\s\S]*\}/.exec(text)?.[0];
    try {
      const v = JSON.parse(json ?? '');
      if (typeof v.headline === 'string' && typeof v.prose === 'string') return { headline: v.headline.slice(0, 300), prose: v.prose, why: Array.isArray(v.why) ? v.why.map((w: unknown) => String(w).slice(0, 300)) : [] };
    } catch {}
    return { headline: text.split('\n')[0].slice(0, 300), prose: text, why: [] };
  }

  async function writeDaily(date: string, signal: AbortSignal = new AbortController().signal): Promise<Note> {
    const missing: string[] = [];
    const mail = await attempt('mail', o.sources.mail, missing) ?? [];
    const events = await attempt('events', () => o.sources.events(date), missing) ?? [];
    const holdings = await attempt('holdings', o.sources.holdings, missing) ?? [];
    const tickers = holdings.map(h => `${String(h.t).toLowerCase()}.us`);
    const quotes = await attempt('quotes', () => o.sources.quotes(tickers), missing) ?? [];
    const news = (await attempt('headlines', o.sources.headlines, missing) ?? []).slice(0, 6);
    const people = o.sources.people ? await attempt('people', () => o.sources.people!(date), missing) ?? [] : [];
    const wellness = o.sources.wellness ? await attempt('wellness', () => o.sources.wellness!(date), missing) ?? [] : [];
    const pct = (sym: string) => quotes.find(q => q.sym === sym)?.pct ?? null;
    const total = holdings.reduce((sum, h) => sum + (Number(h.sh) || 0) * (Number(h.px) || 0), 0);
    // Day change weighted by value, from holdings that have a quote; null when none do.
    const priced = holdings.filter(h => pct(`${String(h.t).toLowerCase()}.us`) !== null);
    const pricedValue = priced.reduce((s, h) => s + h.sh * h.px, 0);
    const dayPct = pricedValue ? Math.round(priced.reduce((s, h) => s + h.sh * h.px * pct(`${String(h.t).toLowerCase()}.us`)!, 0) / pricedValue * 100) / 100 : null;
    const fm = {
      mail: mail.filter(m => (m.hand || m.urgent || m.due) && m.status !== 'sent' && !(Date.parse(m.when) < Date.parse(`${date}T00:00:00Z`) - MAIL_DAYS * 864e5)).slice(0, 10).map(m => ({ id: m.id, from: m.from, subj: m.subj, due: m.due ?? '', draft: m.draft ?? '' })),
      today: events.map(e => e.id),
      markets: ['^spx', '^ndq', '^dji'].map(sym => ({ sym, pct: pct(sym) })).filter(m => m.pct !== null),
      gold: pct('xauusd'),
      holdings: { total: Math.round(total * 100) / 100, dayPct },
      wellness, people,
    };
    const tasks = o.sources.commitments && await attempt('commitments', o.sources.commitments, missing);
    for (const source of tasks?.unavailable ?? []) missing.push(source + ' unavailable');
    const openTasks = (tasks?.items ?? []).filter(t => !t.due || t.due.slice(0, 10) <= date)
      .slice(0, 5).map(({ title, due, source }) => ({ title, due, source }));
    const input = { date, openTasks, unavailable: missing, needsReply: fm.mail, events: events.map(e => ({ title: e.title, s: e.s, e: e.e, allDay: e.allDay })), markets: fm.markets, gold: fm.gold, holdings: fm.holdings, news: news.map(n => ({ source: n.source, title: n.title })), reachOut: people, wellness };
    const written = await compose(input, signal);
    const body = [written.prose.trim(), ...missing].join('\n\n') + '\n';
    const note = await o.vault.write(`Briefings/Daily/${date}.md`, {
      id: `briefing-${date}`, type: 'briefing', sensitivity: 'local', source: { kind: 'service', ref: 'herald' }, date, headline: written.headline, ...fm,
      news: news.map((n, i) => ({ title: n.title, why: written.why[i] ?? '', link: n.link, source: n.source })),
    }, body);
    await o.log.append({ type: 'notify', source: 'agent', by: 'Herald', tone: 'info', title: "This morning's briefing is ready", link: ['briefing', 'today'] });
    return note;
  }
  return { writeDaily };
}
