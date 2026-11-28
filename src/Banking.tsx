import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, CircleHelp, CreditCard, FileText, LockKeyhole, Search, ShieldCheck, Wallet } from 'lucide-react';
import type { DashboardData, Transaction, TransferInput } from './api';
import { ErrorState, LabNotice, Modal, PageHeading, Status, TransactionDetails, TransactionTable, money, when } from './ui';

type DashboardProps = { data: DashboardData; onNavigate: (view: 'transfer' | 'history' | 'security' | 'lab') => void };

export function Dashboard({ data, onNavigate }: DashboardProps) {
  const [selected, setSelected] = useState<Transaction | null>(null);
  const { account, recentTransactions } = data;
  return <section data-testid="page-dashboard">
    <PageHeading title="Tổng quan tài khoản" description={`Xin chào ${account.name}. Đây là thông tin tài khoản ngân hàng giả lập của bạn.`} action={<LabNotice />} />

    <div className="dashboard-grid">
      <article className="balance-card">
        <div className="balance-heading"><span><Wallet size={19} /> Số dư khả dụng</span><span className="currency-pill">VND</span></div>
        <div className="balance-amount" data-testid="account-balance">{money(account.balance)}</div>
        <div className="account-identification"><div><span>Chủ tài khoản</span><strong>{account.name}</strong></div><div><span>Số tài khoản</span><strong>{account.number}</strong></div></div>
        <button className="button button-card" onClick={() => onNavigate('transfer')}><ArrowUpRight size={18} /> Chuyển tiền</button>
      </article>

      <article className="panel protection-card">
        <div className="protection-top"><span className="tile-icon green"><ShieldCheck size={24} /></span><Status>Đang bảo vệ</Status></div>
        <h2>Phòng vệ CSRF</h2>
        <p>Máy chủ xác minh nguồn gửi và token của phiên trước khi xử lý giao dịch.</p>
        <button className="text-button" onClick={() => onNavigate('security')}>Trung tâm bảo mật <ArrowRight size={17} /></button>
      </article>
    </div>

    <div className="dashboard-metrics">
      <div className="panel metric"><span className="tile-icon blue"><ArrowUpRight size={23} /></span><div><p>Tổng tiền đã chuyển</p><strong>{money(account.sent)}</strong></div></div>
      <div className="panel metric"><span className="tile-icon green"><ArrowDownLeft size={23} /></span><div><p>Tổng tiền đã nhận</p><strong>{money(account.received)}</strong></div></div>
      <button className="panel metric metric-link" onClick={() => onNavigate('lab')}><span className="tile-icon purple"><CircleHelp size={22} /></span><span><small>Tìm hiểu CSRF</small><strong>Phòng thực hành</strong></span><ArrowRight className="metric-arrow" size={18} /></button>
    </div>

    <section className="panel records-panel" aria-labelledby="recent-title">
      <div className="panel-heading"><div><h2 id="recent-title">Giao dịch gần đây</h2><p>Giao dịch đã ghi nhận trong hệ thống ngân hàng giả lập.</p></div><button className="text-button" onClick={() => onNavigate('history')}>Xem lịch sử <ArrowRight size={17} /></button></div>
      <TransactionTable transactions={recentTransactions} accountId={account.id} details={setSelected} />
    </section>
    {selected && <TransactionDetails transaction={selected} onClose={() => setSelected(null)} />}
  </section>;
}

type TransferProps = { data: DashboardData; onTransfer: (input: TransferInput) => Promise<{ transaction: Transaction; replayed: boolean }>; viewHistory: () => void };

