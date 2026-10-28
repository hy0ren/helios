import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

type Target = 'claude' | 'codex';
type State = Record<Target, string | null>;
type Snapshot = Record<Target, { capped: boolean; resetsAt: string | null }>;

export class Caps {
  private file: string;
  private now: () => number;
  private state: State = { claude: null, codex: null };

  constructor(dataDir: string, options: { now?: () => number } = {}) {
    this.file = join(dataDir, 'caps.json');
    this.now = options.now ?? Date.now;
    let saved: unknown;
    try {
      saved = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (saved && typeof saved === 'object') {
      for (const target of ['claude', 'codex'] as const) {
        const value = (saved as Record<string, unknown>)[target];
        if (typeof value === 'string' && Number.isFinite(Date.parse(value))) this.state[target] = value;
      }
    }
    this.expire();
  }

  capped(target: Target): boolean {
    this.expire();
    return this.state[target] !== null;
  }

  hit(target: Target, resetsAt?: string): void {
    const now = this.now();
    const parsed = resetsAt === undefined ? NaN : Date.parse(resetsAt);
    const reset = Number.isFinite(parsed) ? parsed : now + 3_600_000;
    this.save({ ...this.state, [target]: reset > now ? new Date(reset).toISOString() : null });
  }

  snapshot(): Snapshot {
    this.expire();
    return {
      claude: { capped: this.state.claude !== null, resetsAt: this.state.claude },
      codex: { capped: this.state.codex !== null, resetsAt: this.state.codex },
    };
  }

  private expire(): void {
    const next = { ...this.state };
    const now = this.now();
    for (const target of ['claude', 'codex'] as const) {
      if (next[target] !== null && Date.parse(next[target]) <= now) next[target] = null;
    }
    if (next.claude !== this.state.claude || next.codex !== this.state.codex) this.save(next);
  }

  private save(next: State): void {
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    try {
      writeFileSync(temporary, `${JSON.stringify(next)}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(temporary, this.file);
      this.state = next;
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
