import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2, ChevronRight, FlaskConical, Landmark, LoaderCircle, X } from 'lucide-react';
import type { Transaction } from './api';

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const dateTime = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
});

export const money = (amount: number) => currency.format(amount);
export const when = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : dateTime.format(date);
};

export function Brand() {
  return <div className="brand"><span className="brand-mark"><Landmark size={22} /></span>
    <span><strong>CSRF Banking</strong><small>VKU SECURITY LAB</small></span></div>;
}

export function PageHeading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

export function LabNotice() {
  return <div className="lab-notice"><FlaskConical size={15} /><span>Môi trường thực hành · Tiền ảo</span></div>;
}

export function Loading({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return <div className="empty-state" role="status"><LoaderCircle className="spin" size={24} /><p>{label}</p></div>;
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="state-error" role="alert"><AlertCircle size={20} /><div><strong>{message}</strong>
    {retry && <button type="button" className="text-button" onClick={retry}>Thử lại</button>}</div></div>;
}

export function Status({ children, variant = 'safe' }: { children: ReactNode; variant?: 'safe' | 'danger' | 'muted' | 'warning' }) {
  return <span className={`status status-${variant}`}><span aria-hidden="true" />{children}</span>;
}

export function Modal({ title, onClose, children, actions, busy }: {
  title: string; onClose: () => void; children: ReactNode; actions: ReactNode; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-label={title} className="modal" onCancel={(event) => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <header><h2>{title}</h2><button className="icon-button" type="button" aria-label="Đóng hộp thoại" disabled={busy} onClick={onClose}><X size={20} /></button></header>
    <div className="modal-body">{children}</div>
    <footer>{actions}</footer>
  </dialog>;
}

export function Toast({ message, variant, onClose }: { message: string; variant: 'success' | 'error'; onClose: () => void }) {
  const Icon = variant === 'success' ? CheckCircle2 : AlertCircle;
  return <div className={`toast toast-${variant}`} role={variant === 'success' ? 'status' : 'alert'}>
    <Icon size={21} /><span>{message}</span><button type="button" onClick={onClose} className="icon-button" aria-label="Đóng thông báo"><X size={18} /></button>
  </div>;
}

export function TransactionTable({ transactions, accountId, details }: {
  transactions: Transaction[]; accountId: number; details: (transaction: Transaction) => void;
}) {
  if (!transactions.length) return <div className="empty-state"><Landmark size={27} /><p>Chưa có giao dịch phù hợp.</p></div>;

  return <div className="table-scroll"><table>
    <thead><tr><th scope="col">Giao dịch</th><th scope="col">Thời gian</th><th scope="col">Số tiền</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Chi tiết</span></th></tr></thead>
    <tbody>{transactions.map((item) => {
      const sent = item.sender.id === accountId;
      const counterparty = sent ? item.recipient : item.sender;
      const Direction = sent ? ArrowUpRight : ArrowDownLeft;
      return <tr key={item.id}>
        <td><div className="transaction-cell"><span className={`direction ${sent ? 'direction-out' : 'direction-in'}`}><Direction size={18} /></span>
          <span><strong>{counterparty.name}</strong><small>{item.note || (sent ? 'Chuyển tiền' : 'Nhận tiền')}</small></span></div></td>
        <td className="table-date">{when(item.createdAt)}</td>
        <td className={`table-amount ${sent ? '' : 'table-incoming'}`}>{sent ? '−' : '+'}{money(item.amount)}</td>
        <td><Status>Hoàn tất</Status></td>
        <td><button type="button" className="icon-button row-control" aria-label={`Xem giao dịch ${item.id}`} onClick={() => details(item)}><ChevronRight size={18} /></button></td>
      </tr>;
    })}</tbody>
  </table></div>;
}

export function TransactionDetails({ transaction, onClose }: { transaction: Transaction; onClose: () => void }) {
  return <Modal title="Chi tiết giao dịch" onClose={onClose} actions={<button className="button button-primary" onClick={onClose}>Đóng</button>}>
    <dl className="key-values">
      <div><dt>Mã giao dịch</dt><dd className="monospace">{transaction.id}</dd></div>
      <div><dt>Thời gian</dt><dd>{when(transaction.createdAt)}</dd></div>
      <div><dt>Bên gửi</dt><dd>{transaction.sender.name} · {transaction.sender.number}</dd></div>
      <div><dt>Bên nhận</dt><dd>{transaction.recipient.name} · {transaction.recipient.number}</dd></div>
      <div><dt>Số tiền</dt><dd>{money(transaction.amount)}</dd></div>
      <div><dt>Nội dung</dt><dd>{transaction.note || '—'}</dd></div>
      <div><dt>Trạng thái</dt><dd><Status>Hoàn tất</Status></dd></div>
      <div><dt>Nguồn dữ liệu</dt><dd>Giao dịch ngân hàng giả lập · SQLite</dd></div>
    </dl>
  </Modal>;
}
