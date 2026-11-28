import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import request from 'supertest';
import { createApp } from '../server/app.ts';

const loopback = '127.0.0.1';
const origin = 'http://127.0.0.1:4174';
const password = 'BankLab2026!';

async function startTestApp(context: TestContext, options: Parameters<typeof createApp>[0] = {}) {
  const { app, database, close } = createApp({ origin, ...options });
  const server = createServer(app);
  server.listen(0, loopback);
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://${loopback}:${address.port}`;

  context.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
    close();
  });

  function snapshot() {
    return {
      accounts: database.prepare('SELECT id, number, balance FROM accounts ORDER BY id').all(),
      transactions: database.prepare('SELECT * FROM transactions ORDER BY id').all(),
    };
  }

  return { url, address, client: request.agent(url), snapshot };
}

type TestApp = Awaited<ReturnType<typeof startTestApp>>;
type Client = TestApp['client'];

function post(client: Client, path: string, csrfToken: string, body: object = {}) {
  return client.post(path).set('Origin', origin).set('X-CSRF-Token', csrfToken).send(body);
}

async function signIn(client: Client, username = 'minh') {
  const initial = await client.get('/api/session').expect(200);
  assert.equal(initial.body.authenticated, false);
  assert.equal(typeof initial.body.csrfToken, 'string');

  const signedIn = await post(client, '/api/login', initial.body.csrfToken, { username, password }).expect(200);
  assert.equal(signedIn.body.authenticated, true);
  assert.equal(signedIn.body.user.username, username);
  assert.equal(typeof signedIn.body.csrfToken, 'string');
  assert.notEqual(signedIn.body.csrfToken, initial.body.csrfToken);
  return signedIn;
}

type TransferInput = { recipientId: number; amount: number; note: string; idempotencyKey: string };

function transferData(overrides: Partial<TransferInput> = {}): TransferInput {
  return { recipientId: 2, amount: 250_000, note: 'Kiểm thử giao dịch', idempotencyKey: randomUUID(), ...overrides };
}

async function expectNoChange(app: TestApp, send: () => PromiseLike<{ body: { error: { code: string }; requestId: string } }>, code: string) {
  const before = app.snapshot();
  const response = await send();
  assert.equal(response.body.error.code, code);
  assert.equal(typeof response.body.requestId, 'string');
  assert.deepEqual(app.snapshot(), before);
  return response.body.requestId;
}

function sessionCookie(response: { headers: Record<string, string | string[] | undefined> }) {
  const cookies = response.headers['set-cookie'];
  assert.ok(Array.isArray(cookies) && cookies.length > 0);
  return cookies[0];
}

test('creates a real session and restores it on a subsequent request', async (context) => {
  const app = await startTestApp(context);
  const signedIn = await signIn(app.client);
  const cookie = sessionCookie(signedIn);
  assert.match(cookie, /;\s*HttpOnly\b/i);
  assert.match(cookie, /;\s*SameSite=Strict\b/i);
  assert.doesNotMatch(cookie, /;\s*Secure\b/i);

  const restored = await app.client.get('/api/session').expect(200);
  assert.equal(restored.body.user.username, 'minh');
  assert.equal(restored.body.csrfToken, signedIn.body.csrfToken);
  assert.ok(Date.parse(restored.body.expiresAt) > Date.now());

  const dashboard = await app.client.get('/api/dashboard').expect(200);
  assert.equal(dashboard.body.account.balance, 10_000_000);
  assert.deepEqual(dashboard.body.recipients.map((recipient: { id: number }) => recipient.id).sort(), [2, 3]);
});

test('rejects incorrect credentials and leaves the browser signed out', async (context) => {
  const app = await startTestApp(context);
  const initial = await app.client.get('/api/session').expect(200);
  await expectNoChange(app, () => post(app.client, '/api/login', initial.body.csrfToken, {
    username: 'minh', password: 'wrong-password',
  }).expect(401), 'INVALID_CREDENTIALS');
  const session = await app.client.get('/api/session').expect(200);
  assert.equal(session.body.authenticated, false);
});

