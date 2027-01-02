import type { ToolFileChange } from './tools/types.ts';
import type { CheckResult } from './project-checks.ts';

export type HarnessEvent =
  | { t: 'text'; v: string; sub?: string }   // sub: the subagent role that said or did it
  | { t: 'thinking'; v: string; sub?: string }   // the model's (or a subagent's) reasoning: broadcast live (wire `live: true`), never saved, numbered or replayed
  | { t: 'tool_call'; id: string; name: string; input: unknown; risk: 'read' | 'write' | 'exec'; title?: string }   // title: the target window of ask, open, wait, read and stop_session
  | { t: 'tool_result'; id: string; ok: boolean; summary: string; diff?: string; changes?: ToolFileChange[]; session?: string }   // session: the window open_session opened
  | { t: 'permission'; id: string; name: string; input: unknown; reason: string; sub?: string; title?: string; once?: true }
  | { t: 'status'; state: 'thinking' | 'running' | 'waiting' | 'idle' }
  | { t: 'backend'; target: string; reason: string }
  | { t: 'approval'; id: string; action: string; detail: string }   // an outward action waiting for Daniel in Helios
  | { t: 'error'; message: string }
  | { t: 'done'; outcome?: Outcome; deniedTools?: string[] };
// Service-owned turn result; a backend's own done never decides it.
export type Outcome = 'success' | 'error' | 'permission_denied' | 'interrupted';
// Only the session service can mint user events; backends emit HarnessEvent. The task tool passes up one kind: Daniel's message as delivered to a subagent (sub).
// from: another window asked this one; sub: Daniel talking to a subagent (queued until its current answer ends);
// undelivered: a queued message the subagent never read, because it stopped or failed first (reported once, on the turn it was queued in).
export type SessionEvent = HarnessEvent
  | { t: 'user'; v: string; from?: { id: string; title: string }; sub?: string; queued?: true; undelivered?: 'stopped' | 'error'; screenshot?: true; imageCount?: number; chatReferences?: string[]; queueResumed?: true; projectCheck?: true }
  | { t: 'permission_resolved'; id: string; decision: 'allow' | 'always' | 'deny' }
  | { t: 'project_check'; result: CheckResult }
  | { t: 'queue_cancelled'; queuePaused?: false }
  | { t: 'queue_state'; paused: boolean }
  | { t: 'queue_edited'; text: string }
  | { t: 'queue_moved'; before: string }
  | { t: 'steer'; v: string; queuedTurnId?: string }
  | { t: 'context_reset' }
  | { t: 'compacted'; summary: string; through: string; before: number; after: number; auto: boolean }   // through: the last turn the summary covers; before, after: tokens
  | { t: 'rewind'; removed: string[] }
  | { t: 'checkpoint'; state: 'saving' | 'saved' }
  | { t: 'checkpoint'; state: 'failed'; message: string };
// Sent to whoever is watching (wire `live: true`, the last seq) and, like thinking, never saved or replayed.
export type LiveEvent = { t: 'compacting'; state: 'started' | 'failed'; auto: boolean; message?: string } | { t: 'context'; percent: number; used: number; limit: number };
export type WireEvent = SessionEvent & { at?: string; seq: number; turnId: string };
