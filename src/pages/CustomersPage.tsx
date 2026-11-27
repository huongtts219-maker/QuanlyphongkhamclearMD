import React, { useMemo, useState } from 'react';
import { AlertTriangle, Eye, Pencil, Plus } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { APPOINTMENT_STATUS_META, Customer, INVOICE_STATUS_META } from '../types';
import { createCustomer, updateCustomer } from '../services/clinicDb';
import {
  formatCurrencyAmount,
  formatDateTimeVn,
  formatDateVn,
  formatVnd,
  generateNextCode,
  normalizePhone,
} from '../utils/finance';
import { EmptyState, Modal, SearchInput, StatusLabel } from '../components/ui/CommonUI';

const COMMON_NATIONALITIES = [
  'Việt Nam',
  'Mỹ',
  'Hàn Quốc',
  'Nhật Bản',
  'Anh',
  'Úc',
  'Pháp',
  'Đức',
  'Ý',
  'Singapore',
  'Canada',
  'Trung Quốc',
  'Khác',
];

interface CustomerFormState {
  fullName: string;
  phone: string;
  whatsapp: string;
  email: string;
  nationality: string;
  dateOfBirth: string;
  address: string;
  notes: string;
}

const EMPTY_FORM: CustomerFormState = {
  fullName: '',
  phone: '',
  whatsapp: '',
  email: '',
  nationality: 'Mỹ',
  dateOfBirth: '',
  address: '',
  notes: '',
};

