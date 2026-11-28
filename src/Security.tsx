import { useState } from 'react';
import { AppWindow, ArrowRight, Check, ChevronRight, CircleX, Cookie, Database, FlaskConical, Globe2, KeyRound, LockKeyhole, RefreshCw, RotateCcw, Search, Server, ShieldCheck } from 'lucide-react';
import { api, ApiError } from './api';
import type { SecurityData, SecurityLog } from './api';
import { ErrorState, LabNotice, Modal, PageHeading, Status, money, when } from './ui';

const checks = {
  authentication: { authenticated: 'Phiên hợp lệ', anonymous: 'Phiên ẩn danh', denied: 'Phiên không hợp lệ' },
  csrf: { passed: 'Đã xác minh', rejected: 'Bị từ chối', 'not-checked': 'Chưa kiểm tra' },
  token: { valid: 'Hợp lệ', invalid: 'Không hợp lệ', missing: 'Thiếu token', 'not-checked': 'Chưa kiểm tra' },
};

export function Security({ data, onReset, viewLogs, reload, expired }: {
  data: SecurityData;
  onReset: () => void;
  viewLogs: () => void;
  reload: () => void;
  expired: () => void;
}) {
  const { policy, stats, logs } = data;
  const total = stats.accepted + stats.rejected;
  const acceptedPercent = total ? Math.round((stats.accepted / total) * 100) : 0;
  const controls = [
    { icon: KeyRound, title: policy.token, value: 'Đã cấp cho phiên', detail: 'Máy chủ đối chiếu token gửi kèm yêu cầu thay đổi dữ liệu với token đã lưu trong phiên.' },
    { icon: Globe2, title: 'Origin và Referer', value: policy.origin, detail: 'Máy chủ đối chiếu Origin với địa chỉ đã cấu hình. Referer cung cấp nguồn khi Origin vắng mặt.' },
    { icon: Cookie, title: 'SameSite', value: policy.sameSite, detail: 'Giới hạn việc gửi cookie trong ngữ cảnh cross-site. Hai địa chỉ khác cổng vẫn có thể là cùng site.' },
    { icon: LockKeyhole, title: 'HttpOnly', value: policy.httpOnly ? 'Bật' : 'Tắt', detail: 'Ngăn JavaScript đọc cookie phiên. Trình duyệt vẫn gửi cookie khi quy tắc cookie cho phép.' },
    { icon: ShieldCheck, title: 'Secure', value: policy.secure ? 'Bật · HTTPS' : 'Tắt · HTTP loopback', detail: 'Trong môi trường HTTPS, thuộc tính này giới hạn cookie vào kết nối bảo mật.' },
    { icon: Server, title: 'Fetch Metadata', value: policy.fetchMetadata ? 'Bật' : 'Tắt', detail: 'Máy chủ dùng Sec-Fetch-Site, khi có, để kiểm tra ngữ cảnh mà trình duyệt báo cáo.' },
  ];
  const reasons = new Map<string, number>();
  for (const log of logs) {
    if (log.outcome !== 'rejected') continue;
    const summary = log.response.message || log.reason || 'Yêu cầu bị từ chối';
    reasons.set(summary, (reasons.get(summary) ?? 0) + 1);
  }

  return <section data-testid="page-security">
    <PageHeading title="Trung tâm bảo mật" description="Chính sách của API, phiên đăng nhập và thống kê từ nhật ký máy chủ." action={<LabNotice />} />
    <div className="security-metrics">
      <article className="panel metric"><span className="tile-icon green"><ShieldCheck size={22} /></span><div><p>Phiên đăng nhập</p><strong>Đang hoạt động</strong><small>Gia hạn khi có hoạt động</small></div></article>
      <article className="panel metric"><span className="tile-icon blue"><Check size={22} /></span><div><p>Yêu cầu thành công</p><strong>{stats.accepted}</strong></div></article>
      <article className="panel metric"><span className="tile-icon red"><CircleX size={22} /></span><div><p>Yêu cầu bị từ chối</p><strong>{stats.rejected}</strong></div></article>
    </div>
    {total > 0 && <figure className="panel security-distribution">
      <figcaption>Phân bố {total} yêu cầu trong nhật ký</figcaption>
      <div className="distribution-bar" role="img" aria-label={`${stats.accepted} yêu cầu thành công, ${stats.rejected} yêu cầu bị từ chối`}>
        <span className="distribution-accepted" style={{ flexGrow: stats.accepted }} />
        <span className="distribution-rejected" style={{ flexGrow: stats.rejected }} />
      </div>
      <div className="distribution-legend" aria-hidden="true">
        <span><i className="distribution-accepted" />Thành công · {acceptedPercent}%</span>
        <span><i className="distribution-rejected" />Bị từ chối · {100 - acceptedPercent}%</span>
      </div>
    </figure>}
    <section className="panel content-panel security-policy"><h2>Chính sách bảo mật</h2><p>Xác thực phiên xác định người dùng. Kiểm tra CSRF xác minh yêu cầu thay đổi dữ liệu đến từ ứng dụng đã cấu hình.</p>
      <div className="policy-grid">{controls.map(({ icon: Icon, title, value, detail }) => <article key={title} className="policy-item"><Icon size={20} /><div><h3>{title}</h3><strong>{value}</strong><p>{detail}</p></div></article>)}</div>
    </section>
    <DefenseCheck reload={reload} expired={expired} />
    <div className="security-bottom">
      <section className="panel content-panel"><h2>Lý do từ chối gần đây</h2>
        {reasons.size ? <ul className="reason-list">{[...reasons].map(([reason, count]) => <li key={reason}><span>{reason}</span><strong>{count}</strong></li>)}</ul> : <p>Chưa ghi nhận yêu cầu bị từ chối trong nhật ký hiển thị.</p>}
        <button className="text-button" onClick={viewLogs}>Xem nhật ký <ArrowRight size={17} /></button>
      </section>
      <section className="panel content-panel"><h2>Dữ liệu demo</h2><p>Khôi phục số dư mở đầu và làm trống lịch sử giao dịch thử nghiệm cho các tài khoản mẫu.</p>
        <button className="button button-secondary" onClick={onReset}><RotateCcw size={17} /> Khôi phục dữ liệu demo</button>
      </section>
    </div>
  </section>;
}