export function Transfer({ data, onTransfer, viewHistory }: TransferProps) {
  const [recipient, setRecipient] = useState('');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [review, setReview] = useState<TransferInput | null>(null);
  const [completed, setCompleted] = useState<Transaction | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lastRequest = useRef<{ key: string; fingerprint: string } | null>(null);
  const selected = data.recipients.find((entry) => entry.id === Number(recipient));

  function openReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const amount = Number(value);
    if (!selected || !Number.isSafeInteger(amount) || amount <= 0) {
      setError('Chọn tài khoản nhận và nhập số tiền VNĐ nguyên lớn hơn 0.');
      return;
    }
    const payload = { recipientId: selected.id, amount, note: note.trim() };
    const fingerprint = JSON.stringify(payload);
    if (lastRequest.current?.fingerprint !== fingerprint) {
      lastRequest.current = { key: crypto.randomUUID(), fingerprint };
    }
    setReview({ ...payload, idempotencyKey: lastRequest.current.key });
  }

  async function confirm() {
    if (!review || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await onTransfer(review);
      setCompleted(result.transaction);
      setReview(null);
      setRecipient('');
      setValue('');
      setNote('');
      lastRequest.current = null;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xử lý giao dịch.');
      setReview(null);
    } finally {
      setBusy(false);
    }
  }

  return <section data-testid="page-transfer">
    <PageHeading title="Chuyển tiền" description="Chuyển VNĐ ảo giữa các tài khoản trong phòng thực hành." action={<LabNotice />} />
    <div className="transfer-grid">
      <section className="panel content-panel"><div className="section-title"><span className="tile-icon blue"><ArrowUpRight size={22} /></span><div><h2>Thông tin chuyển tiền</h2><p>Kiểm tra người nhận và số tiền trước khi xác nhận.</p></div></div>
        <form className="form" onSubmit={openReview}>
          <label htmlFor="recipient">Tài khoản nhận</label>
          <select id="recipient" required value={recipient} onChange={(event) => setRecipient(event.target.value)}>
            <option value="">Chọn tài khoản nhận</option>
            {data.recipients.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.number}</option>)}
          </select>
          <label htmlFor="amount">Số tiền (VNĐ)</label>
          <input id="amount" type="number" min={1} max={Number.MAX_SAFE_INTEGER} step={1} inputMode="numeric" placeholder="Nhập số tiền" required value={value} onChange={(event) => setValue(event.target.value)} />
          <label htmlFor="note">Nội dung giao dịch <small>Không bắt buộc</small></label>
          <textarea id="note" rows={3} maxLength={120} placeholder="Ví dụ: Gửi tiền học nhóm" value={note} onChange={(event) => setNote(event.target.value)} />
          {error && <ErrorState message={error} />}
          <div className="form-actions"><button className="button button-primary" type="submit">Kiểm tra giao dịch <ArrowRight size={18} /></button></div>
        </form>
      </section>
      <aside className="panel content-panel transfer-aside">
        <span className="tile-icon blue"><CreditCard size={22} /></span>
        <h2>Tài khoản nguồn</h2><p>{data.account.name} · {data.account.number}</p>
        <div className="aside-balance"><span>Số dư khả dụng</span><strong>{money(data.account.balance)}</strong></div>
        <div className="info-note"><LockKeyhole size={18} /><p>Máy chủ xác minh phiên và CSRF token trước khi kiểm tra nghiệp vụ.</p></div>
      </aside>
    </div>
    {review && selected && <Modal title="Xác nhận chuyển tiền" onClose={() => setReview(null)} busy={busy} actions={
      <><button className="button button-secondary" disabled={busy} onClick={() => setReview(null)}>Quay lại</button><button className="button button-primary" disabled={busy} onClick={() => void confirm()}>{busy ? 'Đang xử lý…' : 'Xác nhận chuyển tiền'}</button></>
    }><dl className="key-values"><div><dt>Tài khoản gửi</dt><dd>{data.account.name} · {data.account.number}</dd></div><div><dt>Tài khoản nhận</dt><dd>{selected.name} · {selected.number}</dd></div><div><dt>Số tiền</dt><dd>{money(review.amount)}</dd></div><div><dt>Nội dung</dt><dd>{review.note || '—'}</dd></div></dl></Modal>}
    {completed && <Modal title="Chuyển tiền thành công" onClose={() => setCompleted(null)} actions={
      <><button className="button button-secondary" onClick={() => setCompleted(null)}>Đóng</button><button className="button button-primary" onClick={viewHistory}>Xem lịch sử</button></>
    }><div className="success-summary"><Status>Hoàn tất</Status><strong>{money(completed.amount)}</strong><p>Đã chuyển đến {completed.recipient.name}.</p></div><dl className="key-values"><div><dt>Mã giao dịch</dt><dd className="monospace">{completed.id}</dd></div><div><dt>Thời gian</dt><dd>{when(completed.createdAt)}</dd></div></dl></Modal>}
  </section>;
}

type HistoryFilter = 'all' | 'out' | 'in';

export function History({ transactions, accountId }: { transactions: Transaction[]; accountId: number }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [selected, setSelected] = useState<Transaction | null>(null);
  const term = query.trim().toLocaleLowerCase('vi');
  const visible = transactions.filter((item) => {
    const isOutgoing = item.sender.id === accountId;
    if ((filter === 'out' && !isOutgoing) || (filter === 'in' && isOutgoing)) return false;
    return [item.id, item.sender.name, item.sender.number, item.recipient.name, item.recipient.number, item.note]
      .some((field) => field.toLocaleLowerCase('vi').includes(term));
  });
  return <section data-testid="page-history">
    <PageHeading title="Lịch sử giao dịch" description="Tra cứu các giao dịch được ghi nhận tại máy chủ ngân hàng giả lập." action={<LabNotice />} />
    <section className="panel records-panel">
      <div className="panel-heading"><div className="section-title"><span className="tile-icon blue"><FileText size={21} /></span><div><h2>Danh sách giao dịch</h2><p>{visible.length} giao dịch</p></div></div></div>
      <div className="filter-bar">
        <label className="search-field"><Search size={18} /><span className="sr-only">Tìm giao dịch</span><input type="search" placeholder="Tìm theo tên, nội dung hoặc mã giao dịch" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="filter-field"><span className="sr-only">Loại giao dịch</span><select value={filter} onChange={(event) => setFilter(event.target.value as HistoryFilter)}><option value="all">Mọi giao dịch</option><option value="out">Tiền đã chuyển</option><option value="in">Tiền đã nhận</option></select></label>
      </div>
      <TransactionTable transactions={visible} accountId={accountId} details={setSelected} />
    </section>
    {selected && <TransactionDetails transaction={selected} onClose={() => setSelected(null)} />}
  </section>;
}