export const CustomersPage: React.FC = () => {
  const {
    profile,
    hasPermission,
    customers,
    appointments,
    invoices,
    payments,
    notify,
  } = useClinic();

  const [search, setSearch] = useState('');
  const [nationalityFilter, setNationalityFilter] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);

  const canAdd = hasPermission('canAddCustomer');
  const canEdit = hasPermission('canEditCustomer');

  const nationalities = useMemo(() => {
    const set = new Set<string>();
    customers.forEach((c) => {
      if (c.nationality) set.add(c.nationality);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [customers]);

  const customerFinanceMap = useMemo(() => {
    const map = new Map<string, { totalBilled: number; totalPaid: number; debt: number; visits: number }>();
    for (const inv of invoices) {
      if (inv.isDeleted || inv.paymentStatus === 'refunded') continue;
      const cur = map.get(inv.customerId) ?? { totalBilled: 0, totalPaid: 0, debt: 0, visits: 0 };
      cur.totalBilled += Math.round(inv.totalVnd);
      cur.totalPaid += Math.round(inv.netPaidVnd);
      cur.debt += Math.max(0, Math.round(inv.debtVnd));
      cur.visits += 1;
      map.set(inv.customerId, cur);
    }
    return map;
  }, [invoices]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qPhone = normalizePhone(q);
    return customers
      .filter((c) => {
        if (nationalityFilter !== 'all' && c.nationality !== nationalityFilter) return false;
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q) ||
          c.nationality.toLowerCase().includes(q) ||
          (qPhone.length >= 2 &&
            (normalizePhone(c.phone).includes(qPhone) || normalizePhone(c.whatsapp).includes(qPhone)))
        );
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [customers, search, nationalityFilter]);

  // Duplicate check before creating/updating
  const potentialDuplicates = useMemo(() => {
    const normPhone = normalizePhone(form.phone);
    const normWa = normalizePhone(form.whatsapp);
    const normEmail = form.email.trim().toLowerCase();
    const normName = form.fullName.trim().toLowerCase();

    if (!normPhone && !normWa && !normEmail && normName.length < 3) return [];

    return customers.filter((c) => {
      if (editingCustomer && c.id === editingCustomer.id) return false;
      const phoneMatch = normPhone.length >= 6 && normalizePhone(c.phone) === normPhone;
      const waMatch = normWa.length >= 6 && normalizePhone(c.whatsapp) === normWa;
      const emailMatch = normEmail.length >= 5 && (c.email ?? '').trim().toLowerCase() === normEmail;
      const nameMatch = normName.length >= 4 && c.fullName.trim().toLowerCase() === normName;
      return phoneMatch || waMatch || emailMatch || nameMatch;
    });
  }, [customers, form, editingCustomer]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setForm(EMPTY_FORM);
    setDuplicateAcknowledged(false);
    setFormOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setForm({
      fullName: customer.fullName,
      phone: customer.phone,
      whatsapp: customer.whatsapp ?? '',
      email: customer.email ?? '',
      nationality: customer.nationality,
      dateOfBirth: customer.dateOfBirth ?? '',
      address: customer.address ?? '',
      notes: customer.notes ?? '',
    });
    setDuplicateAcknowledged(false);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!form.fullName.trim()) {
      notify('error', 'Thiếu họ và tên', 'Vui lòng nhập họ và tên khách hàng.');
      return;
    }
    if (!form.phone.trim() && !form.whatsapp.trim() && !form.email.trim()) {
      notify('error', 'Thiếu thông tin liên hệ', 'Cần nhập ít nhất Số điện thoại, WhatsApp hoặc Email.');
      return;
    }
    if (!form.nationality.trim()) {
      notify('error', 'Thiếu quốc tịch', 'Vui lòng nhập quốc tịch khách hàng.');
      return;
    }
    if (potentialDuplicates.length > 0 && !duplicateAcknowledged) {
      notify(
        'warning',
        'Phát hiện hồ sơ có thể trùng khớp',
        'Vui lòng kiểm tra danh sách khách hàng trùng bên dưới hoặc đánh dấu xác nhận tạo mới.'
      );
      return;
    }

    setSaving(true);
    try {
      if (editingCustomer) {
        await updateCustomer(editingCustomer.id, editingCustomer.code, form, profile.uid, profile.displayName);
        notify('success', 'Đã cập nhật hồ sơ khách hàng', `${form.fullName} (${editingCustomer.code})`);
      } else {
        const nextCode = generateNextCode(
          'KH',
          customers.map((c) => c.code)
        );
        await createCustomer({ ...form, code: nextCode }, profile.uid, profile.displayName);
        notify('success', 'Đã thêm khách hàng mới', `${form.fullName} (${nextCode})`);
      }
      setFormOpen(false);
    } catch {
      notify('error', 'Không thể lưu hồ sơ khách hàng', 'Vui lòng kiểm tra quyền truy cập và thử lại.');
    } finally {
      setSaving(false);
    }
  };

  // Detail modal computed data
  const viewedDetail = useMemo(() => {
    if (!viewingCustomer) return null;
    const custAppts = appointments
      .filter((a) => a.customerId === viewingCustomer.id)
      .sort((a, b) => `${b.appointmentDate} ${b.startTime}`.localeCompare(`${a.appointmentDate} ${a.startTime}`));
    const custInvoices = invoices
      .filter((i) => i.customerId === viewingCustomer.id && !i.isDeleted)
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
    const custPayments = payments
      .filter((p) => p.customerId === viewingCustomer.id)
      .sort((a, b) => b.paidAtIso.localeCompare(a.paidAtIso));

    const totalServiceVnd = custInvoices
      .filter((i) => i.paymentStatus !== 'refunded')
      .reduce((s, i) => s + Math.round(i.totalVnd), 0);
    const totalPaidVnd = custInvoices.reduce((s, i) => s + Math.round(i.netPaidVnd), 0);
    const totalDebtVnd = custInvoices
      .filter((i) => i.paymentStatus !== 'refunded')
      .reduce((s, i) => s + Math.max(0, Math.round(i.debtVnd)), 0);

    return { custAppts, custInvoices, custPayments, totalServiceVnd, totalPaidVnd, totalDebtVnd };
  }, [viewingCustomer, appointments, invoices, payments]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 max-w-2xl">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo họ tên, SĐT, WhatsApp, email, mã KH..."
            className="flex-1"
          />
          <select
            value={nationalityFilter}
            onChange={(e) => setNationalityFilter(e.target.value)}
            className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-600"
          >
            <option value="all">Tất cả quốc tịch ({customers.length})</option>
            {nationalities.map((nat) => (
              <option key={nat} value={nat}>
                {nat}
              </option>
            ))}
          </select>
        </div>

        {canAdd && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm khách hàng
          </button>
        )}
      </div>

      {/* Customer Table */}
      {filteredCustomers.length === 0 ? (
        <EmptyState
          title="Chưa tìm thấy hồ sơ khách hàng"
          description="Thêm khách hàng quốc tế hoặc trong nước để đặt lịch hẹn, theo dõi liệu trình và công nợ."
          actionLabel={canAdd ? 'Thêm khách hàng đầu tiên' : undefined}
          onAction={canAdd ? openCreateModal : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Mã KH</th>
                  <th className="py-3 px-4">Họ và tên</th>
                  <th className="py-3 px-4">Quốc tịch</th>
                  <th className="py-3 px-4">Điện thoại / WhatsApp</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4 text-right">Tổng dịch vụ</th>
                  <th className="py-3 px-4 text-right">Còn nợ</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredCustomers.map((c) => {
                  const fin = customerFinanceMap.get(c.id);
                  return (
                    <tr key={c.id} className="hover:bg-teal-50/35 transition-colors">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                        {c.code}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setViewingCustomer(c)}
                          className="font-semibold text-slate-900 hover:text-teal-700 text-left cursor-pointer"
                        >
                          {c.fullName}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{c.nationality}</td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                        <div>{c.phone || '—'}</div>
                        {c.whatsapp && c.whatsapp !== c.phone && (
                          <div className="text-slate-400">WA: {c.whatsapp}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{c.email || '—'}</td>
                      <td className="py-3 px-4 text-right font-mono-num text-slate-900 whitespace-nowrap">
                        {formatVnd(fin?.totalBilled ?? 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num whitespace-nowrap">
                        <span className={(fin?.debt ?? 0) > 0 ? 'font-semibold text-red-600' : 'text-slate-400'}>
                          {formatVnd(fin?.debt ?? 0)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingCustomer(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Hồ sơ
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Sửa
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

      {/* Create / Edit Customer Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingCustomer ? `Sửa hồ sơ khách hàng (${editingCustomer.code})` : 'Thêm khách hàng mới'}
        subtitle="Hỗ trợ nhập tên quốc tế, số điện thoại quốc tế và WhatsApp"
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {potentialDuplicates.length > 0 && (
            <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900">
                  <p className="font-semibold">Cảnh báo: Phát hiện khách hàng có thông tin trùng khớp!</p>
                  <ul className="mt-1.5 space-y-1 list-disc list-inside">
                    {potentialDuplicates.map((dup) => (
                      <li key={dup.id}>
                        <strong>{dup.code}</strong> – {dup.fullName} ({dup.nationality}) · SĐT: {dup.phone || '—'} · Email: {dup.email || '—'}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-amber-950 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={duplicateAcknowledged}
                  onChange={(e) => setDuplicateAcknowledged(e.target.checked)}
                  className="rounded border-amber-400 text-teal-700 focus:ring-teal-600"
                />
                Tôi đã kiểm tra và xác nhận đây là khách hàng khác, vẫn muốn lưu hồ sơ này.
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Họ và tên *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => {
                  setForm({ ...form, fullName: e.target.value });
                  setDuplicateAcknowledged(false);
                }}
                placeholder="VD: Anna Smith, Kim Minji..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Quốc tịch *</label>
              <input
                type="text"
                list="nationality-suggestions"
                required
                value={form.nationality}
                onChange={(e) => setForm({ ...form, nationality: e.target.value })}
                placeholder="Mỹ, Hàn Quốc, Ý, Việt Nam..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
              <datalist id="nationality-suggestions">
                {COMMON_NATIONALITIES.map((nat) => (
                  <option key={nat} value={nat} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Số điện thoại (quốc tế) *</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => {
                  setForm({ ...form, phone: e.target.value });
                  setDuplicateAcknowledged(false);
                }}
                placeholder="VD: +1 415 555 0101 hoặc +84..."
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Số WhatsApp</label>
              <input
                type="text"
                value={form.whatsapp}
                onChange={(e) => {
                  setForm({ ...form, whatsapp: e.target.value });
                  setDuplicateAcknowledged(false);
                }}
                placeholder="VD: +82 10 5555 0202"
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  setDuplicateAcknowledged(false);
                }}
                placeholder="customer@email.com"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Ngày sinh (không bắt buộc)</label>
              <input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Địa chỉ (không bắt buộc)</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Địa chỉ lưu trú hoặc nơi ở hiện tại"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú da liễu / dị ứng / lưu ý</label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Tiền sử da, dị ứng hoạt chất, ngôn ngữ giao tiếp ưu tiên..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              {saving ? 'Đang lưu...' : editingCustomer ? 'Lưu thay đổi' : 'Tạo hồ sơ khách hàng'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Detail Profile Modal */}
      <Modal
        open={Boolean(viewingCustomer && viewedDetail)}
        onClose={() => setViewingCustomer(null)}
        title={viewingCustomer ? `${viewingCustomer.fullName} (${viewingCustomer.code})` : ''}
        subtitle={
          viewingCustomer
            ? `Quốc tịch: ${viewingCustomer.nationality} · Ngày tạo hồ sơ: ${formatDateTimeVn(viewingCustomer.createdAt)}`
            : ''
        }
        size="xl"
      >
        {viewingCustomer && viewedDetail && (
          <div className="space-y-6">
            {/* Personal info & summary KPIs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-5 border-b border-slate-100">
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-xs text-slate-400 block">Số điện thoại</span>
                  <span className="font-mono-num text-slate-900">{viewingCustomer.phone || '—'}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-400 block">WhatsApp</span>
                  <span className="font-mono-num text-slate-900">{viewingCustomer.whatsapp || '—'}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-400 block">Email</span>
                  <span className="text-slate-900">{viewingCustomer.email || '—'}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-400 block">Ngày sinh</span>
                  <span className="font-mono-num text-slate-900">
                    {viewingCustomer.dateOfBirth ? formatDateVn(viewingCustomer.dateOfBirth) : '—'}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-xs text-slate-400 block">Địa chỉ</span>
                  <span className="text-slate-800">{viewingCustomer.address || '—'}</span>
                </div>
                {viewingCustomer.notes && (
                  <div className="sm:col-span-2">
                    <span className="text-xs text-slate-400 block">Ghi chú</span>
                    <span className="text-slate-700">{viewingCustomer.notes}</span>
                  </div>
                )}
              </div>

              <div className="bg-[#F8FAFA] border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Tổng tiền dịch vụ</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatVnd(viewedDetail.totalServiceVnd)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Tổng đã thanh toán</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatVnd(viewedDetail.totalPaidVnd)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm pt-2 border-t border-slate-200">
                  <span className="font-medium text-slate-700">Số tiền còn nợ</span>
                  <span
                    className={`font-mono-num font-bold ${
                      viewedDetail.totalDebtVnd > 0 ? 'text-red-600' : 'text-slate-700'
                    }`}
                  >
                    {formatVnd(viewedDetail.totalDebtVnd)}
                  </span>
                </div>
              </div>
            </div>

            {/* Appointments History */}
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-2.5">
                Lịch hẹn đã đặt ({viewedDetail.custAppts.length})
              </h4>
              {viewedDetail.custAppts.length === 0 ? (
                <p className="text-xs text-slate-500">Chưa có lịch hẹn nào.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFA] border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3">Mã</th>
                        <th className="py-2.5 px-3">Ngày & Giờ</th>
                        <th className="py-2.5 px-3">Dịch vụ</th>
                        <th className="py-2.5 px-3">Phụ trách</th>
                        <th className="py-2.5 px-3">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewedDetail.custAppts.map((a) => {
                        const meta = APPOINTMENT_STATUS_META[a.status];
                        return (
                          <tr key={a.id}>
                            <td className="py-2 px-3 font-mono-num font-semibold text-teal-800">{a.code}</td>
                            <td className="py-2 px-3 font-mono-num">
                              {formatDateVn(a.appointmentDate)} · {a.startTime}–{a.endTime}
                            </td>
                            <td className="py-2 px-3 text-slate-900 font-medium">{a.serviceName}</td>
                            <td className="py-2 px-3 text-slate-600">{a.providerName}</td>
                            <td className="py-2 px-3">
                              <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Invoices / Service Usage History */}
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-2.5">
                Lịch sử sử dụng dịch vụ & Hóa đơn ({viewedDetail.custInvoices.length})
              </h4>
              {viewedDetail.custInvoices.length === 0 ? (
                <p className="text-xs text-slate-500">Chưa có hóa đơn dịch vụ hoàn thành.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFA] border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3">Mã HĐ</th>
                        <th className="py-2.5 px-3">Ngày dịch vụ</th>
                        <th className="py-2.5 px-3">Dịch vụ</th>
                        <th className="py-2.5 px-3 text-right">Tổng tiền</th>
                        <th className="py-2.5 px-3 text-right">Đã trả</th>
                        <th className="py-2.5 px-3 text-right">Còn nợ</th>
                        <th className="py-2.5 px-3">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewedDetail.custInvoices.map((inv) => {
                        const meta = INVOICE_STATUS_META[inv.paymentStatus];
                        return (
                          <tr key={inv.id}>
                            <td className="py-2 px-3 font-mono-num font-semibold text-teal-800">{inv.code}</td>
                            <td className="py-2 px-3 font-mono-num">{formatDateVn(inv.serviceDate)}</td>
                            <td className="py-2 px-3">{inv.items.map((i) => i.serviceName).join(', ')}</td>
                            <td className="py-2 px-3 text-right font-mono-num">{formatVnd(inv.totalVnd)}</td>
                            <td className="py-2 px-3 text-right font-mono-num text-emerald-700">{formatVnd(inv.netPaidVnd)}</td>
                            <td className="py-2 px-3 text-right font-mono-num text-red-600">{formatVnd(inv.debtVnd)}</td>
                            <td className="py-2 px-3">
                              <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Payment History */}
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-2.5">
                Lịch sử thanh toán ({viewedDetail.custPayments.length})
              </h4>
              {viewedDetail.custPayments.length === 0 ? (
                <p className="text-xs text-slate-500">Chưa có giao dịch thanh toán nào.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFA] border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3">Mã TT</th>
                        <th className="py-2.5 px-3">Hóa đơn</th>
                        <th className="py-2.5 px-3">Ngày</th>
                        <th className="py-2.5 px-3">Phương thức</th>
                        <th className="py-2.5 px-3 text-right">Số tiền gốc</th>
                        <th className="py-2.5 px-3 text-right">Tỷ giá</th>
                        <th className="py-2.5 px-3 text-right">Quy đổi VND</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewedDetail.custPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 px-3 font-mono-num">{p.code}</td>
                          <td className="py-2 px-3 font-mono-num text-teal-800">{p.invoiceCode}</td>
                          <td className="py-2 px-3 font-mono-num">{formatDateVn(p.paymentDate)}</td>
                          <td className="py-2 px-3">
                            {p.paymentMethodName}
                            {p.type === 'refund' && <span className="text-red-600 font-semibold"> (Hoàn tiền)</span>}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {formatCurrencyAmount(p.amountOriginal, p.currencyCode)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num text-slate-500">
                            {p.exchangeRateToVnd.toLocaleString('vi-VN')}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono-num font-semibold ${
                              p.type === 'refund' ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {p.type === 'refund' ? '-' : ''}
                            {formatVnd(p.amountVnd)}
                          </td>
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
    </div>
  );
};