async function ledgerSnapshot() {
  const [dashboard, history] = await Promise.all([api.dashboard(), api.history()]);
  return { balance: dashboard.account.balance, ids: history.transactions.map((item) => item.id).sort() };
}

type DefenseResult = {
  denied: boolean; status: number; message: string; requestId?: string;
  before: Awaited<ReturnType<typeof ledgerSnapshot>>; after: Awaited<ReturnType<typeof ledgerSnapshot>>;
};

function DefenseCheck({ reload, expired }: { reload: () => void; expired: () => void }) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<DefenseResult | null>(null);

  async function check() {
    if (running) return;
    setRunning(true);
    setResult(null);
    setError('');
    try {
      const before = await ledgerSnapshot();
      let response: Omit<DefenseResult, 'before' | 'after'>;
      try {
        const reply = await api.checkDefense();
        response = { status: reply.status, requestId: reply.requestId, denied: false, message: 'Máy chủ đã chấp nhận yêu cầu thiếu token.' };
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status === 0 || cause.status === 401) throw cause;
        response = { status: cause.status, denied: cause.status === 403 && cause.code === 'CSRF_TOKEN_MISSING', message: cause.message, requestId: cause.requestId };
      }
      setResult({ ...response, before, after: await ledgerSnapshot() });
      reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) expired();
      else setError(cause instanceof Error ? cause.message : 'Không thể hoàn tất phép kiểm tra.');
    } finally {
      setRunning(false);
    }
  }

  const unchanged = result && result.before.balance === result.after.balance &&
    result.before.ids.length === result.after.ids.length && result.before.ids.every((id, index) => id === result.after.ids[index]);

  return <section className="panel content-panel defense-panel"><div className="defense-heading"><div><h2>Kiểm tra phòng vệ trên API</h2><p>Gửi một POST cùng nguồn, thiếu CSRF token, đến endpoint chẩn đoán chỉ đọc trạng thái.</p></div>
    <button className="button button-secondary" disabled={running} onClick={() => void check()}><ShieldCheck size={18} />{running ? 'Đang kiểm tra…' : 'Kiểm tra phòng vệ'}</button></div>
    {error && <ErrorState message={error} />}
    {result && <div className="defense-result" data-testid="defense-check" role="status"><div className="request-heading"><span className="http-method">POST</span><code>/api/security/check</code><Status variant={result.status >= 400 ? 'danger' : 'warning'}>HTTP {result.status}</Status>{result.denied && <Status>Phòng vệ hoạt động</Status>}</div>
      <p>{result.message}</p>{result.requestId && <p>Request ID <code>{result.requestId}</code></p>}<div className="defense-snapshots"><div><strong>Trước yêu cầu</strong><span>{money(result.before.balance)} · {result.before.ids.length} giao dịch</span></div><div><strong>Sau yêu cầu</strong><span>{money(result.after.balance)} · {result.after.ids.length} giao dịch</span></div></div><p><strong>{unchanged ? 'Số dư và lịch sử giữ nguyên.' : 'Dữ liệu thay đổi giữa hai lần đọc.'}</strong></p></div>}
  </section>;
}