test('protects account endpoints and leaves SQLite unchanged without a session', async (context) => {
  const app = await startTestApp(context);
  for (const path of ['/api/dashboard', '/api/transactions', '/api/security']) {
    await expectNoChange(app, () => app.client.get(path).expect(401), 'AUTH_REQUIRED');
  }
  await expectNoChange(app, () => post(app.client, '/api/transfers', 'no-session', transferData()).expect(401), 'AUTH_REQUIRED');
  await expectNoChange(app, () => app.client.post('/api/reset').set('Origin', origin).send({}).expect(401), 'AUTH_REQUIRED');
});

test('rejects invalid session cookies and revokes sessions at logout', async (context) => {
  const app = await startTestApp(context);
  const signedIn = await signIn(app.client);
  const cookie = sessionCookie(signedIn).split(';')[0];
  const cookieName = cookie.split('=')[0];
  await expectNoChange(app, () => request(app.url).get('/api/dashboard').set('Cookie', `${cookieName}=invalid-fixture`).expect(401), 'AUTH_REQUIRED');

  await post(app.client, '/api/logout', signedIn.body.csrfToken).expect(200);
  const session = await app.client.get('/api/session').expect(200);
  assert.equal(session.body.authenticated, false);
  await expectNoChange(app, () => request(app.url).get('/api/dashboard').set('Cookie', cookie).expect(401), 'AUTH_REQUIRED');
});

test('expires sessions on the server even if an old cookie is supplied', async (context) => {
  const app = await startTestApp(context, { sessionMaxAgeMs: 1000 });
  const signedIn = await signIn(app.client);
  const cookie = sessionCookie(signedIn).split(';')[0];
  await setTimeout(1050);
  await expectNoChange(app, () => request(app.url).get('/api/dashboard').set('Cookie', cookie).expect(401), 'AUTH_REQUIRED');
});

test('records a legitimate transfer atomically and exposes it in both account histories', async (context) => {
  const app = await startTestApp(context);
  const { body: session } = await signIn(app.client);
  const initial = app.snapshot();
  const payload = transferData();

  const response = await post(app.client, '/api/transfers', session.csrfToken, payload).expect(201);
  assert.equal(response.body.replayed, false);
  assert.equal(response.body.transaction.amount, payload.amount);
  const updated = app.snapshot();
  assert.deepEqual(updated.accounts.map((account) => account.balance), [9_750_000, 7_750_000, 5_000_000]);
  assert.equal(updated.transactions.length, initial.transactions.length + 1);
  assert.equal(updated.accounts.reduce((total, row) => total + Number(row.balance), 0),
    initial.accounts.reduce((total, row) => total + Number(row.balance), 0));

  for (const client of [app.client, request.agent(app.url)]) {
    if (client !== app.client) await signIn(client, 'linh');
    const history = await client.get('/api/transactions').expect(200);
    const entry = history.body.transactions.find((transaction: { id: string }) => transaction.id === response.body.transaction.id);
    assert.ok(entry);
    assert.equal(entry.note, payload.note);
    assert.equal(entry.amount, payload.amount);
  }
});

test('rejects absent and incorrect CSRF tokens without mutating account data', async (context) => {
  const app = await startTestApp(context);
  await signIn(app.client);
  await expectNoChange(app, () => app.client.post('/api/transfers').set('Origin', origin).send(transferData()).expect(403), 'CSRF_TOKEN_MISSING');
  await expectNoChange(app, () => post(app.client, '/api/transfers', 'wrong-token', transferData()).expect(403), 'CSRF_TOKEN_INVALID');
});

test('validates Origin and Referer with an explicit allowlist', async (context) => {
  const app = await startTestApp(context);
  const { body: session } = await signIn(app.client);
  const transfer = () => app.client.post('/api/transfers').set('X-CSRF-Token', session.csrfToken).send(transferData());
  await expectNoChange(app, () => transfer().expect(403), 'CSRF_ORIGIN');
  await expectNoChange(app, () => transfer().set('Origin', 'null').set('Referer', `${origin}/`).expect(403), 'CSRF_ORIGIN');
  await expectNoChange(app, () => transfer().set('Referer', 'invalid-referer').expect(403), 'CSRF_ORIGIN');
  await transfer().set('Referer', `${origin}/`).expect(201);
});

