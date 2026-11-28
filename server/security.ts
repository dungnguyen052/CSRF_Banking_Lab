import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, RequestHandler, Response } from 'express';
import type { TransferBalances, User } from './database.js';

export const sessionCookieName = 'banklab.sid';

const apiPaths = new Set([
  '/api/health', '/api/session', '/api/login', '/api/logout', '/api/dashboard',
  '/api/transactions', '/api/transfers', '/api/security', '/api/security/check', '/api/reset',
]);
const contentTypes = new Set([
  'application/json', 'application/x-www-form-urlencoded', 'multipart/form-data',
  'text/plain', 'application/octet-stream',
]);

export interface AuditEntry {
  requestId: string;
  createdAt: string;
  username: string | null;
  method: string;
  path: string;
  origin: string | null;
  referer: string | null;
  contentType: string | null;
  sessionCookie: 'present' | 'absent';
  tokenStatus: 'valid' | 'invalid' | 'missing' | 'not-checked';
  status: number;
  durationMs: number;
  authentication: 'authenticated' | 'anonymous' | 'denied';
  csrf: 'passed' | 'rejected' | 'not-checked';
  outcome: 'accepted' | 'rejected';
  reason: string | null;
  response: { code: string; message: string };
  transactionId: string | null;
  before: TransferBalances | null;
  after: TransferBalances | null;
}

export function auditOf(res: Response): AuditEntry {
  return res.locals.audit as AuditEntry;
}

export function currentUser(res: Response): User | undefined {
  return res.locals.user as User | undefined;
}

function parseUrl(value: string | undefined) {
  if (!value?.trim() || value === 'null') return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.username || parsed.password || !['http:', 'https:'].includes(parsed.protocol)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function displaySource(value: string | undefined, allowed: string, isReferer = false) {
  if (value === undefined) return null;
  if (value === 'null') return 'null';
  const url = parseUrl(value);
  if (!url) return '(giá trị không hợp lệ)';
  if (url.origin !== allowed) return '(nguồn ngoài ứng dụng)';
  if (!isReferer) return allowed;
  const path = url.pathname === '/' || apiPaths.has(url.pathname) ? url.pathname : '/[đã ẩn]';
  return allowed + path;
}

function displayContentType(request: Request) {
  const type = request.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  return type ? (contentTypes.has(type) ? type : '(kiểu khác)') : null;
}

export function observeRequests(database: DatabaseSync, allowed: string): RequestHandler {
  const insert = database.prepare(`
    INSERT INTO security_logs (request_id, user_id, outcome, created_at, details) VALUES (?, ?, ?, ?, ?)
  `);
  return (req, res, next) => {
    const startedAt = performance.now();
    const path = req.baseUrl + req.path;
    const entry: AuditEntry = {
      requestId: randomUUID(),
      createdAt: new Date().toISOString(),
      username: null,
      method: req.method,
      path: apiPaths.has(path) ? path : '/api/[đã ẩn]',
      origin: displaySource(req.get('origin'), allowed),
      referer: displaySource(req.get('referer'), allowed, true),
      contentType: displayContentType(req),
      sessionCookie: /(?:^|;\s*)banklab\.sid=/.test(req.get('cookie') ?? '') ? 'present' : 'absent',
      tokenStatus: 'not-checked',
      status: 0,
      durationMs: 0,
      authentication: 'anonymous',
      csrf: 'not-checked',
      outcome: 'accepted',
      reason: null,
      response: { code: 'OK', message: 'Yêu cầu đã được xử lý.' },
      transactionId: null,
      before: null,
      after: null,
    };
    res.locals.audit = entry;
    res.setHeader('X-Request-Id', entry.requestId);
    res.setHeader('Cache-Control', 'no-store');
    res.once('finish', () => {
      entry.durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
      entry.status = res.statusCode;
      entry.outcome = entry.status < 400 ? 'accepted' : 'rejected';
      const isRead = req.method === 'GET' || req.method === 'HEAD';
      if (isRead && (entry.outcome === 'accepted' || !apiPaths.has(path))) return;
      try {
        insert.run(entry.requestId, currentUser(res)?.id ?? null, entry.outcome, entry.createdAt, JSON.stringify(entry));
      } catch {
        console.error('Không thể ghi nhật ký bảo mật.', entry.requestId);
      }
    });
    next();
  };
}

export function stateChangePolicy(allowed: string): RequestHandler {
  return (req, res, next) => {
    const audit = auditOf(res);
    const origin = req.get('origin');
    const referer = req.get('referer');
    const fetchSite = req.get('sec-fetch-site');
    const observedSource = origin ?? parseUrl(referer)?.origin;
    if (observedSource !== allowed) {
      audit.csrf = 'rejected';
      respondError(res, 403, 'CSRF_ORIGIN', 'Origin hoặc Referer không khớp với ứng dụng.');
      return;
    }
    if (fetchSite !== undefined && fetchSite !== 'same-origin') {
      audit.csrf = 'rejected';
      respondError(res, 403, 'CSRF_FETCH_METADATA', 'Fetch Metadata không xác nhận yêu cầu cùng origin.');
      return;
    }
    const submitted = req.get('x-csrf-token');
    const expected = req.session.csrfToken;
    if (!submitted) {
      audit.tokenStatus = 'missing';
      audit.csrf = 'rejected';
      respondError(res, 403, 'CSRF_TOKEN_MISSING', 'Yêu cầu thiếu CSRF Token.');
      return;
    }
    if (!expected || !/^[0-9a-f]{64}$/.test(submitted) ||
      !timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(submitted, 'hex'))) {
      audit.tokenStatus = 'invalid';
      audit.csrf = 'rejected';
      respondError(res, 403, 'CSRF_TOKEN_INVALID', 'CSRF Token không hợp lệ cho phiên này.');
      return;
    }
    audit.tokenStatus = 'valid';
    audit.csrf = 'passed';
    next();
  };
}

export function respondError(res: Response, status: number, code: string, message: string) {
  const audit = auditOf(res);
  audit.reason = message;
  audit.response = { code, message };
  res.status(status).json({ error: { code, message }, requestId: audit.requestId });
}

export function securityOverview(database: DatabaseSync, userId: number, origin: string, secure: boolean) {
  const scope = "(user_id = ? OR (user_id IS NULL AND outcome = 'rejected'))";
  const counts = database.prepare(`SELECT outcome, COUNT(*) AS count FROM security_logs WHERE ${scope} GROUP BY outcome`)
    .all(userId) as Array<{ outcome: 'accepted' | 'rejected'; count: number }>;
  const stats = { accepted: 0, rejected: 0 };
  for (const { outcome, count } of counts) stats[outcome] = count;
  const rows = database.prepare(`
    SELECT details FROM security_logs WHERE ${scope} ORDER BY created_at DESC, rowid DESC LIMIT 150
  `).all(userId) as Array<{ details: string }>;
  return {
    policy: { sameSite: 'Strict', httpOnly: true, secure, origin, fetchMetadata: true, token: 'Synchronizer Token' },
    stats,
    logs: rows.map(({ details }) => JSON.parse(details) as AuditEntry),
  };
}
