import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const sampleUsers = [
  { id: 1, username: 'minh', name: 'Nguyễn Nhật Minh', number: '012345678901', balance: 10_000_000 },
  { id: 2, username: 'linh', name: 'Trần Khánh Linh', number: '012345678902', balance: 7_500_000 },
  { id: 3, username: 'an', name: 'Lê Hoàng An', number: '012345678903', balance: 5_000_000 },
] as const;
const demoPassword = 'BankLab2026!';
const dummySalt = randomBytes(16).toString('hex');

const migration = `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    number TEXT NOT NULL UNIQUE,
    balance INTEGER NOT NULL CHECK (balance BETWEEN 0 AND 9007199254740991)
  ) STRICT;
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    sender_id INTEGER NOT NULL REFERENCES accounts(id),
    recipient_id INTEGER NOT NULL REFERENCES accounts(id),
    amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 9007199254740991),
    note TEXT NOT NULL CHECK (length(note) <= 140),
    idempotency_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    CHECK (sender_id <> recipient_id),
    UNIQUE (sender_id, idempotency_key)
  ) STRICT;
  CREATE INDEX transactions_sender_time ON transactions (sender_id, created_at DESC);
  CREATE INDEX transactions_recipient_time ON transactions (recipient_id, created_at DESC);
  CREATE TABLE sessions (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL CHECK (json_valid(data)),
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_expires_at ON sessions (expires_at);
  CREATE TABLE security_logs (
    request_id TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'rejected')),
    created_at TEXT NOT NULL,
    details TEXT NOT NULL CHECK (json_valid(details))
  ) STRICT;
  CREATE INDEX security_logs_user_time ON security_logs (user_id, created_at DESC);
  PRAGMA user_version = 1;
`;