test('checks Fetch Metadata and requires a JSON mutation body', async (context) => {
  const app = await startTestApp(context);
  const { body: session } = await signIn(app.client);
  await expectNoChange(app, () => post(app.client, '/api/transfers', session.csrfToken, transferData())
    .set('Sec-Fetch-Site', 'same-site').expect(403), 'CSRF_FETCH_METADATA');
  await expectNoChange(app, () => app.client.post('/api/transfers').set('Origin', origin)
    .set('X-CSRF-Token', session.csrfToken).type('form').send(transferData()).expect(415), 'UNSUPPORTED_MEDIA_TYPE');
  await post(app.client, '/api/transfers', session.csrfToken, transferData()).set('Sec-Fetch-Site', 'same-origin').expect(201);
});

test('requires positive integer amounts, sufficient funds, and another known account', async (context) => {
  const app = await startTestApp(context);
  const { body: session } = await signIn(app.client);
  const send = (overrides: Partial<TransferInput>) => post(app.client, '/api/transfers', session.csrfToken, transferData(overrides));
  for (const amount of [-500, 0, 10.25]) {
    await expectNoChange(app, () => send({ amount }).expect(400), 'INVALID_INPUT');
  }
  for (const recipientId of [1, 999]) {
    await expectNoChange(app, () => send({ recipientId }).expect(422), 'INVALID_RECIPIENT');
  }
  await expectNoChange(app, () => send({ amount: 10_000_001 }).expect(422), 'INSUFFICIENT_FUNDS');
});

