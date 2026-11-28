import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import session from 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    csrfToken?: string;
  }
}

function sessionKey(sessionId: string) {
  return createHash('sha256').update(sessionId).digest('hex');
}

export class SqliteSessionStore extends session.Store {
  constructor(private readonly database: DatabaseSync, private readonly maxAgeMs: number) {
    super();
  }

  isActive(sessionId: string) {
    return this.database.prepare('SELECT 1 FROM sessions WHERE key = ? AND expires_at > ?')
      .get(sessionKey(sessionId), Date.now()) !== undefined;
  }

  get(sessionId: string, callback: (error: unknown, data?: session.SessionData | null) => void) {
    let data: session.SessionData | undefined;
    try {
      const row = this.database.prepare('SELECT data FROM sessions WHERE key = ? AND expires_at > ?')
        .get(sessionKey(sessionId), Date.now()) as { data: string } | undefined;
      if (row) data = JSON.parse(row.data) as session.SessionData;
    } catch (error) {
      callback(error);
      return;
    }
    callback(null, data);
  }

  set(sessionId: string, data: session.SessionData, callback?: (error?: unknown) => void) {
    this.execute(callback, () => {
      const now = Date.now();
      this.database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
      this.database.prepare(`
        INSERT INTO sessions (key, data, expires_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at
      `).run(sessionKey(sessionId), JSON.stringify(data), now + this.maxAgeMs);
    });
  }

  touch(sessionId: string, _data: session.SessionData, callback?: (error?: unknown) => void) {
    this.execute(callback, () => {
      const now = Date.now();
      this.database.prepare('UPDATE sessions SET expires_at = ? WHERE key = ? AND expires_at > ?')
        .run(now + this.maxAgeMs, sessionKey(sessionId), now);
    });
  }

  destroy(sessionId: string, callback?: (error?: unknown) => void) {
    this.execute(callback, () => {
      this.database.prepare('DELETE FROM sessions WHERE key = ?').run(sessionKey(sessionId));
    });
  }

  private execute(callback: ((error?: unknown) => void) | undefined, operation: () => void) {
    try {
      operation();
    } catch (error) {
      callback?.(error);
      return;
    }
    callback?.();
  }
}