export function inTransaction<T>(database: DatabaseSync, operation: () => T): T {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(filename: string): DatabaseSync {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  try {
    database.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (filename !== ':memory:') database.exec('PRAGMA journal_mode = WAL;');
    inTransaction(database, () => {
      const version = database.prepare('PRAGMA user_version').get()?.user_version;
      if (version === 0) database.exec(migration);
      else if (version !== 1) throw new Error('Phiên bản database không tương thích.');
      seed(database);
    });
    database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function seed(database: DatabaseSync) {
  const findUser = database.prepare('SELECT id FROM users WHERE id = ?');
  const insertUser = database.prepare(`
    INSERT INTO users (id, username, name, password_salt, password_hash) VALUES (?, ?, ?, ?, ?)
  `);
  const insertAccount = database.prepare(`
    INSERT INTO accounts (id, user_id, number, balance) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
  `);
  for (const user of sampleUsers) {
    if (!findUser.get(user.id)) {
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(demoPassword, salt, 64).toString('hex');
      insertUser.run(user.id, user.username, user.name, salt, hash);
    }
    insertAccount.run(user.id, user.id, user.number, user.balance);
  }
}

export function resetDemo(database: DatabaseSync) {
  inTransaction(database, () => {
    database.exec(`
      DELETE FROM security_logs;
      DELETE FROM sessions;
      DELETE FROM transactions;
      DELETE FROM accounts;
      DELETE FROM users;
    `);
    seed(database);
  });
}

export interface User {
  id: number;
  username: string;
  name: string;
}

export function findUser(database: DatabaseSync, id: number): User | undefined {
  return database.prepare('SELECT id, username, name FROM users WHERE id = ?').get(id) as User | undefined;
}

export function authenticate(database: DatabaseSync, username: string, password: string): User | undefined {
  const row = database.prepare(`
    SELECT id, username, name, password_salt, password_hash FROM users WHERE username = ?
  `).get(username) as (User & { password_salt: string; password_hash: string }) | undefined;
  const candidate = scryptSync(password, row?.password_salt ?? dummySalt, 64);
  const recorded = row ? Buffer.from(row.password_hash, 'hex') : Buffer.alloc(64);
  if (!timingSafeEqual(recorded, candidate) || !row) return undefined;
  return { id: row.id, username: row.username, name: row.name };
}

interface AccountSummary {
  id: number;
  number: string;
  name: string;
}

export interface TransferInput {
  recipientId: number;
  amount: number;
  note: string;
  idempotencyKey: string;
}

export interface TransferBalances {
  senderBalance: number;
  recipientBalance: number | null;
}

export interface BankTransaction {
  id: string;
  createdAt: string;
  sender: AccountSummary;
  recipient: AccountSummary;
  amount: number;
  note: string;
  status: 'completed';
}

interface TransactionRow {
  id: string;
  createdAt: string;
  senderId: number;
  senderNumber: string;
  senderName: string;
  recipientId: number;
  recipientNumber: string;
  recipientName: string;
  amount: number;
  note: string;
}

const transactionsQuery = `
  SELECT t.id, t.created_at AS createdAt, t.amount, t.note,
    sender.id AS senderId, sender.number AS senderNumber, sender_user.name AS senderName,
    recipient.id AS recipientId, recipient.number AS recipientNumber, recipient_user.name AS recipientName
  FROM transactions t
  JOIN accounts sender ON sender.id = t.sender_id
  JOIN users sender_user ON sender_user.id = sender.user_id
  JOIN accounts recipient ON recipient.id = t.recipient_id
  JOIN users recipient_user ON recipient_user.id = recipient.user_id
`;

function asTransaction(row: TransactionRow): BankTransaction {
  return {
    id: row.id, createdAt: row.createdAt, amount: row.amount, note: row.note, status: 'completed',
    sender: { id: row.senderId, number: row.senderNumber, name: row.senderName },
    recipient: { id: row.recipientId, number: row.recipientNumber, name: row.recipientName },
  };
}

function getAccount(database: DatabaseSync, userId: number) {
  const row = database.prepare(`
    SELECT a.id, a.number, u.name, a.balance FROM accounts a
    JOIN users u ON u.id = a.user_id WHERE a.user_id = ?
  `).get(userId) as (AccountSummary & { balance: number }) | undefined;
  if (!row) throw new Error('Không tìm thấy tài khoản cho người dùng hợp lệ.');
  return row;
}

export function getTransactions(database: DatabaseSync, userId: number, limit?: number) {
  const { id } = getAccount(database, userId);
  const query = `${transactionsQuery}
    WHERE t.sender_id = ? OR t.recipient_id = ? ORDER BY t.created_at DESC, t.rowid DESC`;
  const rows = limit === undefined
    ? database.prepare(query).all(id, id)
    : database.prepare(`${query} LIMIT ?`).all(id, id, limit);
  return (rows as unknown as TransactionRow[]).map(asTransaction);
}

export function getDashboard(database: DatabaseSync, userId: number) {
  const account = getAccount(database, userId);
  const totals = database.prepare(`
    SELECT
      (SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE sender_id = ?) AS sent,
      (SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE recipient_id = ?) AS received
  `).get(account.id, account.id) as { sent: number; received: number };
  const recipients = database.prepare(`
    SELECT a.id, a.number, u.name FROM accounts a JOIN users u ON u.id = a.user_id
    WHERE a.id <> ? ORDER BY a.id
  `).all(account.id) as unknown as AccountSummary[];
  return { account: { ...account, ...totals }, recipients, recentTransactions: getTransactions(database, userId, 5) };
}

export function getTransferBalances(database: DatabaseSync, userId: number, recipientId?: number): TransferBalances {
  const sender = getAccount(database, userId);
  const recipient = recipientId !== undefined && recipientId !== sender.id
    ? database.prepare('SELECT balance FROM accounts WHERE id = ?').get(recipientId) as { balance: number } | undefined
    : undefined;
  return { senderBalance: sender.balance, recipientBalance: recipient?.balance ?? null };
}

type TransferError = 'INVALID_RECIPIENT' | 'INSUFFICIENT_FUNDS' | 'IDEMPOTENCY_CONFLICT';

export function transfer(database: DatabaseSync, userId: number, input: TransferInput) {
  return inTransaction(database, () => {
    const sender = getAccount(database, userId);
    const before = getTransferBalances(database, userId, input.recipientId);
    const existing = database.prepare(`${transactionsQuery} WHERE t.sender_id = ? AND t.idempotency_key = ?`)
      .get(sender.id, input.idempotencyKey) as unknown as TransactionRow | undefined;
    if (existing) {
      if (existing.recipientId !== input.recipientId || existing.amount !== input.amount || existing.note !== input.note) {
        return { error: 'IDEMPOTENCY_CONFLICT' as TransferError, before, after: before };
      }
      return { transaction: asTransaction(existing), replayed: true, before, after: before };
    }
    if (before.recipientBalance === null) {
      return { error: 'INVALID_RECIPIENT' as TransferError, before, after: before };
    }
    if (before.senderBalance < input.amount) {
      return { error: 'INSUFFICIENT_FUNDS' as TransferError, before, after: before };
    }
    const id = randomUUID();
    database.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?').run(input.amount, sender.id);
    database.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ?').run(input.amount, input.recipientId);
    database.prepare(`
      INSERT INTO transactions (id, sender_id, recipient_id, amount, note, idempotency_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, sender.id, input.recipientId, input.amount, input.note, input.idempotencyKey, new Date().toISOString());
    const row = database.prepare(`${transactionsQuery} WHERE t.id = ?`).get(id) as unknown as TransactionRow;
    const after = getTransferBalances(database, userId, input.recipientId);
    return { transaction: asTransaction(row), replayed: false, before, after };
  });
}