test('records only one debit after duplicate submissions and rejects conflicting re-use', async (context) => {
  const app = await startTestApp(context);
  const { body: session } = await signIn(app.client);
  const initial = app.snapshot();
  const payload = transferData();
  const send = () => post(app.client, '/api/transfers', session.csrfToken, payload);
  const responses = await Promise.all([send(), send()]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  assert.equal(responses[0].body.transaction.id, responses[1].body.transaction.id);
  assert.equal(responses.filter((response) => response.body.replayed === true).length, 1);
  assert.equal(app.snapshot().transactions.length, initial.transactions.length + 1);
  assert.deepEqual(app.snapshot().accounts.map((account) => account.balance), [9_750_000, 7_750_000, 5_000_000]);
  await expectNoChange(app, () => post(app.client, '/api/transfers', session.csrfToken, { ...payload, amount: 1 }).expect(409), 'IDEMPOTENCY_CONFLICT');
});

test('restores seed data, revokes other sessions, and keeps transfer protection active', async (context) => {
  const app = await startTestApp(context);
  const initial = app.snapshot();
  const { body: session } = await signIn(app.client);
  const secondClient = request.agent(app.url);
  await signIn(secondClient, 'linh');
  await post(app.client, '/api/transfers', session.csrfToken, transferData()).expect(201);

  const reset = await post(app.client, '/api/reset', session.csrfToken).expect(200);
  assert.equal(reset.body.reset, true);
  assert.notEqual(reset.body.csrfToken, session.csrfToken);
  assert.deepEqual(app.snapshot(), initial);
  await secondClient.get('/api/dashboard').expect(401);
  await expectNoChange(app, () => post(app.client, '/api/transfers', session.csrfToken, transferData()).expect(403), 'CSRF_TOKEN_INVALID');
  await post(app.client, '/api/transfers', reset.body.csrfToken, transferData()).expect(201);
});

test('keeps request evidence and counts without disclosing session or CSRF values', async (context) => {
  const app = await startTestApp(context);
  const signedIn = await signIn(app.client);
  const cookieValue = sessionCookie(signedIn).split(';')[0].split('=')[1];
  const csrfToken: string = signedIn.body.csrfToken;
  const rejectionId = await expectNoChange(app, () => app.client.post('/api/transfers')
    .set('Origin', origin).send(transferData()).expect(403), 'CSRF_TOKEN_MISSING');
  const { body: accepted } = await app.client.post('/api/transfers').set('Referer', `${origin}/?hidden=private-fixture`)
    .set('X-CSRF-Token', csrfToken).send(transferData()).expect(201);

  const { body: evidence } = await app.client.get('/api/security').expect(200);
  assert.equal(evidence.policy.sameSite, 'Strict');
  assert.equal(evidence.policy.httpOnly, true);
  assert.equal(evidence.policy.fetchMetadata, true);
  assert.equal(evidence.policy.origin, origin);
  assert.equal(evidence.policy.secure, false);
  assert.equal(evidence.stats.rejected, evidence.logs.filter((log: { outcome: string }) => log.outcome === 'rejected').length);
  assert.equal(evidence.stats.accepted, evidence.logs.filter((log: { outcome: string }) => log.outcome === 'accepted').length);
  assert.ok(evidence.stats.rejected > 0 && evidence.stats.accepted > 0);

  const rejection = evidence.logs.find((log: { requestId: string }) => log.requestId === rejectionId);
  assert.ok(rejection);
  assert.equal(rejection.status, 403);
  assert.equal(rejection.tokenStatus, 'missing');
  assert.equal(rejection.csrf, 'rejected');
  assert.equal(rejection.outcome, 'rejected');
  assert.equal(rejection.response.code, 'CSRF_TOKEN_MISSING');
  assert.deepEqual(rejection.after, rejection.before);

  const success = evidence.logs.find((log: { transactionId: string }) => log.transactionId === accepted.transaction.id);
  assert.ok(success);
  assert.equal(success.method, 'POST');
  assert.equal(success.path, '/api/transfers');
  assert.equal(success.status, 201);
  assert.equal(success.authentication, 'authenticated');
  assert.equal(success.sessionCookie, 'present');
  assert.equal(success.tokenStatus, 'valid');
  assert.equal(success.outcome, 'accepted');
  assert.equal(success.before.senderBalance, 10_000_000);
  assert.equal(success.after.senderBalance, 9_750_000);
  assert.equal(success.after.recipientBalance, 7_750_000);
  assert.ok(success.durationMs >= 0);

  const serialized = JSON.stringify(evidence);
  for (const fixture of [csrfToken, cookieValue, password, 'private-fixture']) assert.ok(!serialized.includes(fixture));
});

test('applies the real guard to a diagnostic with no financial side effects', async (context) => {
  const app = await startTestApp(context);
  const { body: session } = await signIn(app.client);
  const rejectedId = await expectNoChange(app, () => app.client.post('/api/security/check')
    .set('Origin', origin).send({}).expect(403), 'CSRF_TOKEN_MISSING');
  const before = app.snapshot();
  const { body: valid } = await post(app.client, '/api/security/check', session.csrfToken).expect(200);
  assert.equal(valid.passed, true);
  assert.deepEqual(app.snapshot(), before);

  const { body: security } = await app.client.get('/api/security').expect(200);
  const log = security.logs.find((entry: { requestId: string }) => entry.requestId === rejectedId);
  assert.equal(log?.path, '/api/security/check');
  assert.equal(log?.status, 403);
  assert.equal(log?.transactionId, null);
});

test('restricts the host and has no GET operation for transfers', async (context) => {
  const app = await startTestApp(context, { enforceHost: true });
  assert.equal(app.address.address, loopback);
  const allowedHost = new URL(origin).host;
  await app.client.get('/api/health').set('Host', allowedHost).expect(200);
  await expectNoChange(app, () => app.client.get('/api/health').set('Host', 'localhost:4174').expect(421), 'INVALID_HOST');
  const before = app.snapshot();
  await app.client.get('/api/transfers').set('Host', allowedHost).expect(405).expect('Allow', 'POST');
  assert.deepEqual(app.snapshot(), before);
});