function BalanceSnapshot({ label, state }: { label: string; state: SecurityLog['before'] }) {
  return <section className="snapshot"><h3>{label}</h3>{state ? <dl className="key-values">
    <div><dt>Tài khoản gửi</dt><dd>{money(state.senderBalance)}</dd></div>
    <div><dt>Tài khoản nhận</dt><dd>{state.recipientBalance === null ? '—' : money(state.recipientBalance)}</dd></div>
  </dl> : <p>Không có số dư để đối chiếu.</p>}</section>;
}

function RequestDetails({ log, onClose }: { log: SecurityLog; onClose: () => void }) {
  return <Modal title="Chi tiết yêu cầu HTTP" onClose={onClose} actions={<button className="button button-primary" onClick={onClose}>Đóng</button>}>
    <div className="request-heading"><span className="http-method">{log.method}</span><code>{log.path}</code><Status variant={log.outcome === 'accepted' ? 'safe' : 'danger'}>HTTP {log.status}</Status></div>
    <dl className="key-values">
      <div><dt>Request ID</dt><dd className="monospace">{log.requestId}</dd></div>
      <div><dt>Thời gian</dt><dd>{when(log.createdAt)}</dd></div>
      <div><dt>Thời gian xử lý</dt><dd>{log.durationMs} ms</dd></div>
      <div><dt>Người dùng</dt><dd>{log.username ?? 'Ẩn danh'}</dd></div>
      <div><dt>Origin</dt><dd>{log.origin || '—'}</dd></div>
      <div><dt>Referer</dt><dd>{log.referer || '—'}</dd></div>
      <div><dt>Content-Type</dt><dd>{log.contentType || '—'}</dd></div>
      <div><dt>Cookie phiên</dt><dd>{log.sessionCookie === 'present' ? 'Có mặt' : 'Vắng mặt'}</dd></div>
      <div><dt>Xác thực</dt><dd>{checks.authentication[log.authentication]}</dd></div>
      <div><dt>CSRF Token</dt><dd>{checks.token[log.tokenStatus]}</dd></div>
      <div><dt>Kiểm tra CSRF</dt><dd>{checks.csrf[log.csrf]}</dd></div>
      <div><dt>Lý do từ chối</dt><dd>{log.reason || '—'}</dd></div>
      <div><dt>Mã giao dịch</dt><dd className="monospace">{log.transactionId || '—'}</dd></div>
      <div><dt>Trạng thái giao dịch</dt><dd>{log.transactionId ? (log.response.code === 'TRANSFER_REPLAY' ? 'Đã ghi nhận từ trước' : 'Đã ghi nhận') : log.path === '/api/transfers' ? 'Không được ghi nhận' : '—'}</dd></div>
    </dl>
    <div className="snapshots"><BalanceSnapshot label="Trước yêu cầu" state={log.before} /><BalanceSnapshot label="Sau yêu cầu" state={log.after} /></div>
    <section className="response-box"><h3>Phản hồi đã ẩn dữ liệu nhạy cảm</h3><pre>{JSON.stringify(log.response, null, 2)}</pre></section>
  </Modal>;
}

