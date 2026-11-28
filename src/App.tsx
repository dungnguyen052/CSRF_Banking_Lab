import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, ChevronRight, Eye, EyeOff, FileClock, FlaskConical, LayoutDashboard, LockKeyhole, LogOut, Menu, Server, ShieldCheck, X } from 'lucide-react';
import { api, ApiError } from './api';
import type { DashboardData, Session, TransferInput } from './api';
import { Dashboard, History, Transfer } from './Banking';
import { Lab, Logs, Security } from './Security';
import { Brand, ErrorState, LabNotice, Loading, Modal, Status, Toast } from './ui';

const destinations = [
  { view: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { view: 'transfer', label: 'Chuyển tiền', icon: ArrowUpRight },
  { view: 'history', label: 'Lịch sử giao dịch', icon: FileClock },
  { view: 'lab', label: 'Phòng thực hành', icon: FlaskConical },
  { view: 'security', label: 'Trung tâm bảo mật', icon: ShieldCheck },
  { view: 'logs', label: 'Nhật ký bảo mật', icon: Server },
] as const;

type View = typeof destinations[number]['view'];
type AuthenticatedSession = Extract<Session, { authenticated: true }>;

const activeView = (): View => destinations.find((item) => `#${item.view}` === location.hash)?.view ?? 'dashboard';
const describeError = (cause: unknown) => cause instanceof Error ? cause.message : 'Không thể tải dữ liệu từ máy chủ.';

function Remote<T>({ load, expired, children }: {
  load: () => Promise<T>; expired?: () => void; children: (data: T, reload: () => void) => ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ data: T } | { error: string } | null>(null);
  const reload = () => setAttempt((current) => current + 1);

  useEffect(() => {
    let active = true;
    void load().then((data) => {
      if (active) setResult({ data });
    }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401 && expired) expired();
      setResult({ error: describeError(cause) });
    });
    return () => { active = false; };
  }, [attempt, expired, load]);

  if (!result) return <Loading />;
  if ('error' in result) return <ErrorState message={result.error} retry={reload} />;
  return children(result.data, reload);
}

