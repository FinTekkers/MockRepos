// MockRepos: the two shared types sigma.ts and chop.ts use, from
// ui-service's src/lib/free/tips.ts (Section) and techVsSp500.ts (Close),
// whose other contents this page doesn't need.

/** One live section: its figures, or the message to show instead. */
export type Section<T> = { ok: true; data: T } | { ok: false; message: string };

/** One stored daily close, oldest first. */
export interface Close {
  date: string; // "YYYY-MM-DD" (UTC, as /data/prices shows it)
  close: number;
}