export function Logs({ data, reload }: { data: SecurityData; reload: () => void }) {
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState('all');
  const [selected, setSelected] = useState<SecurityLog | null>(null);
  const query = search.trim().toLocaleLowerCase('vi');
  const visible = data.logs.filter((log) => (outcome === 'all' || log.outcome === outcome) &&
    [log.requestId, log.method, log.path, log.username ?? '', log.status.toString(), log.reason ?? '']
      .some((field) => field.toLocaleLowerCase('vi').includes(query)));
  return <section data-testid="page-logs">
    <PageHeading title="Nhật ký bảo mật" description="Xem yêu cầu đã xử lý và trạng thái dữ liệu trong HTTP Request Inspector." action={<button className="button button-secondary" onClick={reload}><RefreshCw size={17} /> Làm mới nhật ký</button>} />
    <section className="panel records-panel"><div className="panel-heading"><div className="section-title"><span className="tile-icon blue"><Server size={21} /></span><div><h2>Yêu cầu HTTP đã ghi nhận</h2><p>{visible.length} yêu cầu</p></div></div></div>
      <div className="filter-bar"><label className="search-field"><Search size={18} /><span className="sr-only">Tìm yêu cầu HTTP</span><input type="search" placeholder="Tìm theo endpoint, người dùng hoặc Request ID" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="filter-field"><span className="sr-only">Kết quả yêu cầu</span><select value={outcome} onChange={(event) => setOutcome(event.target.value)}><option value="all">Mọi kết quả</option><option value="accepted">Thành công</option><option value="rejected">Bị từ chối</option></select></label></div>
      {visible.length ? <div className="table-scroll"><table><thead><tr><th scope="col">Yêu cầu</th><th scope="col">Thời gian</th><th scope="col">Người dùng</th><th scope="col">Kết quả</th><th scope="col"><span className="sr-only">Chi tiết</span></th></tr></thead>
        <tbody>{visible.map((log) => <tr key={log.requestId}><td><div className="request-path"><span className="http-method">{log.method}</span><code>{log.path}</code></div>{log.outcome === 'rejected' && <small className="request-reason">{log.response.message}</small>}</td><td className="table-date">{when(log.createdAt)}</td><td>{log.username ?? 'Ẩn danh'}</td><td><Status variant={log.outcome === 'accepted' ? 'safe' : 'danger'}>{log.status} · {log.outcome === 'accepted' ? 'Thành công' : 'Bị từ chối'}</Status></td><td><button className="icon-button row-control" aria-label={`Xem yêu cầu ${log.requestId}`} onClick={() => setSelected(log)}><ChevronRight size={18} /></button></td></tr>)}</tbody>
      </table></div> : <div className="empty-state"><Search size={25} /><p>Chưa có yêu cầu phù hợp.</p></div>}
    </section>
    {selected && <RequestDetails log={selected} onClose={() => setSelected(null)} />}
  </section>;
}

type LabMode = 'unprotected' | 'protected';
const movement = 500_000;
const starting = { sender: 10_000_000, recipient: 2_000_000 };

