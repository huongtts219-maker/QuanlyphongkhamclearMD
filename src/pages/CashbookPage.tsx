import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { CashbookEntryType, ExpenseRecord } from '../types';
import { createExpenseEntry, updateExpenseEntry } from '../services/clinicDb';
import {
  calculateFinancialSummary,
  convertToVnd,
  DatePreset,
  formatCurrencyAmount,
  formatDateVn,
  formatVnd,
  generateNextCode,
  getPresetDateRange,
  getVietnamDateIso,
  isDateInRange,
} from '../utils/finance';
import { EmptyState, Modal, SearchInput } from '../components/ui/CommonUI';

interface ExpenseFormState {
  entryType: CashbookEntryType;
  entryDate: string;
  title: string;
  category: string;
  amountOriginal: string;
  currencyCode: string;
  exchangeRateToVnd: string;
  paymentMethodId: string;
  performedByName: string;
  notes: string;
  editReason: string;
}

export const CashbookPage: React.FC = () => {
  const {
    profile,
    isOwner,
    hasPermission,
    invoices,
    payments,
    expenses,
    currencies,
    currentRatesMap,
    paymentMethods,
    settings,
    notify,
  } = useClinic();

  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [customStart, setCustomStart] = useState(getVietnamDateIso());
  const [customEnd, setCustomEnd] = useState(getVietnamDateIso());
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | CashbookEntryType>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [form, setForm] = useState<ExpenseFormState>({
    entryType: 'expense',
    entryDate: getVietnamDateIso(),
    title: '',
    category: 'Chi phí vận hành',
    amountOriginal: '',
    currencyCode: 'VND',
    exchangeRateToVnd: '1',
    paymentMethodId: 'pm_cash',
    performedByName: profile?.displayName ?? '',
    notes: '',
    editReason: '',
  });
  const [saving, setSaving] = useState(false);

  const canManage = isOwner || hasPermission('canManageExpenses');
  const activeCurrencies = useMemo(() => currencies.filter((c) => c.isActive), [currencies]);
  const activeMethods = useMemo(() => paymentMethods.filter((m) => m.isActive), [paymentMethods]);
  const expenseCategories = settings?.expenseCategories ?? [
    'Tiền thuê mặt bằng',
    'Lương nhân viên',
    'Tiền điện',
    'Tiền nước',
    'Mua mỹ phẩm',
    'Mua vật tư y tế',
    'Chi phí quảng cáo',
    'Chi phí vận hành',
    'Chi phí khác',
  ];
  const otherIncomeCategories = settings?.otherIncomeCategories ?? [
    'Thu tiền đặt cọc',
    'Thu công nợ cũ',
    'Khoản thu khác',
  ];

  const dateRange = useMemo(() => {
    if (preset === 'custom') {
      return {
        start: customStart <= customEnd ? customStart : customEnd,
        end: customEnd >= customStart ? customEnd : customStart,
      };
    }
    return getPresetDateRange(preset);
  }, [preset, customStart, customEnd]);

  const finance = useMemo(
    () => calculateFinancialSummary(invoices, payments, expenses, dateRange.start, dateRange.end),
    [invoices, payments, expenses, dateRange]
  );

  const hasTestDay = useMemo(
    () => expenses.some((e) => e.entryDate === '2026-12-01'),
    [expenses]
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses
      .filter((e) => {
        if (!isDateInRange(e.entryDate, dateRange.start, dateRange.end)) return false;
        if (typeFilter !== 'all' && e.entryType !== typeFilter) return false;
        if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          e.code.toLowerCase().includes(q) ||
          e.title.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          e.performedByName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => `${b.entryDate} ${b.code}`.localeCompare(`${a.entryDate} ${a.code}`));
  }, [expenses, dateRange, typeFilter, categoryFilter, search]);

  const openCreateModal = (entryType: CashbookEntryType) => {
    setEditing(null);
    setForm({
      entryType,
      entryDate: getVietnamDateIso(),
      title: '',
      category: entryType === 'expense' ? expenseCategories[0] : otherIncomeCategories[0],
      amountOriginal: '',
      currencyCode: 'VND',
      exchangeRateToVnd: '1',
      paymentMethodId: activeMethods[0]?.id ?? 'pm_cash',
      performedByName: profile?.displayName ?? '',
      notes: '',
      editReason: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (entry: ExpenseRecord) => {
    setEditing(entry);
    setForm({
      entryType: entry.entryType,
      entryDate: entry.entryDate,
      title: entry.title,
      category: entry.category,
      amountOriginal: String(entry.amountOriginal),
      currencyCode: entry.currencyCode,
      exchangeRateToVnd: String(entry.exchangeRateToVnd),
      paymentMethodId: entry.paymentMethodId,
      performedByName: entry.performedByName,
      notes: entry.notes ?? '',
      editReason: '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canManage) return;

    const amt = Number(form.amountOriginal);
    const rate = Number(form.exchangeRateToVnd);
    const method = activeMethods.find((m) => m.id === form.paymentMethodId);
    if (!form.title.trim() || !Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0 || !method) {
      notify('error', 'Thông tin phiếu thu chi chưa hợp lệ', 'Vui lòng nhập nội dung, số tiền > 0, tỷ giá > 0 và phương thức.');
      return;
    }
    if (editing && !form.editReason.trim()) {
      notify('error', 'Vui lòng nhập lý do chỉnh sửa', 'Mọi thay đổi trên phiếu thu chi phải được lưu lịch sử.');
      return;
    }

    setSaving(true);
    try {
      const amountVnd = convertToVnd(amt, rate);
      if (editing) {
        await updateExpenseEntry(
          editing.id,
          editing.code,
          {
            entryDate: form.entryDate,
            title: form.title,
            category: form.category,
            amountOriginal: amt,
            currencyCode: form.currencyCode,
            exchangeRateToVnd: rate,
            paymentMethodId: method.id,
            paymentMethodName: method.name,
            performedByName: form.performedByName || profile.displayName,
            notes: form.notes,
          },
          form.editReason,
          profile.uid,
          profile.displayName
        );
        notify('success', `Đã cập nhật phiếu ${editing.code}`, 'Thay đổi đã được ghi nhận vào nhật ký kiểm toán.');
      } else {
        const prefix = form.entryType === 'expense' ? 'PC' : 'PT';
        const nextCode = generateNextCode(
          prefix,
          expenses.map((x) => x.code)
        );
        await createExpenseEntry(
          {
            code: nextCode,
            entryType: form.entryType,
            entryDate: form.entryDate,
            title: form.title,
            category: form.category,
            amountOriginal: amt,
            currencyCode: form.currencyCode,
            exchangeRateToVnd: rate,
            amountVnd,
            paymentMethodId: method.id,
            paymentMethodName: method.name,
            performedByName: form.performedByName || profile.displayName,
            notes: form.notes,
          },
          profile.uid,
          profile.displayName
        );
        notify(
          'success',
          `Đã lưu ${form.entryType === 'expense' ? 'phiếu chi' : 'phiếu thu khác'} ${nextCode}`,
          `${form.title} – ${formatVnd(amountVnd)}`
        );
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Không thể lưu phiếu thu chi');
    } finally {
      setSaving(false);
    }
  };

  const allCategories = [...new Set([...expenseCategories, ...otherIncomeCategories])];

  return (
    <div className="space-y-5">
      {/* Period Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['today', 'Hôm nay'],
              ['last7', '7 ngày'],
              ['this_month', 'Tháng này'],
              ['last_month', 'Tháng trước'],
              ['this_year', 'Năm nay'],
              ['custom', 'Tùy chọn'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPreset(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                preset === id
                  ? 'bg-teal-700 text-white'
                  : 'bg-[#F8FAFA] border border-slate-200 text-slate-700 hover:bg-teal-50'
              }`}
            >
              {label}
            </button>
          ))}
          {hasTestDay && (
            <button
              type="button"
              onClick={() => {
                setPreset('custom');
                setCustomStart('2026-12-01');
                setCustomEnd('2026-12-01');
              }}
              className="px-3 py-1.5 text-xs font-medium bg-teal-50 text-teal-800 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
            >
              Ngày kiểm thử 01/12/2026
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {preset === 'custom' ? (
            <>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num"
              />
              <span className="text-slate-400">đến</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num"
              />
            </>
          ) : (
            <span className="text-slate-500 font-mono-num">
              {formatDateVn(dateRange.start)} – {formatDateVn(dateRange.end)}
            </span>
          )}
        </div>
      </div>

      {/* 6 Distinguished Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Doanh thu dịch vụ hoàn thành</p>
          <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatVnd(finance.completedServiceRevenueVnd)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Tổng tiền thực thu (Hóa đơn + Thu khác)</p>
          <p className="text-xl font-bold font-mono-num text-teal-800 mt-1">
            {formatVnd(finance.totalActualCollectedVnd)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Thanh toán hóa đơn: {formatVnd(finance.invoicePaymentsNetVnd)} · Thu ngoài HĐ: {formatVnd(finance.otherIncomeVnd)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Tổng chi phí</p>
          <p className="text-xl font-bold font-mono-num text-red-700 mt-1">
            {formatVnd(finance.totalExpensesVnd)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Công nợ chưa thu (trong kỳ)</p>
          <p className="text-xl font-bold font-mono-num text-amber-700 mt-1">
            {formatVnd(finance.customerDebtVnd)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Chênh lệch thu chi thực tế (Thực thu − Tổng chi)</p>
          <p className={`text-xl font-bold font-mono-num mt-1 ${finance.cashflowDiffVnd >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatVnd(finance.cashflowDiffVnd)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Dòng tiền thực tế, chưa phải lợi nhuận kế toán chính thức</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Lợi nhuận ước tính (Doanh thu DV − Chi phí)</p>
          <p className={`text-xl font-bold font-mono-num mt-1 ${finance.estimatedProfitVnd >= 0 ? 'text-teal-900' : 'text-red-700'}`}>
            {formatVnd(finance.estimatedProfitVnd)}
          </p>
        </div>
      </div>

      {/* Action & Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo mã phiếu, nội dung, danh mục, người thực hiện..."
            className="flex-1 max-w-md"
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | CashbookEntryType)}
            className="px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">Tất cả phiếu thu chi</option>
            <option value="expense">Chỉ phiếu chi</option>
            <option value="other_income">Chỉ thu ngoài hóa đơn</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">Tất cả danh mục</option>
            {allCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {canManage && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openCreateModal('expense')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Thêm phiếu chi
            </button>
            <button
              type="button"
              onClick={() => openCreateModal('other_income')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Thu ngoài hóa đơn
            </button>
          </div>
        )}
      </div>

      {/* Cashbook Table */}
      {filteredEntries.length === 0 ? (
        <EmptyState
          title="Chưa có phiếu chi hoặc khoản thu ngoài hóa đơn trong kỳ này"
          description="Lưu ý: Tiền thanh toán dịch vụ đã được tự động tổng hợp từ phân hệ Thanh toán, không cần nhập trùng tại đây."
          actionLabel={canManage ? 'Tạo phiếu chi mới' : undefined}
          onAction={canManage ? () => openCreateModal('expense') : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Mã phiếu</th>
                  <th className="py-3 px-4">Ngày</th>
                  <th className="py-3 px-4">Loại</th>
                  <th className="py-3 px-4">Nội dung</th>
                  <th className="py-3 px-4">Danh mục</th>
                  <th className="py-3 px-4">Phương thức</th>
                  <th className="py-3 px-4 text-right">Nguyên tệ</th>
                  <th className="py-3 px-4 text-right">Quy đổi VND</th>
                  <th className="py-3 px-4">Người thực hiện</th>
                  {canManage && <th className="py-3 px-4 text-right">Sửa</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredEntries.map((item) => (
                  <tr key={item.id} className="hover:bg-teal-50/30">
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                      {formatDateVn(item.entryDate)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                      <span className={item.entryType === 'expense' ? 'text-red-700' : 'text-emerald-700'}>
                        {item.entryType === 'expense' ? 'Khoản chi' : 'Thu khác'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{item.title}</p>
                      {item.notes && <p className="text-xs text-slate-500">{item.notes}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{item.category}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{item.paymentMethodName}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-700 whitespace-nowrap">
                      {formatCurrencyAmount(item.amountOriginal, item.currencyCode)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                        item.entryType === 'expense' ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {item.entryType === 'expense' ? '-' : '+'}
                      {formatVnd(item.amountVnd)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{item.performedByName}</td>
                    {canManage && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Sửa
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Expense or Other Income Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? `Chỉnh sửa phiếu ${editing.code}`
            : form.entryType === 'expense'
            ? 'Thêm phiếu chi mới'
            : 'Thêm khoản thu ngoài hóa đơn'
        }
        subtitle={
          form.entryType === 'other_income'
            ? 'Lưu ý: KHÔNG nhập lại các khoản thu dịch vụ đã ghi nhận trên hóa đơn để tránh trùng số liệu.'
            : 'Phân loại rõ danh mục chi phí để báo cáo tài chính chính xác.'
        }
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ngày phát sinh *</label>
              <input
                type="date"
                required
                value={form.entryDate}
                onChange={(e) => setForm({ ...form, entryDate: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Danh mục *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {(form.entryType === 'expense' ? expenseCategories : otherIncomeCategories).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nội dung *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={form.entryType === 'expense' ? 'VD: Tiền điện phòng khám, Mua vật tư y tế...' : 'VD: Tiền đặt cọc lịch hẹn tuần sau...'}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Số tiền *</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={form.amountOriginal}
                onChange={(e) => setForm({ ...form, amountOriginal: e.target.value })}
                className="w-full px-3 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tiền tệ</label>
              <select
                value={form.currencyCode}
                onChange={(e) => {
                  const code = e.target.value;
                  setForm({
                    ...form,
                    currencyCode: code,
                    exchangeRateToVnd: String(currentRatesMap[code] ?? 1),
                  });
                }}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {activeCurrencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tỷ giá → VND</label>
              <input
                type="number"
                step="any"
                min="0"
                disabled={form.currencyCode === 'VND'}
                value={form.exchangeRateToVnd}
                onChange={(e) => setForm({ ...form, exchangeRateToVnd: e.target.value })}
                className="w-full px-3 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phương thức</label>
              <select
                value={form.paymentMethodId}
                onChange={(e) => setForm({ ...form, paymentMethodId: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {activeMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Người thực hiện *</label>
              <input
                type="text"
                required
                value={form.performedByName}
                onChange={(e) => setForm({ ...form, performedByName: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {editing && (
            <div>
              <label className="block text-xs font-medium text-amber-800 mb-1">Lý do chỉnh sửa (lưu lịch sử kiểm toán) *</label>
              <input
                type="text"
                required
                value={form.editReason}
                onChange={(e) => setForm({ ...form, editReason: e.target.value })}
                placeholder="Ghi rõ lý do điều chỉnh số tiền hoặc thông tin phiếu..."
                className="w-full px-3.5 py-2.5 text-sm border border-amber-300 bg-amber-50/40 rounded-lg"
              />
            </div>
          )}

          <div className="p-3 bg-[#F8FAFA] border border-slate-200 rounded-lg flex items-center justify-between text-xs">
            <span className="text-slate-600">Giá trị quy đổi VND:</span>
            <span className="font-mono-num text-sm font-bold text-slate-900">
              {formatVnd(convertToVnd(Number(form.amountOriginal) || 0, Number(form.exchangeRateToVnd) || 0))}
            </span>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Lưu phiếu'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
