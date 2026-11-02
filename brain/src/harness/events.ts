export type HarnessEvent =
  | { t: 'text'; v: string }
  | { t: 'tool_call'; id: string; name: string; input: unknown; risk: 'read' | 'write' | 'exec' }
  | { t: 'tool_result'; id: string; ok: boolean; summary: string; diff?: string }
  | { t: 'permission'; id: string; name: string; input: unknown; reason: string }
  | { t: 'status'; state: 'thinking' | 'running' | 'waiting' | 'idle' }
  | { t: 'backend'; target: string; reason: string }
  | { t: 'approval'; id: string; action: string; detail: string }   // an outward action waiting for Daniel in Helios
  | { t: 'error'; message: string }
  | { t: 'done'; outcome?: Outcome; deniedTools?: string[] };
// Service-owned turn result; a backend's own done never decides it.
export type Outcome = 'success' | 'error' | 'permission_denied' | 'interrupted';
// Only the session service can mint user events; backends emit HarnessEvent.
export type SessionEvent = HarnessEvent | { t: 'user'; v: string } | {t:'permission_resolved';id:string;decision:'allow'|'always'|'deny'};
export type WireEvent = SessionEvent & { seq: number; turnId: string };