export function Lab({ viewSecurity }: { viewSecurity: () => void }) {
  const [mode, setMode] = useState<LabMode>('unprotected');
  const [result, setResult] = useState<LabMode | null>(null);
  const accepted = result === 'unprotected';
  const ending = { sender: starting.sender - (accepted ? movement : 0), recipient: starting.recipient + (accepted ? movement : 0) };

  function chooseMode(next: LabMode) {
    setMode(next);
    setResult(null);
  }

  return <section data-testid="page-lab">
    <PageHeading title="Phòng thực hành CSRF" description="Cross-Site Request Forgery (CSRF) lợi dụng phiên đã xác thực để gửi yêu cầu thay đổi dữ liệu ngoài ý muốn." action={<LabNotice />} />
    <div className="simulation-banner"><FlaskConical size={22} /><div><strong>Mô phỏng giáo dục</strong><p>Hoạt động dùng hai tài khoản minh họa và số dư độc lập. Nút chạy chỉ cập nhật kết quả mô phỏng trên trang.</p></div></div>
    <section className="panel content-panel flow-panel"><h2>Luồng xử lý yêu cầu</h2><p>Kịch bản giả định trình duyệt được phép đính kèm cookie vào yêu cầu ngoài ý muốn.</p>
      <ol className="flow"><li><AppWindow size={22} /><strong>Trình duyệt</strong><span>Người dùng đang đăng nhập và gặp nguồn gửi ngoài ý muốn.</span></li><li><Cookie size={22} /><strong>Yêu cầu HTTP</strong><span>Yêu cầu đổi trạng thái mang thông tin xác thực phiên.</span></li><li><Server size={22} /><strong>Máy chủ</strong><span>Máy chủ kiểm tra phiên, nguồn và token tùy chính sách.</span></li><li><Database size={22} /><strong>Sổ giao dịch</strong><span>Chỉ yêu cầu được chấp nhận mới làm thay đổi số dư.</span></li></ol>
    </section>
    <div className="lab-grid"><section className="panel content-panel"><h2>Kịch bản chuyển tiền ngoài ý muốn</h2><p>Mức chuyển giả định là {money(movement)}.</p>
      <div className="mode-picker" role="group" aria-label="Chế độ mô phỏng"><button className="button" aria-pressed={mode === 'unprotected'} onClick={() => chooseMode('unprotected')}>Thiếu phòng vệ</button><button className="button" aria-pressed={mode === 'protected'} onClick={() => chooseMode('protected')}>Có phòng vệ</button></div>
      <p className="mode-description">{mode === 'unprotected' ? 'Máy chủ trong kịch bản chỉ dựa vào cookie để xác thực phiên và chấp nhận hành động từ nguồn không đáng tin cậy.' : 'Máy chủ trong kịch bản đối chiếu nguồn gửi và CSRF token trước khi xử lý nghiệp vụ.'}</p>
      <div className="lab-actions"><button className="button button-primary" onClick={() => setResult(mode)}>Chạy mô phỏng <ArrowRight size={16} /></button><button className="button button-secondary" onClick={() => setResult(null)}><RotateCcw size={16} /> Đặt lại mô phỏng</button></div>
      {result && <div className={`simulation-result ${accepted ? 'simulation-unsafe' : 'simulation-safe'}`} data-testid="simulation-result" role="status"><strong>{accepted ? 'Giao dịch ngoài ý muốn được chấp nhận' : 'Yêu cầu bị từ chối'}</strong><p>{accepted ? 'Cookie xác định đúng phiên. Kịch bản thiếu bước xác minh nguồn gửi và token.' : 'Nguồn gửi không được chấp nhận và thiếu token hợp lệ. Số dư và lịch sử mô phỏng giữ nguyên.'}</p></div>}
    </section><section className="panel content-panel"><h2>Sổ giao dịch mô phỏng</h2><p>So sánh số dư VNĐ ảo trước và sau.</p><div className="table-scroll lab-ledger"><table><thead><tr><th scope="col">Tài khoản</th><th scope="col">Trước</th><th scope="col">Sau</th></tr></thead><tbody>
      <tr><th scope="row">Bên gửi</th><td>{money(starting.sender)}</td><td>{money(ending.sender)}</td></tr><tr><th scope="row">Bên nhận</th><td>{money(starting.recipient)}</td><td>{money(ending.recipient)}</td></tr></tbody></table></div><div className="simulation-record"><h3>Lịch sử minh họa</h3><p>Trước: 0 giao dịch · Sau: {accepted ? 1 : 0} giao dịch</p>{accepted && <div><strong>SIM-001</strong><span>Bên gửi → Bên nhận · {money(movement)}</span></div>}</div></section></div>
    <section className="panel content-panel origin-note"><h2>Cross-origin và cross-site</h2><p><strong>Origin</strong> gồm giao thức, máy chủ và cổng. <strong>Site</strong> xét giao thức và tên miền đăng ký, hoặc máy chủ đối với loopback. Hai địa chỉ cùng máy chủ và khác cổng là cross-origin nhưng vẫn có thể same-site.</p><p>SameSite điều chỉnh việc gửi cookie theo site. Kiểm tra Origin và token giúp máy chủ xác minh từng yêu cầu thay đổi dữ liệu.</p><button className="text-button" onClick={viewSecurity}>Xem chính sách của API <ArrowRight size={17} /></button></section>
  </section>;
}
