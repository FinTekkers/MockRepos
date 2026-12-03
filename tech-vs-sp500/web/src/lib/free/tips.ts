// MockRepos: only the Section type, from ui-service's src/lib/free/tips.ts,
// which techVsSp500.ts imports. The rest of tips.ts serves /free/tips.

/** One live section: its figures, or the message to show instead. */
export type Section<T> = { ok: true; data: T } | { ok: false; message: string };
