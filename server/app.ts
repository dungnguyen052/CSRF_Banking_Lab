import { randomBytes, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import session from 'express-session';
import { z } from 'zod';
import {
  authenticate, findUser, getDashboard, getTransactions, getTransferBalances, openDatabase, resetDemo, transfer,
} from './database.js';
import {
  auditOf, currentUser, observeRequests, respondError, securityOverview, sessionCookieName, stateChangePolicy,
} from './security.js';
import { SqliteSessionStore } from './session-store.js';

interface AppOptions {
  databasePath?: string;
  origin?: string;
  sessionSecret?: string;
  staticDir?: string;
  secureCookie?: boolean;
  sessionMaxAgeMs?: number;
  enforceHost?: boolean;
}

const loginInput = z.object({
  username: z.string().trim().toLowerCase().min(1).max(32),
  password: z.string().min(1).max(128),
}).strict();

const transferInput = z.object({
  recipientId: z.number().int().positive(),
  amount: z.number().int().positive(),
  note: z.string().trim().max(140),
  idempotencyKey: z.uuid().transform((value) => value.toLowerCase()),
}).strict();

const transferErrors = {
  INVALID_RECIPIENT: { status: 422, message: 'Tài khoản nhận không hợp lệ.' },
  INSUFFICIENT_FUNDS: { status: 422, message: 'Số dư hiện tại không đủ cho giao dịch.' },
  IDEMPOTENCY_CONFLICT: { status: 409, message: 'Mã xác nhận đã dùng với nội dung giao dịch khác.' },
};

const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
      "object-src 'none'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    ].join('; '),
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  next();
};

const requireUser: RequestHandler = (_req, res, next) => {
  if (!currentUser(res)) {
    auditOf(res).authentication = 'denied';
    respondError(res, 401, 'AUTH_REQUIRED', 'Vui lòng đăng nhập hoặc khôi phục phiên đã hết hạn.');
    return;
  }
  next();
};

const requireJson: RequestHandler = (req, res, next) => {
  if (!req.is('application/json')) {
    respondError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Yêu cầu cần sử dụng Content-Type application/json.');
    return;
  }
  next();
};

function userId(res: Response) {
  const user = currentUser(res);
  if (!user) throw new Error('Yêu cầu thiếu người dùng đã xác thực.');
  return user.id;
}

