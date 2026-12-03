// MockRepos: ui-service's src/lib/free/tips.ts trimmed to the one export
// the ETF page uses ($lib/free/etf re-exports Section from here).

/** One live section: its figures, or the message to show instead. */
export type Section<T> = { ok: true; data: T } | { ok: false; message: string };
