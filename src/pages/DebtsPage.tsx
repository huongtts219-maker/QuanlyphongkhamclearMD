import React, { useMemo, useState } from 'react';
import { CreditCard, Eye, Plus, Trash2 } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { INVOICE_STATUS_META, Invoice } from '../types';
import { NewPaymentLineInput, recordInvoicePayments } from '../services/clinicDb';
import {
  convertToVnd,
  formatCurrencyAmount,
  formatDateVn,
  formatVnd,
  generateNextCode,
  getVietnamDateIso,
} from '../utils/finance';
import { EmptyState, Modal, SearchInput, StatusLabel } from '../components/ui/CommonUI';

interface DraftLine {
  id: string;
  amountOriginal: string;
  currencyCode: string;
  exchangeRateToVnd: string;
  paymentMethodId: string;
  paymentDate: string;
  notes: string;
}

export const DebtsPage: React.FC = () => {
  const {
    profile,
    hasPermission,
    invoices,
    payments,
    currencies,
    currentRatesMap,
    paymentMethods,
    notify,
  } = useClinic();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'partial'>('all');
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payLines, setPayLines] = useState<DraftLine[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const canRecordPay = hasPermission('canRecordPayment');
  const activeCurrencies = useMemo(() => currencies.filter((c) => c.isActive), [currencies]);
  const activeMethods = useMemo(() => paymentMethods.filter((m) => m.isActive), [paymentMethods]);

  const debtInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices
      .filter((inv) => {
        if (inv.isDeleted || inv.paymentStatus === 'refunded' || inv.debtVnd <= 0) return false;
        if (statusFilter !== 'all' && inv.paymentStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          inv.customerName.toLowerCase().includes(q) ||
          (inv.customerCode ?? '').toLowerCase().includes(q) ||
          inv.code.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.debtVnd - a.debtVnd);
  }, [invoices, search, statusFilter]);

  const totalDebtVnd = useMemo(
    () => debtInvoices.reduce((s, inv) => s + Math.round(inv.debtVnd), 0),
    [debtInvoices]
  );

  const uniqueDebtCustomersCount = useMemo(
    () => new Set(debtInvoices.map((i) => i.customerId)).size,
    [debtInvoices]
  );

  const openPayModal = (inv: Invoice) => {
    setPayingInvoice(inv);
    setPayLines([
      {
        id: `dl_${Date.now()}`,
        amountOriginal: String(Math.round(inv.debtVnd)),
        currencyCode: 'VND',
        exchangeRateToVnd: '1',
        paymentMethodId: activeMethods[0]?.id ?? 'pm_cash',
        paymentDate: getVietnamDateIso(),
        notes: 'Thu công nợ còn lại',
      },
    ]);
  };

  const payTotalVnd = useMemo(
    () =>
      payLines.reduce(
        (s, l) => s + convertToVnd(Number(l.amountOriginal) || 0, Number(l.exchangeRateToVnd) || 0),
        0
      ),
    [payLines]
  );

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !payingInvoice) return;
    if (payTotalVnd <= 0) {
      notify('error', 'Số tiền thanh toán phải lớn hơn 0');
      return;
    }
    if (payTotalVnd > payingInvoice.debtVnd && !hasPermission('canOverpayOrRefund')) {
      notify('error', 'Số tiền thanh toán vượt công nợ còn lại', `Công nợ hiện tại: ${formatVnd(payingInvoice.debtVnd)}`);
      return;
    }

    const lines: NewPaymentLineInput[] = [];
    for (const l of payLines) {
      const amt = Number(l.amountOriginal);
      const rate = Number(l.exchangeRateToVnd);
      const method = activeMethods.find((m) => m.id === l.paymentMethodId);
      if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0 || !method) {
        notify('error', 'Thông tin dòng thanh toán chưa hợp lệ');
        return;
      }
      lines.push({
        amountOriginal: amt,
        currencyCode: l.currencyCode,
        exchangeRateToVnd: rate,
        paymentMethodId: method.id,
        paymentMethodName: method.name,
        paymentDate: l.paymentDate || getVietnamDateIso(),
        notes: l.notes,
      });
    }

    setSubmitting(true);
    try {
      const baseCode = generateNextCode(
        'TT',
        payments.map((p) => p.code)
      );
      const baseNum = parseInt(baseCode.replace('TT-', ''), 10) || 1;
      await recordInvoicePayments({
        invoice: payingInvoice,
        lines,
        nextPaymentCodeFn: (offset) => `TT-${String(baseNum + offset).padStart(4, '0')}`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify(
        'success',
        `Đã thu công nợ cho hóa đơn ${payingInvoice.code}`,
        `Đã thu thêm ${formatVnd(payTotalVnd)}. Công nợ và trạng thái hóa đơn đã tự động cập nhật.`
      );
      setPayingInvoice(null);
    } catch {
      notify('error', 'Không thể ghi nhận thanh toán công nợ');
    } finally {
      setSubmitting(false);
    }
  };

  const viewingPayments = useMemo(
    () =>
      viewingInvoice
        ? payments.filter((p) => p.invoiceId === viewingInvoice.id).sort((a, b) => a.paidAtIso.localeCompare(b.paidAtIso))
        : [],
    [viewingInvoice, payments]
  );

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Tổng công nợ phải thu</p>
          <p className="text-2xl font-bold font-mono-num text-red-700 mt-1">{formatVnd(totalDebtVnd)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Số khách hàng còn nợ</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{uniqueDebtCustomersCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Số hóa đơn chưa thanh toán đủ</p>
          <p className="text-2xl font-bold font-mono-num text-amber-700 mt-1">{debtInvoices.length}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo mã KH, tên khách hàng, mã hóa đơn..."
          className="flex-1 max-w-md"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unpaid' | 'partial')}
          className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">Tất cả hóa đơn còn nợ</option>
          <option value="unpaid">Chưa thanh toán</option>
          <option value="partial">Thanh toán một phần</option>
        </select>
      </div>

      {/* Debt Table */}
      {debtInvoices.length === 0 ? (
        <EmptyState
          title="Không có công nợ khách hàng tồn đọng"
          description="Tất cả các hóa đơn dịch vụ hoàn thành đều đã được thanh toán đầy đủ."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Mã KH</th>
                  <th className="py-3 px-4">Tên khách hàng</th>
                  <th className="py-3 px-4">Mã hóa đơn</th>
                  <th className="py-3 px-4">Ngày dịch vụ</th>
                  <th className="py-3 px-4 text-right">Tổng tiền HĐ</th>
                  <th className="py-3 px-4 text-right">Đã trả</th>
                  <th className="py-3 px-4 text-right">Còn nợ</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {debtInvoices.map((inv) => {
                  const meta = INVOICE_STATUS_META[inv.paymentStatus];
                  return (
                    <tr key={inv.id} className="hover:bg-teal-50/30">
                      <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {inv.customerCode || '—'}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {inv.customerName}
                      </td>
                      <td className="py-3.5 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                        {inv.code}
                      </td>
                      <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {formatDateVn(inv.serviceDate)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-slate-900 whitespace-nowrap">
                        {formatVnd(inv.totalVnd)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-emerald-700 whitespace-nowrap">
                        {formatVnd(inv.netPaidVnd)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num font-bold text-red-600 whitespace-nowrap">
                        {formatVnd(inv.debtVnd)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lịch sử
                          </button>
                          {canRecordPay && (
                            <button
                              type="button"
                              onClick={() => openPayModal(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Thu tiếp
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payment History Modal */}
      <Modal
        open={Boolean(viewingInvoice)}
        onClose={() => setViewingInvoice(null)}
        title={viewingInvoice ? `Chi tiết công nợ – ${viewingInvoice.code}` : ''}
        subtitle={viewingInvoice ? `${viewingInvoice.customerName} · Còn nợ ${formatVnd(viewingInvoice.debtVnd)}` : ''}
        size="lg"
      >
        {viewingInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 bg-[#F8FAFA] border border-slate-200 rounded-lg p-3.5 text-xs">
              <div>
                <span className="text-slate-500 block">Tổng hóa đơn</span>
                <span className="font-mono-num font-bold text-slate-900 text-sm">{formatVnd(viewingInvoice.totalVnd)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Đã thanh toán</span>
                <span className="font-mono-num font-bold text-emerald-700 text-sm">{formatVnd(viewingInvoice.netPaidVnd)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Còn nợ</span>
                <span className="font-mono-num font-bold text-red-600 text-sm">{formatVnd(viewingInvoice.debtVnd)}</span>
              </div>
            </div>

            {viewingPayments.length === 0 ? (
              <p className="text-xs text-slate-500">Khách chưa thực hiện lần thanh toán nào cho hóa đơn này.</p>
            ) : (
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFA] border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3">Mã TT</th>
                      <th className="py-2 px-3">Ngày</th>
                      <th className="py-2 px-3">Phương thức</th>
                      <th className="py-2 px-3 text-right">Nguyên tệ</th>
                      <th className="py-2 px-3 text-right">Tỷ giá</th>
                      <th className="py-2 px-3 text-right">Quy đổi VND</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewingPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-mono-num">{p.code}</td>
                        <td className="py-2 px-3 font-mono-num">{formatDateVn(p.paymentDate)}</td>
                        <td className="py-2 px-3">{p.paymentMethodName}</td>
                        <td className="py-2 px-3 text-right font-mono-num">
                          {formatCurrencyAmount(p.amountOriginal, p.currencyCode)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num">{p.exchangeRateToVnd.toLocaleString('vi-VN')}</td>
                        <td className="py-2 px-3 text-right font-mono-num font-semibold text-emerald-700">
                          {formatVnd(p.amountVnd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Follow-up Debt Payment Modal */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => setPayingInvoice(null)}
        title={payingInvoice ? `Ghi nhận thanh toán công nợ – ${payingInvoice.code}` : ''}
        subtitle={payingInvoice ? `Khách hàng: ${payingInvoice.customerName} · Còn nợ: ${formatVnd(payingInvoice.debtVnd)}` : ''}
        size="xl"
      >
        {payingInvoice && (
          <form onSubmit={handlePaySubmit} className="space-y-4">
            <div className="space-y-2.5">
              {payLines.map((line, idx) => {
                const vnd = convertToVnd(Number(line.amountOriginal) || 0, Number(line.exchangeRateToVnd) || 0);
                return (
                  <div key={line.id} className="grid grid-cols-12 gap-2.5 items-end bg-[#F8FAFA] border border-slate-200 p-3 rounded-lg">
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-1">Số tiền trả</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={line.amountOriginal}
                        onChange={(e) =>
                          setPayLines((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, amountOriginal: e.target.value } : r))
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Tiền tệ</label>
                      <select
                        value={line.currencyCode}
                        onChange={(e) => {
                          const code = e.target.value;
                          setPayLines((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, currencyCode: code, exchangeRateToVnd: String(currentRatesMap[code] ?? 1) } : r
                            )
                          );
                        }}
                        className="w-full px-2 py-2 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        {activeCurrencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-6 sm:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Tỷ giá</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        disabled={line.currencyCode === 'VND'}
                        value={line.exchangeRateToVnd}
                        onChange={(e) =>
                          setPayLines((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, exchangeRateToVnd: e.target.value } : r))
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono-num bg-white disabled:bg-slate-100 border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-1">Phương thức</label>
                      <select
                        value={line.paymentMethodId}
                        onChange={(e) =>
                          setPayLines((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, paymentMethodId: e.target.value } : r))
                          )
                        }
                        className="w-full px-2 py-2 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        {activeMethods.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-12 sm:col-span-2 flex items-center justify-between sm:justify-end gap-1 pb-1.5">
                      <span className="font-mono-num text-xs font-bold text-teal-900">{formatVnd(vnd)}</span>
                      {payLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPayLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setPayLines((prev) => [
                  ...prev,
                  {
                    id: `dl_${Date.now()}`,
                    amountOriginal: String(Math.max(0, payingInvoice.debtVnd - payTotalVnd)),
                    currencyCode: 'VND',
                    exchangeRateToVnd: '1',
                    paymentMethodId: activeMethods[0]?.id ?? 'pm_cash',
                    paymentDate: getVietnamDateIso(),
                    notes: '',
                  },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm dòng thanh toán
            </button>

            <div className="bg-teal-50/50 border border-teal-200 rounded-lg p-3.5 flex flex-wrap justify-between gap-3 text-xs">
              <div>
                <span className="text-slate-600">Tổng thu đợt này: </span>
                <strong className="font-mono-num text-emerald-700">{formatVnd(payTotalVnd)}</strong>
              </div>
              <div>
                <span className="text-slate-600">Còn nợ sau thanh toán: </span>
                <strong className="font-mono-num text-slate-900">
                  {formatVnd(Math.max(0, payingInvoice.debtVnd - payTotalVnd))}
                </strong>
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                {submitting ? 'Đang lưu...' : 'Xác nhận thu công nợ'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