function regenerateSession(req: Request) {
  return new Promise<void>((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
}

function saveSession(req: Request) {
  return new Promise<void>((resolve, reject) => {
    req.session.save((error) => error ? reject(error) : resolve());
  });
}

function destroySession(req: Request) {
  return new Promise<void>((resolve, reject) => {
    req.session.destroy((error) => error ? reject(error) : resolve());
  });
}

function normalizeOrigin(value: string) {
  const parsed = new URL(value);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) ||
    !['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== value) {
    throw new Error('Origin cấu hình phải là một HTTP(S) origin loopback chính xác.');
  }
  return parsed;
}

export function createApp(options: AppOptions = {}) {
  const origin = normalizeOrigin(options.origin ?? 'http://127.0.0.1:4173');
  const maxAgeMs = options.sessionMaxAgeMs ?? 30 * 60 * 1000;
  if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0) throw new Error('Thời hạn phiên không hợp lệ.');
  const secure = origin.protocol === 'https:' || (options.secureCookie ?? false);
  const cookie = { path: '/', sameSite: 'strict' as const, httpOnly: true, secure };
  const database = openDatabase(options.databasePath ?? ':memory:');
  const store = new SqliteSessionStore(database, maxAgeMs);
  const app = express();
  const api = express.Router({ caseSensitive: true, strict: true });
  const requireActiveSession: RequestHandler = (req, res, next) => {
    if (!store.isActive(req.sessionID)) {
      auditOf(res).authentication = 'denied';
      respondError(res, 401, 'AUTH_REQUIRED', 'Phiên đã hết hạn hoặc đã được thu hồi. Vui lòng đăng nhập lại.');
      return;
    }
    next();
  };
  const form = [stateChangePolicy(origin.origin), requireJson, express.json({ limit: '8kb', strict: true }), requireActiveSession];

  app.disable('x-powered-by');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use(securityHeaders);
  if (options.enforceHost) {
    app.use((req, res, next) => {
      if (req.get('host') !== origin.host) {
        const requestId = randomUUID();
        res.set({ 'X-Request-Id': requestId, 'Cache-Control': 'no-store' });
        res.status(421).json({ error: { code: 'INVALID_HOST', message: 'Host nằm ngoài cấu hình loopback.' }, requestId });
        return;
      }
      next();
    });
  }

  api.use(observeRequests(database, origin.origin));
  api.use(session({
    name: sessionCookieName,
    secret: options.sessionSecret ?? randomBytes(32).toString('hex'),
    store,
    cookie: { ...cookie, maxAge: maxAgeMs },
    resave: false,
    saveUninitialized: false,
    rolling: true,
  }));
  api.use((req, res, next) => {
    const user = req.session.userId === undefined ? undefined : findUser(database, req.session.userId);
    if (user) {
      const audit = auditOf(res);
      res.locals.user = user;
      audit.username = user.username;
      audit.authentication = 'authenticated';
      if (req.method === 'POST' && ['/transfers', '/security/check'].includes(req.path)) {
        audit.before = getTransferBalances(database, user.id);
        audit.after = audit.before;
      }
    }
    next();
  });

  function sendSession(req: Request, res: Response) {
    const csrfToken = req.session.csrfToken;
    const user = currentUser(res);
    if (user) {
      res.json({
        authenticated: true, csrfToken, user: { username: user.username, name: user.name },
        expiresAt: new Date(Date.now() + maxAgeMs).toISOString(),
      });
      return;
    }
    res.json({ authenticated: false, csrfToken });
  }

  api.get('/health', (_req, res) => res.json({ status: 'ok' }));

  api.get('/session', async (req, res) => {
    if (!req.session.csrfToken) {
      req.session.csrfToken = randomBytes(32).toString('hex');
      await saveSession(req);
    }
    sendSession(req, res);
  });

  api.post('/login', ...form, async (req, res) => {
    const input = loginInput.safeParse(req.body);
    if (!input.success) {
      respondError(res, 400, 'INVALID_INPUT', 'Tên đăng nhập hoặc mật khẩu sai định dạng.');
      return;
    }
    const user = authenticate(database, input.data.username, input.data.password);
    const audit = auditOf(res);
    if (!user) {
      audit.authentication = 'denied';
      respondError(res, 401, 'INVALID_CREDENTIALS', 'Tên đăng nhập hoặc mật khẩu không đúng.');
      return;
    }
    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.csrfToken = randomBytes(32).toString('hex');
    await saveSession(req);
    res.locals.user = user;
    audit.username = user.username;
    audit.authentication = 'authenticated';
    audit.response = { code: 'LOGIN_SUCCESS', message: 'Đăng nhập thành công, phiên đã được cấp mới.' };
    sendSession(req, res);
  });

  api.post('/logout', requireUser, ...form, async (req, res) => {
    await destroySession(req);
    res.clearCookie(sessionCookieName, cookie);
    auditOf(res).response = { code: 'LOGOUT_SUCCESS', message: 'Máy chủ đã thu hồi phiên.' };
    res.json({ loggedOut: true });
  });

  api.get('/dashboard', requireUser, (_req, res) => res.json(getDashboard(database, userId(res))));
  api.get('/transactions', requireUser, (_req, res) => res.json({ transactions: getTransactions(database, userId(res)) }));

  api.post('/transfers', requireUser, ...form, (req, res) => {
    const parsed = transferInput.safeParse(req.body);
    if (!parsed.success) {
      respondError(res, 400, 'INVALID_INPUT', 'Kiểm tra tài khoản nhận, số tiền nguyên dương, nội dung và mã xác nhận.');
      return;
    }
    const result = transfer(database, userId(res), parsed.data);
    const audit = auditOf(res);
    audit.before = result.before;
    audit.after = result.after;
    if (result.error) {
      const { status, message } = transferErrors[result.error];
      respondError(res, status, result.error, message);
      return;
    }
    audit.transactionId = result.transaction.id;
    audit.response = result.replayed
      ? { code: 'TRANSFER_REPLAY', message: 'Trả lại giao dịch đã xác nhận.' }
      : { code: 'TRANSFER_COMPLETED', message: 'Giao dịch đã được ghi nhận trong SQLite.' };
    res.status(result.replayed ? 200 : 201).json({ transaction: result.transaction, replayed: result.replayed });
  });

  api.get('/security', requireUser, (_req, res) => res.json(securityOverview(database, userId(res), origin.origin, secure)));

  api.post('/security/check', requireUser, ...form, (_req, res) => {
    auditOf(res).response = { code: 'PROTECTION_CHECK_PASSED', message: 'Yêu cầu kiểm tra đã qua lớp bảo vệ CSRF.' };
    res.json({ passed: true });
  });

  api.post('/reset', requireUser, ...form, async (req, res) => {
    const initiatingUser = userId(res);
    resetDemo(database);
    await regenerateSession(req);
    req.session.userId = initiatingUser;
    req.session.csrfToken = randomBytes(32).toString('hex');
    await saveSession(req);
    auditOf(res).response = { code: 'RESET_SUCCESS', message: 'Dữ liệu mẫu và phiên đã được khôi phục.' };
    res.json({ reset: true, csrfToken: req.session.csrfToken });
  });

  api.all(['/login', '/logout', '/transfers', '/security/check', '/reset'], (_req, res) => {
    res.setHeader('Allow', 'POST');
    respondError(res, 405, 'METHOD_NOT_ALLOWED', 'Endpoint này chỉ hỗ trợ POST.');
  });
  api.use((_req, res) => respondError(res, 404, 'NOT_FOUND', 'Không tìm thấy API.'));

  const handleApiFailure: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const type = typeof error === 'object' && error !== null && 'type' in error ? error.type : undefined;
    if (type === 'entity.too.large') {
      respondError(res, 413, 'BODY_TOO_LARGE', 'Nội dung yêu cầu vượt quá giới hạn.');
      return;
    }
    if (type === 'entity.parse.failed' || type === 'request.size.invalid') {
      respondError(res, 400, 'INVALID_JSON', 'Nội dung JSON không hợp lệ.');
      return;
    }
    if (type === 'charset.unsupported' || type === 'encoding.unsupported') {
      respondError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Mã hóa nội dung yêu cầu không được hỗ trợ.');
      return;
    }
    console.error('Lỗi nội bộ của API.', auditOf(res).requestId);
    respondError(res, 500, 'INTERNAL_ERROR', 'Máy chủ gặp lỗi khi xử lý yêu cầu.');
  };
  api.use(handleApiFailure);
  app.use('/api', api);

  if (options.staticDir) {
    const folder = resolve(options.staticDir);
    app.use(express.static(folder, { index: false }));
    app.get(/.*/, (req, res, next) => {
      if (req.path.includes('.')) {
        next();
        return;
      }
      res.sendFile(join(folder, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  }

  app.use((_req, res) => res.status(404).type('text/plain').send('Không tìm thấy nội dung.'));
  return { app, database, close: () => database.close() };
}
