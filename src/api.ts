export type Session =
  | { authenticated: false; csrfToken: string }
  | { authenticated: true; csrfToken: string; user: { username: string; name: string }; expiresAt: string };

export type AccountRef = { id: number; number: string; name: string };

export type Transaction = {
  id: string;
  createdAt: string;
  sender: AccountRef;
  recipient: AccountRef;
  amount: number;
  note: string;
  status: 'completed';
};

export type DashboardData = {
  account: AccountRef & { balance: number; sent: number; received: number };
  recipients: AccountRef[];
  recentTransactions: Transaction[];
};

export type TransferInput = { recipientId: number; amount: number; note: string; idempotencyKey: string };

export type SecurityLog = {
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
  transactionId: string | null;
  response: { code: string; message: string };
  before: { senderBalance: number; recipientBalance: number | null } | null;
  after: { senderBalance: number; recipientBalance: number | null } | null;
};

export type SecurityData = {
  policy: {
    sameSite: 'Strict'; httpOnly: boolean; secure: boolean; origin: string; fetchMetadata: boolean; token: string;
  };
  stats: { accepted: number; rejected: number };
  logs: SecurityLog[];
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

type Mutation = { token?: string; body?: unknown };

async function requestWithStatus<T>(path: string, mutation?: Mutation): Promise<{ data: T; status: number; requestId?: string }> {
  const options: RequestInit = { credentials: 'same-origin', cache: 'no-store' };
  if (mutation) {
    options.method = 'POST';
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (mutation.token) headers.set('X-CSRF-Token', mutation.token);
    options.headers = headers;
    options.body = JSON.stringify(mutation.body ?? {});
  }

  let response: Response;
  try {
    response = await fetch(`/api/${path}`, options);
  } catch {
    throw new ApiError(0, 'OFFLINE', 'Không kết nối được với máy chủ. Vui lòng thử lại.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiError(response.status, data?.error?.code ?? 'INVALID_RESPONSE',
      data?.error?.message ?? 'Máy chủ chưa thể hoàn tất yêu cầu.', data?.requestId);
  }
  return { data: data as T, status: response.status, requestId: response.headers.get('X-Request-Id') ?? undefined };
}

async function request<T>(path: string, mutation?: Mutation): Promise<T> {
  const response = await requestWithStatus<T>(path, mutation);
  return response.data;
}

export const api = {
  session: () => request<Session>('session'),
  login: (token: string, username: string, password: string) => request<Session>('login', { token, body: { username, password } }),
  logout: (token: string) => request<{ loggedOut: boolean }>('logout', { token }),
  dashboard: () => request<DashboardData>('dashboard'),
  history: () => request<{ transactions: Transaction[] }>('transactions'),
  transfer: (token: string, body: TransferInput) => request<{ transaction: Transaction; replayed: boolean }>('transfers', { token, body }),
  security: () => request<SecurityData>('security'),
  checkDefense: () => requestWithStatus<{ passed: boolean }>('security/check', {}),
  reset: (token: string) => request<{ reset: boolean; csrfToken: string }>('reset', { token }),
};