function Login({ session, onSession, notice }: { session: Extract<Session, { authenticated: false }>; onSession: (state: Session) => void; notice: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onSession(await api.login(session.csrfToken, username.trim(), password));
    } catch (cause) {
      setError(describeError(cause));
      if (cause instanceof ApiError && cause.status === 403) {
        await api.session().then(onSession).catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-layout">
    <aside className="login-aside"><Brand />
      <div className="login-story"><div className="login-shield"><ShieldCheck size={38} strokeWidth={1.6} /></div>
        <p className="login-kicker">VKU · NHÓM 12</p><h1>CSRF<br />Banking Lab</h1><p>Tìm hiểu cơ chế xác thực phiên và phòng vệ yêu cầu giả mạo qua nghiệp vụ chuyển tiền ảo.</p></div>
      <div className="login-course"><strong>Đại học Công nghệ Thông tin và Truyền thông Việt – Hàn</strong><span>Bảo mật và An toàn hệ thống thông tin (2) TA</span></div>
    </aside>
    <div className="login-stage"><div className="login-content">
      <LabNotice />
      <header><h2>Đăng nhập</h2><p>Sử dụng tài khoản thử nghiệm để vào ngân hàng giả lập.</p></header>
      {notice && <p className="login-notice" role="status">{notice}</p>}
      <form className="form" onSubmit={signIn}>
        <label htmlFor="username">Tên đăng nhập</label><input id="username" autoComplete="username" placeholder="Nhập tên đăng nhập" required maxLength={40} value={username} onChange={(event) => setUsername(event.target.value)} />
        <label htmlFor="password">Mật khẩu</label><div className="password-wrap"><input id="password" type={visible ? 'text' : 'password'} autoComplete="current-password" placeholder="Nhập mật khẩu" required maxLength={150} value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="icon-button" aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
        {error && <ErrorState message={error} />}
        <button type="submit" className="button button-primary login-submit" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'} <ArrowRight size={18} /></button>
      </form>
      <div className="demo-login"><LockKeyhole size={19} /><div><strong>Tài khoản mẫu</strong><p><code>minh</code><span aria-hidden="true"> / </span><code>BankLab2026!</code></p></div><button className="text-button" onClick={() => { setUsername('minh'); setPassword('BankLab2026!'); setError(''); }}>Điền tài khoản mẫu</button></div>
    </div></div>
  </main>;
}

function BankingShell({ session, onSession, onExpired }: {
  session: AuthenticatedSession; onSession: (next: Session | null) => void; onExpired: () => void;
}) {
  const [view, setView] = useState<View>(activeView);
  const [revision, setRevision] = useState(0);
  const [confirm, setConfirm] = useState<'logout' | 'reset' | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' } | null>(null);

  useEffect(() => {
    const update = () => setView(activeView());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 5_000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  function navigate(next: View) {
    location.hash = next;
    setView(next);
    setMobileOpen(false);
    window.scrollTo(0, 0);
  }

  function openDialog(action: typeof confirm) {
    setDialogError('');
    setConfirm(action);
  }

  async function act() {
    if (!confirm || busy) return;
    setBusy(true);
    setDialogError('');
    try {
      if (confirm === 'logout') {
        await api.logout(session.csrfToken);
        location.hash = 'dashboard';
        onSession(null);
      } else {
        const reset = await api.reset(session.csrfToken);
        onSession({ ...session, csrfToken: reset.csrfToken });
        setRevision((value) => value + 1);
        setToast({ message: 'Đã khôi phục dữ liệu demo.', variant: 'success' });
      }
      setConfirm(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      else setDialogError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function transfer(input: TransferInput, refresh: () => void) {
    try {
      const result = await api.transfer(session.csrfToken, input);
      refresh();
      return result;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      throw cause;
    }
  }

  const navLinks = (items: readonly typeof destinations[number][]) => items.map(({ view: target, label, icon: Icon }) => (
    <a key={target} href={`#${target}`} className={view === target ? 'nav-link current' : 'nav-link'} aria-current={view === target ? 'page' : undefined} onClick={(event) => { event.preventDefault(); navigate(target); }}><Icon size={19} /><span>{label}</span></a>
  ));

  const current = destinations.find((entry) => entry.view === view);
  const initials = session.user.name.trim().split(/\s+/).slice(-2).map((part) => part.charAt(0)).join('');
  const dashboardView = (data: DashboardData, refresh: () => void) => {
    if (view === 'transfer') return <Transfer data={data} onTransfer={(input) => transfer(input, refresh)} viewHistory={() => navigate('history')} />;
    if (view === 'history') return <Remote load={api.history} expired={onExpired}>{(result) => <History transactions={result.transactions} accountId={data.account.id} />}</Remote>;
    return <Dashboard data={data} onNavigate={navigate} />;
  };

  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Đến nội dung chính</a>
    {mobileOpen && <button className="mobile-overlay" aria-label="Đóng điều hướng" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <Brand />
      <nav aria-label="Điều hướng chính"><p>NGÂN HÀNG</p>{navLinks(destinations.slice(0, 3))}<p>PHÒNG LAB</p>{navLinks(destinations.slice(3))}</nav>
      <div className="sidebar-footer"><div className="sidebar-context"><FlaskConical size={18} /><div><strong>Phòng lab · Nhóm 12</strong><span>Tiền ảo · Chạy trên loopback</span></div></div></div>
    </aside>
    <div className="workspace">
      <header className="app-header">
        <div className="header-start"><button className="icon-button mobile-toggle" type="button" aria-label={mobileOpen ? 'Đóng điều hướng' : 'Mở điều hướng'} aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <X size={22} /> : <Menu size={22} />}</button>
          <div className="breadcrumb"><span>Ngân hàng giả lập</span><ChevronRight size={14} /><strong>{current?.label}</strong></div></div>
        <div className="header-end"><div className="header-session"><Status>Phiên hoạt động</Status></div><div className="profile"><span className="avatar" aria-hidden="true">{initials}</span><div><strong>{session.user.name}</strong><span>Tài khoản demo</span></div></div><button className="icon-button logout-button" title="Đăng xuất" aria-label="Đăng xuất" onClick={() => openDialog('logout')}><LogOut size={20} /></button></div>
      </header>
      <main className="main-content" id="main-content" tabIndex={-1}>
        {view === 'lab' ? <Lab viewSecurity={() => navigate('security')} /> :
          view === 'security' || view === 'logs' ? <Remote key={`${view}-${revision}`} load={api.security} expired={onExpired}>{(data, reload) => view === 'security' ? <Security data={data} onReset={() => openDialog('reset')} viewLogs={() => navigate('logs')} reload={reload} expired={onExpired} /> : <Logs data={data} reload={reload} />}</Remote> :
            <Remote key={`${view}-${revision}`} load={api.dashboard} expired={onExpired}>{dashboardView}</Remote>}
      </main>
      <footer className="app-footer"><span>CSRF Banking Lab · VKU</span><span>Học phần Bảo mật và An toàn hệ thống thông tin</span></footer>
    </div>
    {confirm && <Modal title={confirm === 'logout' ? 'Xác nhận đăng xuất' : 'Khôi phục dữ liệu demo'} onClose={() => openDialog(null)} busy={busy} actions={
      <><button className="button button-secondary" disabled={busy} onClick={() => openDialog(null)}>Hủy</button><button className="button button-primary" disabled={busy} onClick={() => void act()}>{busy ? 'Đang xử lý…' : confirm === 'logout' ? 'Xác nhận đăng xuất' : 'Xác nhận khôi phục'}</button></>
    }><p>{confirm === 'logout' ? 'Phiên đăng nhập hiện tại sẽ được thu hồi.' : 'Số dư của các tài khoản mẫu sẽ trở về mức ban đầu. Lịch sử giao dịch thử nghiệm sẽ bị xóa.'}</p>{dialogError && <ErrorState message={dialogError} />}</Modal>}
    {toast && <Toast {...toast} onClose={() => setToast(null)} />}
  </div>;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const changeSession = useCallback((next: Session | null) => {
    setNotice('');
    setSession(next);
    if (next === null) setAttempt((current) => current + 1);
  }, []);
  const expire = useCallback(() => {
    setNotice('Phiên đã hết hạn. Vui lòng đăng nhập lại.');
    setSession(null);
    setAttempt((current) => current + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void api.session().then((loaded) => { if (active) setSession(loaded); }).catch((cause: unknown) => {
      if (active) setError(describeError(cause));
    });
    return () => { active = false; };
  }, [attempt]);

  if (!session) return <div className="startup"><Brand />{error ? <ErrorState message={error} retry={() => {
    setError('');
    setAttempt((current) => current + 1);
  }} /> : <Loading label="Đang khôi phục phiên…" />}</div>;
  if (!session.authenticated) return <Login session={session} onSession={changeSession} notice={notice} />;
  return <BankingShell session={session} onSession={changeSession} onExpired={expire} />;
}
