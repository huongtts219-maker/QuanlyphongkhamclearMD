import React, { useMemo, useState } from 'react';
import { CreditCard, Eye, Lock, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import {
  INVOICE_STATUS_META,
  Invoice,
  InvoiceLineItem,
  InvoicePaymentStatus,
} from '../types';
import {
  completeAppointmentAndCreateInvoice,
  NewPaymentLineInput,
  recordInvoicePayments,
  recordInvoiceRefundOrAdjustment,
} from '../services/clinicDb';
import {
  convertToVnd,
  formatCurrencyAmount,
  formatDateTimeVn,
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

export const PaymentsPage: React.FC = () => {
  const {
    profile,
    isOwner,
    hasPermission,
    customers,
    services,
    invoices,
    payments,
    currencies,
    currentRatesMap,
    paymentMethods,
    notify,
    confirmAction,
  } = useClinic();

  const [subTab, setSubTab] = useState<'invoices' | 'history'>('invoices');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<InvoicePaymentStatus | 'all'>('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [currencyFilter, setCurrencyFilter] = useState('all');

  // Direct Invoice Modal (for walk-in completed service)
  const [newInvOpen, setNewInvOpen] = useState(false);
  const [newInvCustomerId, setNewInvCustomerId] = useState('');
  const [newInvDate, setNewInvDate] = useState(getVietnamDateIso());
  const [newInvDiscount, setNewInvDiscount] = useState('0');
  const [newInvNotes, setNewInvNotes] = useState('');
  const [newInvItems, setNewInvItems] = useState<InvoiceLineItem[]>([]);
  const [creatingInv, setCreatingInv] = useState(false);

  // Record Payment Modal (Multi-method + Multi-currency)
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payLines, setPayLines] = useState<DraftLine[]>([]);
  const [submittingPay, setSubmittingPay] = useState(false);

  // Detail & Payment History Modal
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);

  // Refund / Adjustment Modal
  const [adjustingInvoice, setAdjustingInvoice] = useState<Invoice | null>(null);
  const [adjustType, setAdjustType] = useState<'refund' | 'adjustment'>('refund');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustCurrency, setAdjustCurrency] = useState('VND');
  const [adjustRate, setAdjustRate] = useState('1');
  const [adjustMethodId, setAdjustMethodId] = useState('');
  const [adjustDate, setAdjustDate] = useState(getVietnamDateIso());
  const [adjustReason, setAdjustReason] = useState('');
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  const canComplete = hasPermission('canCompleteService');
  const canRecordPay = hasPermission('canRecordPayment');
  const canRefund = isOwner || hasPermission('canOverpayOrRefund');

  const activeCurrencies = useMemo(() => currencies.filter((c) => c.isActive), [currencies]);
  const activeMethods = useMemo(() => paymentMethods.filter((m) => m.isActive), [paymentMethods]);
  const activeServices = useMemo(() => services.filter((s) => s.isActive), [services]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices
      .filter((inv) => {
        if (statusFilter !== 'all' && inv.paymentStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          inv.code.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.customerCode ?? '').toLowerCase().includes(q) ||
          inv.items.some((i) => i.serviceName.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => `${b.serviceDate} ${b.code}`.localeCompare(`${a.serviceDate} ${a.code}`));
  }, [invoices, search, statusFilter]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments
      .filter((p) => {
        if (methodFilter !== 'all' && p.paymentMethodId !== methodFilter) return false;
        if (currencyFilter !== 'all' && p.currencyCode !== currencyFilter) return false;
        if (!q) return true;
        return (
          p.code.toLowerCase().includes(q) ||
          p.invoiceCode.toLowerCase().includes(q) ||
          p.customerName.toLowerCase().includes(q) ||
          p.paymentMethodName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.paidAtIso.localeCompare(a.paidAtIso));
  }, [payments, search, methodFilter, currencyFilter]);

  const openDirectInvoiceModal = () => {
    const firstSvc = activeServices[0];
    setNewInvCustomerId(customers[0]?.id ?? '');
    setNewInvDate(getVietnamDateIso());
    setNewInvDiscount('0');
    setNewInvNotes('');
    setNewInvItems(
      firstSvc
        ? [
            {
              serviceId: firstSvc.id,
              serviceName: firstSvc.name,
              unitPriceVnd: firstSvc.defaultPriceVnd,
              quantity: 1,
              lineTotalVnd: firstSvc.defaultPriceVnd,
            },
          ]
        : []
    );
    setNewInvOpen(true);
  };

  const handleCreateDirectInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cust = customers.find((c) => c.id === newInvCustomerId);
    if (!cust || newInvItems.length === 0) {
      notify('error', 'Vui lòng chọn khách hàng và ít nhất 1 dịch vụ đã hoàn thành');
      return;
    }
    setCreatingInv(true);
    try {
      const nextCode = generateNextCode(
        'HD',
        invoices.map((i) => i.code)
      );
      await completeAppointmentAndCreateInvoice({
        invoiceCode: nextCode,
        customerId: cust.id,
        customerCode: cust.code,
        customerName: cust.fullName,
        serviceDate: newInvDate,
        items: newInvItems,
        discountVnd: Math.max(0, Math.round(Number(newInvDiscount) || 0)),
        notes: newInvNotes,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify('success', `Đã lập hóa đơn ${nextCode}`, `Khách hàng: ${cust.fullName}`);
      setNewInvOpen(false);
    } catch {
      notify('error', 'Không thể tạo hóa đơn');
    } finally {
      setCreatingInv(false);
    }
  };

  const openPaymentModal = (inv: Invoice) => {
    setPayingInvoice(inv);
    setPayLines([
      {
        id: `pl_${Date.now()}`,
        amountOriginal: String(Math.max(0, inv.debtVnd)),
        currencyCode: 'VND',
        exchangeRateToVnd: '1',
        paymentMethodId: activeMethods[0]?.id ?? 'pm_cash',
        paymentDate: getVietnamDateIso(),
        notes: '',
      },
    ]);
  };

  const payLinesTotalVnd = useMemo(
    () =>
      payLines.reduce(
        (sum, l) => sum + convertToVnd(Number(l.amountOriginal) || 0, Number(l.exchangeRateToVnd) || 0),
        0
      ),
    [payLines]
  );

  const handleSubmitPayments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !payingInvoice) return;

    if (payLinesTotalVnd <= 0) {
      notify('error', 'Số tiền thanh toán phải lớn hơn 0');
      return;
    }

    const remainingDebt = Math.max(0, payingInvoice.debtVnd);
    if (payLinesTotalVnd > remainingDebt) {
      if (!canRefund) {
        notify(
          'error',
          'Vượt quá số tiền còn phải trả',
          `Hóa đơn còn nợ ${formatVnd(remainingDebt)}. Không cho phép thu vượt nếu chưa được cấp quyền xử lý ngoại lệ.`
        );
        return;
      }
      const ok = await confirmAction({
        title: 'Xác nhận thanh toán vượt số tiền còn nợ?',
        message: `Tổng thu đợt này (${formatVnd(payLinesTotalVnd)}) lớn hơn công nợ hiện tại (${formatVnd(remainingDebt)}). Bạn có chắc chắn muốn tiếp tục?`,
        confirmLabel: 'Xác nhận ngoại lệ',
      });
      if (!ok) return;
    }

    const formattedLines: NewPaymentLineInput[] = [];
    for (const l of payLines) {
      const amt = Number(l.amountOriginal);
      const rate = Number(l.exchangeRateToVnd);
      const method = activeMethods.find((m) => m.id === l.paymentMethodId);
      if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0 || !method) {
        notify('error', 'Thông tin dòng thanh toán không hợp lệ', 'Vui lòng kiểm tra số tiền, tỷ giá và phương thức.');
        return;
      }
      formattedLines.push({
        amountOriginal: amt,
        currencyCode: l.currencyCode,
        exchangeRateToVnd: rate,
        paymentMethodId: method.id,
        paymentMethodName: method.name,
        paymentDate: l.paymentDate || getVietnamDateIso(),
        notes: l.notes,
      });
    }

    setSubmittingPay(true);
    try {
      const baseCode = generateNextCode(
        'TT',
        payments.map((p) => p.code)
      );
      const baseNum = parseInt(baseCode.replace('TT-', ''), 10) || 1;
      await recordInvoicePayments({
        invoice: payingInvoice,
        lines: formattedLines,
        nextPaymentCodeFn: (offset) => `TT-${String(baseNum + offset).padStart(4, '0')}`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify(
        'success',
        `Đã ghi nhận thanh toán cho ${payingInvoice.code}`,
        `Tổng quy đổi: ${formatVnd(payLinesTotalVnd)} (${formattedLines.length} dòng thanh toán).`
      );
      setPayingInvoice(null);
    } catch {
      notify('error', 'Không thể lưu thanh toán', 'Vui lòng kiểm tra trạng thái hóa đơn và quyền tài khoản.');
    } finally {
      setSubmittingPay(false);
    }
  };

  const openAdjustModal = (inv: Invoice) => {
    setAdjustingInvoice(inv);
    setAdjustType('refund');
    setAdjustAmount(String(inv.netPaidVnd));
    setAdjustCurrency('VND');
    setAdjustRate('1');
    setAdjustMethodId(activeMethods[0]?.id ?? 'pm_cash');
    setAdjustDate(getVietnamDateIso());
    setAdjustReason('');
  };

  const handleSubmitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !adjustingInvoice) return;
    const amt = Number(adjustAmount);
    const rate = Number(adjustRate);
    const method = activeMethods.find((m) => m.id === adjustMethodId);
    if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0 || !method) {
      notify('error', 'Số tiền, tỷ giá hoặc phương thức chưa hợp lệ');
      return;
    }
    if (!adjustReason.trim()) {
      notify('error', 'Bắt buộc nhập lý do điều chỉnh / hoàn tiền');
      return;
    }

    const vndVal = convertToVnd(amt, rate);
    if (adjustType === 'refund' && vndVal > adjustingInvoice.netPaidVnd) {
      notify('error', 'Số tiền hoàn vượt quá số tiền thực tế khách đã trả');
      return;
    }

    const ok = await confirmAction({
      title: adjustType === 'refund' ? `Xác nhận hoàn tiền ${formatVnd(vndVal)}?` : `Xác nhận điều chỉnh +${formatVnd(vndVal)}?`,
      message: `Hóa đơn ${adjustingInvoice.code} (${adjustingInvoice.customerName}). Giao dịch gốc không bị xóa; hệ thống ghi nhận bút toán mới kèm lý do và nhật ký kiểm toán.`,
      confirmLabel: 'Xác nhận lưu bút toán',
      danger: adjustType === 'refund',
    });
    if (!ok) return;

    setSubmittingAdjust(true);
    try {
      const nextCode = generateNextCode(
        'TT',
        payments.map((p) => p.code)
      );
      await recordInvoiceRefundOrAdjustment({
        invoice: adjustingInvoice,
        type: adjustType,
        paymentCode: nextCode,
        amountOriginal: amt,
        currencyCode: adjustCurrency,
        exchangeRateToVnd: rate,
        paymentMethodId: method.id,
        paymentMethodName: method.name,
        paymentDate: adjustDate,
        reason: adjustReason,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify('success', 'Đã ghi nhận bút toán điều chỉnh / hoàn tiền', `${nextCode} · ${formatVnd(vndVal)}`);
      setAdjustingInvoice(null);
    } catch {
      notify('error', 'Không thể thực hiện điều chỉnh');
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const viewingInvoicePayments = useMemo(
    () =>
      viewingInvoice
        ? payments
            .filter((p) => p.invoiceId === viewingInvoice.id)
            .sort((a, b) => a.paidAtIso.localeCompare(b.paidAtIso))
        : [],
    [viewingInvoice, payments]
  );

  return (
    <div className="space-y-5">
      {/* Sub-tabs & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('invoices')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'invoices' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Danh sách hóa đơn ({invoices.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'history' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lịch sử thanh toán ({payments.length})
          </button>
        </div>

        {canComplete && (
          <button
            type="button"
            onClick={openDirectInvoiceModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Lập hóa đơn dịch vụ
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={
            subTab === 'invoices'
              ? 'Tìm theo mã hóa đơn, tên khách hàng, dịch vụ...'
              : 'Tìm theo mã TT, mã hóa đơn, khách hàng...'
          }
          className="flex-1 max-w-md"
        />
        {subTab === 'invoices' ? (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as InvoicePaymentStatus | 'all')}
            className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">Tất cả trạng thái thanh toán</option>
            <option value="unpaid">Chưa thanh toán</option>
            <option value="partial">Thanh toán một phần</option>
            <option value="paid">Đã thanh toán</option>
            <option value="refunded">Đã hoàn tiền</option>
          </select>
        ) : (
          <>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">Tất cả phương thức</option>
              {paymentMethods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">Tất cả tiền tệ</option>
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} – {c.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {/* Sub-tab 1: Invoices Table */}
      {subTab === 'invoices' && (
        filteredInvoices.length === 0 ? (
          <EmptyState
            title="Chưa có hóa đơn dịch vụ nào"
            description="Hóa đơn chỉ được tạo khi khách hàng đã hoàn thành dịch vụ (từ màn hình Lịch hẹn hoặc lập hóa đơn trực tiếp)."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Mã HĐ</th>
                    <th className="py-3 px-4">Ngày dịch vụ</th>
                    <th className="py-3 px-4">Khách hàng</th>
                    <th className="py-3 px-4">Dịch vụ đã thực hiện</th>
                    <th className="py-3 px-4 text-right">Tổng tiền</th>
                    <th className="py-3 px-4 text-right">Đã trả (VND)</th>
                    <th className="py-3 px-4 text-right">Còn nợ</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredInvoices.map((inv) => {
                    const meta = INVOICE_STATUS_META[inv.paymentStatus];
                    return (
                      <tr key={inv.id} className="hover:bg-teal-50/30 transition-colors">
                        <td className="py-3.5 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            {inv.isLocked && <Lock className="w-3 h-3 text-slate-400" />}
                            {inv.code}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                          {formatDateVn(inv.serviceDate)}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {inv.customerName}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                          {inv.items.map((i) => i.serviceName).join(', ')}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                          {formatVnd(inv.totalVnd)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-emerald-700 whitespace-nowrap">
                          {formatVnd(inv.netPaidVnd)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                          <span className={inv.debtVnd > 0 ? 'font-semibold text-red-600' : 'text-slate-400'}>
                            {formatVnd(inv.debtVnd)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {inv.debtVnd > 0 && inv.paymentStatus !== 'refunded' && canRecordPay && (
                              <button
                                type="button"
                                onClick={() => openPaymentModal(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md cursor-pointer"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                Thanh toán
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setViewingInvoice(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Chi tiết
                            </button>
                            {canRefund && inv.paidVnd > 0 && (
                              <button
                                type="button"
                                onClick={() => openAdjustModal(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-md cursor-pointer"
                                title="Hoàn tiền hoặc điều chỉnh có lý do"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Điều chỉnh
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
        )
      )}

      {/* Sub-tab 2: Immutable Payment History */}
      {subTab === 'history' && (
        filteredPayments.length === 0 ? (
          <EmptyState
            title="Chưa có giao dịch thanh toán nào"
            description="Lịch sử thanh toán lưu vĩnh viễn số tiền ngoại tệ, tỷ giá tại thời điểm giao dịch và giá trị quy đổi VND."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Mã TT</th>
                    <th className="py-3 px-4">Ngày / Giờ</th>
                    <th className="py-3 px-4">Hóa đơn</th>
                    <th className="py-3 px-4">Khách hàng</th>
                    <th className="py-3 px-4">Phương thức</th>
                    <th className="py-3 px-4 text-right">Thực trả (nguyên tệ)</th>
                    <th className="py-3 px-4 text-right">Tỷ giá áp dụng</th>
                    <th className="py-3 px-4 text-right">Quy đổi VND</th>
                    <th className="py-3 px-4">Người thu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-teal-50/30">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-slate-700 whitespace-nowrap">
                        {p.code}
                        {p.type === 'refund' && <span className="ml-1 text-red-600">(Hoàn)</span>}
                        {p.type === 'adjustment' && <span className="ml-1 text-amber-700">(ĐC)</span>}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        <div>{formatDateVn(p.paymentDate)}</div>
                        <div className="text-[11px] text-slate-400">{formatDateTimeVn(p.paidAtIso)}</div>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                        {p.invoiceCode}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{p.customerName}</td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        <div>{p.paymentMethodName}</div>
                        {p.adjustmentReason && (
                          <div className="text-amber-700 italic">Lý do: {p.adjustmentReason}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrencyAmount(p.amountOriginal, p.currencyCode)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-500 whitespace-nowrap">
                        {p.exchangeRateToVnd.toLocaleString('vi-VN')}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                          p.type === 'refund' ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {p.type === 'refund' ? '-' : ''}
                        {formatVnd(p.amountVnd)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{p.createdByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Multi-Method & Multi-Currency Payment Modal */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => setPayingInvoice(null)}
        title={payingInvoice ? `Ghi nhận thanh toán – ${payingInvoice.code}` : ''}
        subtitle={
          payingInvoice
            ? `Khách hàng: ${payingInvoice.customerName} · Còn nợ: ${formatVnd(payingInvoice.debtVnd)}`
            : ''
        }
        size="xl"
      >
        {payingInvoice && (
          <form onSubmit={handleSubmitPayments} className="space-y-4">
            <p className="text-xs text-slate-600">
              Một hóa đơn có thể thanh toán bằng nhiều phương thức và nhiều loại tiền tệ khác nhau. Mỗi dòng lưu vĩnh viễn tỷ giá quy đổi tại thời điểm thanh toán.
            </p>

            <div className="space-y-3">
              {payLines.map((line, idx) => {
                const vndConverted = convertToVnd(Number(line.amountOriginal) || 0, Number(line.exchangeRateToVnd) || 0);
                return (
                  <div key={line.id} className="p-3.5 bg-[#F8FAFA] border border-slate-200 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-teal-900">Dòng thanh toán #{idx + 1}</span>
                      {payLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPayLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Xóa dòng
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-3">
                        <label className="block text-xs text-slate-600 mb-1">Số tiền khách thực trả *</label>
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
                          className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-slate-600 mb-1">Tiền tệ *</label>
                        <select
                          value={line.currencyCode}
                          onChange={(e) => {
                            const code = e.target.value;
                            const rate = currentRatesMap[code] ?? 1;
                            setPayLines((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, currencyCode: code, exchangeRateToVnd: String(rate) } : r
                              )
                            );
                          }}
                          className="w-full px-2.5 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                        >
                          {activeCurrencies.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-xs text-slate-600 mb-1">Tỷ giá quy đổi VND *</label>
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
                          className="w-full px-3 py-2 text-sm font-mono-num bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-xs text-slate-600 mb-1">Phương thức thanh toán *</label>
                        <select
                          value={line.paymentMethodId}
                          onChange={(e) =>
                            setPayLines((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, paymentMethodId: e.target.value } : r))
                            )
                          }
                          className="w-full px-2.5 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                        >
                          {activeMethods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-xs text-slate-600 mb-1">Ngày thanh toán</label>
                        <input
                          type="date"
                          value={line.paymentDate}
                          onChange={(e) =>
                            setPayLines((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, paymentDate: e.target.value } : r))
                            )
                          }
                          className="w-full px-3 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <label className="block text-xs text-slate-600 mb-1">Ghi chú giao dịch</label>
                        <input
                          type="text"
                          value={line.notes}
                          onChange={(e) =>
                            setPayLines((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r))
                            )
                          }
                          placeholder="Mã tham chiếu ngân hàng / POS..."
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-3 flex flex-col justify-end text-right">
                        <span className="text-[11px] text-slate-500">Quy đổi sang VND</span>
                        <span className="font-mono-num text-sm font-bold text-teal-900">
                          {formatVnd(vndConverted)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                const remainingAfter = Math.max(0, payingInvoice.debtVnd - payLinesTotalVnd);
                setPayLines((prev) => [
                  ...prev,
                  {
                    id: `pl_${Date.now()}`,
                    amountOriginal: String(remainingAfter),
                    currencyCode: 'VND',
                    exchangeRateToVnd: '1',
                    paymentMethodId: activeMethods[1]?.id ?? activeMethods[0]?.id ?? 'pm_credit',
                    paymentDate: getVietnamDateIso(),
                    notes: '',
                  },
                ]);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm dòng thanh toán khác (kết hợp tiền mặt / thẻ / chuyển khoản / ngoại tệ)
            </button>

            <div className="bg-teal-50/50 border border-teal-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-slate-600">Công nợ hiện tại</p>
                <p className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                  {formatVnd(payingInvoice.debtVnd)}
                </p>
              </div>
              <div>
                <p className="text-slate-600">Tổng thu đợt này (quy đổi VND)</p>
                <p className="text-base font-bold font-mono-num text-emerald-700 mt-0.5">
                  {formatVnd(payLinesTotalVnd)}
                </p>
              </div>
              <div>
                <p className="text-slate-600">Công nợ còn lại sau thu</p>
                <p
                  className={`text-base font-bold font-mono-num mt-0.5 ${
                    payLinesTotalVnd > payingInvoice.debtVnd ? 'text-red-600' : 'text-teal-900'
                  }`}
                >
                  {payLinesTotalVnd > payingInvoice.debtVnd
                    ? `Vượt ${formatVnd(payLinesTotalVnd - payingInvoice.debtVnd)}`
                    : formatVnd(Math.max(0, payingInvoice.debtVnd - payLinesTotalVnd))}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submittingPay}
                className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                {submittingPay ? 'Đang lưu...' : 'Xác nhận ghi nhận thanh toán'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Invoice Detail Modal */}
      <Modal
        open={Boolean(viewingInvoice)}
        onClose={() => setViewingInvoice(null)}
        title={viewingInvoice ? `Chi tiết hóa đơn ${viewingInvoice.code}` : ''}
        subtitle={
          viewingInvoice
            ? `Khách hàng: ${viewingInvoice.customerName} · Ngày dịch vụ: ${formatDateVn(viewingInvoice.serviceDate)}`
            : ''
        }
        size="lg"
      >
        {viewingInvoice && (
          <div className="space-y-5">
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFA] border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Dịch vụ đã thực hiện</th>
                    <th className="py-2.5 px-3 text-right">Đơn giá thực tế</th>
                    <th className="py-2.5 px-3 text-right">SL</th>
                    <th className="py-2.5 px-3 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewingInvoice.items.map((item, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{item.serviceName}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{formatVnd(item.unitPriceVnd)}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{item.quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold">{formatVnd(item.lineTotalVnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-[#F8FAFA] border border-slate-200 rounded-lg p-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Tạm tính</span>
                <span className="font-mono-num">{formatVnd(viewingInvoice.subtotalVnd)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Giảm giá</span>
                <span className="font-mono-num">-{formatVnd(viewingInvoice.discountVnd)}</span>
              </div>
              <div className="flex justify-between font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                <span>Tổng phải thanh toán</span>
                <span className="font-mono-num">{formatVnd(viewingInvoice.totalVnd)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Đã thanh toán thực tế</span>
                <span className="font-mono-num font-semibold">{formatVnd(viewingInvoice.netPaidVnd)}</span>
              </div>
              <div className="flex justify-between text-red-600">
                <span>Số tiền còn nợ</span>
                <span className="font-mono-num font-bold">{formatVnd(viewingInvoice.debtVnd)}</span>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-2">
                Lịch sử thanh toán riêng của hóa đơn ({viewingInvoicePayments.length})
              </h4>
              {viewingInvoicePayments.length === 0 ? (
                <p className="text-xs text-slate-500">Chưa có giao dịch thanh toán nào.</p>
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
                        <th className="py-2 px-3 text-right">VND</th>
                        <th className="py-2 px-3">Người thực hiện</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewingInvoicePayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 px-3 font-mono-num">
                            {p.code}
                            {p.type === 'refund' && <span className="text-red-600 font-semibold"> (Hoàn)</span>}
                          </td>
                          <td className="py-2 px-3 font-mono-num">{formatDateVn(p.paymentDate)}</td>
                          <td className="py-2 px-3">
                            {p.paymentMethodName}
                            {p.adjustmentReason && <div className="text-amber-700">Lý do: {p.adjustmentReason}</div>}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {formatCurrencyAmount(p.amountOriginal, p.currencyCode)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">{p.exchangeRateToVnd.toLocaleString('vi-VN')}</td>
                          <td className={`py-2 px-3 text-right font-mono-num font-semibold ${p.type === 'refund' ? 'text-red-600' : 'text-emerald-700'}`}>
                            {p.type === 'refund' ? '-' : ''}
                            {formatVnd(p.amountVnd)}
                          </td>
                          <td className="py-2 px-3">{p.createdByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Refund / Adjustment Modal */}
      <Modal
        open={Boolean(adjustingInvoice)}
        onClose={() => setAdjustingInvoice(null)}
        title={adjustingInvoice ? `Điều chỉnh / Hoàn tiền – ${adjustingInvoice.code}` : ''}
        subtitle="Không xóa giao dịch gốc. Hệ thống tạo bút toán hoàn/điều chỉnh và lưu đầy đủ người thực hiện, thời gian, lý do."
      >
        {adjustingInvoice && (
          <form onSubmit={handleSubmitAdjust} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAdjustType('refund')}
                className={`py-2.5 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                  adjustType === 'refund'
                    ? 'bg-red-50 border-red-300 text-red-800'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Hoàn tiền cho khách
              </button>
              <button
                type="button"
                onClick={() => setAdjustType('adjustment')}
                className={`py-2.5 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                  adjustType === 'adjustment'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Điều chỉnh bổ sung thu
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số tiền *</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tiền tệ</label>
                <select
                  value={adjustCurrency}
                  onChange={(e) => {
                    const c = e.target.value;
                    setAdjustCurrency(c);
                    setAdjustRate(String(currentRatesMap[c] ?? 1));
                  }}
                  className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {activeCurrencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tỷ giá</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  disabled={adjustCurrency === 'VND'}
                  value={adjustRate}
                  onChange={(e) => setAdjustRate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phương thức</label>
                <select
                  value={adjustMethodId}
                  onChange={(e) => setAdjustMethodId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {activeMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ngày thực hiện</label>
                <input
                  type="date"
                  value={adjustDate}
                  onChange={(e) => setAdjustDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Lý do điều chỉnh / hoàn tiền *</label>
              <textarea
                rows={3}
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Ghi rõ lý do sai sót hoặc yêu cầu hoàn tiền của khách..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="p-3 bg-[#F8FAFA] border border-slate-200 rounded-lg text-xs flex justify-between">
              <span className="text-slate-600">Giá trị quy đổi VND:</span>
              <span className="font-mono-num font-bold text-slate-900">
                {formatVnd(convertToVnd(Number(adjustAmount) || 0, Number(adjustRate) || 0))}
              </span>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAdjustingInvoice(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submittingAdjust}
                className="px-4 py-2 text-sm font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
              >
                {submittingAdjust ? 'Đang lưu...' : 'Lưu bút toán'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Direct Invoice Creation Modal */}
      <Modal
        open={newInvOpen}
        onClose={() => setNewInvOpen(false)}
        title="Lập hóa đơn dịch vụ đã hoàn thành"
        subtitle="Dùng khi khách sử dụng dịch vụ trực tiếp không qua đặt lịch trước"
        size="lg"
      >
        <form onSubmit={handleCreateDirectInvoice} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Khách hàng *</label>
              <select
                required
                value={newInvCustomerId}
                onChange={(e) => setNewInvCustomerId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">-- Chọn khách hàng --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} – {c.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ngày thực hiện *</label>
              <input
                type="date"
                required
                value={newInvDate}
                onChange={(e) => setNewInvDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Dịch vụ thực hiện</span>
              <button
                type="button"
                onClick={() => {
                  const s = activeServices[0];
                  if (!s) return;
                  setNewInvItems((prev) => [
                    ...prev,
                    { serviceId: s.id, serviceName: s.name, unitPriceVnd: s.defaultPriceVnd, quantity: 1, lineTotalVnd: s.defaultPriceVnd },
                  ]);
                }}
                className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
              >
                + Thêm dịch vụ
              </button>
            </div>
            {newInvItems.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[#F8FAFA] p-2.5 rounded-lg border border-slate-200">
                <select
                  value={item.serviceId}
                  onChange={(e) => {
                    const s = services.find((x) => x.id === e.target.value);
                    if (!s) return;
                    setNewInvItems((prev) =>
                      prev.map((row, i) =>
                        i === idx
                          ? { ...row, serviceId: s.id, serviceName: s.name, unitPriceVnd: s.defaultPriceVnd, lineTotalVnd: s.defaultPriceVnd * row.quantity }
                          : row
                      )
                    );
                  }}
                  className="col-span-5 px-2 py-2 text-xs bg-white border border-slate-200 rounded-md"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={item.unitPriceVnd}
                  onChange={(e) => {
                    const p = Math.max(0, Math.round(Number(e.target.value) || 0));
                    setNewInvItems((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, unitPriceVnd: p, lineTotalVnd: p * row.quantity } : row))
                    );
                  }}
                  className="col-span-3 px-2 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-md"
                />
                <input
                  type="number"
                  min={1}
                  value={item.quantity}
                  onChange={(e) => {
                    const q = Math.max(1, Math.round(Number(e.target.value) || 1));
                    setNewInvItems((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, quantity: q, lineTotalVnd: row.unitPriceVnd * q } : row))
                    );
                  }}
                  className="col-span-2 px-2 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-md"
                />
                <div className="col-span-2 text-right font-mono-num text-xs font-semibold">
                  {formatVnd(item.lineTotalVnd)}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Giảm giá (VND)</label>
              <input
                type="number"
                min={0}
                step={50000}
                value={newInvDiscount}
                onChange={(e) => setNewInvDiscount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
              <input
                type="text"
                value={newInvNotes}
                onChange={(e) => setNewInvNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setNewInvOpen(false)}
              className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={creatingInv}
              className="px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {creatingInv ? 'Đang tạo...' : 'Lập hóa đơn'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
