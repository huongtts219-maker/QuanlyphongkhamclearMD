import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import {
  Appointment,
  APPOINTMENT_STATUS_META,
  AppointmentStatus,
  InvoiceLineItem,
} from '../types';
import {
  completeAppointmentAndCreateInvoice,
  createAppointment,
  createCustomerAndAppointment,
  NewPaymentLineInput,
  updateAppointment,
  updateAppointmentStatus,
} from '../services/clinicDb';
import {
  addDaysIso,
  addMinutesToTime,
  convertToVnd,
  detectAppointmentConflicts,
  formatDateVn,
  formatVnd,
  generateNextCode,
  getVietnamDateIso,
  timeToMinutes,
} from '../utils/finance';
import { EmptyState, Modal, SearchInput, StatusLabel } from '../components/ui/CommonUI';

type CalendarViewMode = 'day' | 'week' | 'month';

const INTERNAL_SLOT_MINUTES = 30;

interface AppointmentFormState {
  customerName: string;
  customerPhone: string;
  serviceId: string;
  appointmentDate: string;
  startTime: string;
  providerName: string;
  estimatedPriceVnd: string;
  notes: string;
}

interface DraftPayLine {
  id: string;
  amountOriginal: string;
  currencyCode: string;
  exchangeRateToVnd: string;
  paymentMethodId: string;
  paymentDate: string;
  notes: string;
}

export const AppointmentsPage: React.FC = () => {
  const {
    profile,
    isOwner,
    hasPermission,
    customers,
    services,
    appointments,
    invoices,
    payments,
    currencies,
    currentRatesMap,
    paymentMethods,
    settings,
    notify,
    confirmAction,
  } = useClinic();

  const [viewMode, setViewMode] = useState<CalendarViewMode>('day');
  const [anchorDate, setAnchorDate] = useState<string>(getVietnamDateIso());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | 'all'>('all');
  const [serviceFilter, setServiceFilter] = useState('all');

  // Create/Edit Appointment Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [form, setForm] = useState<AppointmentFormState>({
    customerName: '',
    customerPhone: '',
    serviceId: '',
    appointmentDate: getVietnamDateIso(),
    startTime: '09:00',
    providerName: '',
    estimatedPriceVnd: '',
    notes: '',
  });
  const [overrideConflict, setOverrideConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  // Complete Service & Create Invoice Modal
  const [completingAppt, setCompletingAppt] = useState<Appointment | null>(null);
  const [completeItems, setCompleteItems] = useState<InvoiceLineItem[]>([]);
  const [completeDiscount, setCompleteDiscount] = useState('0');
  const [completeDate, setCompleteDate] = useState(getVietnamDateIso());
  const [completeNotes, setCompleteNotes] = useState('');
  const [recordPaymentNow, setRecordPaymentNow] = useState(false);
  const [draftPayments, setDraftPayments] = useState<DraftPayLine[]>([]);
  const [completing, setCompleting] = useState(false);

  const canCreate = hasPermission('canCreateAppointment');
  const canEdit = hasPermission('canEditAppointment');
  const canUpdateStatus = hasPermission('canUpdateAppointmentStatus');
  const canComplete = hasPermission('canCompleteService');
  const canOverrideConflict = hasPermission('canOverrideConflict');
  const canRecordPay = hasPermission('canRecordPayment');

  const activeServices = useMemo(() => services.filter((s) => s.isActive), [services]);
  const activeCurrencies = useMemo(() => currencies.filter((c) => c.isActive), [currencies]);
  const activeMethods = useMemo(() => paymentMethods.filter((m) => m.isActive), [paymentMethods]);
  const providersList = settings?.providers ?? ['BS. Nguyễn Minh Anh', 'BS. Trần Quốc Bảo', 'KTV. Lê Thu Thảo'];

  const hasTestDay = useMemo(
    () => appointments.some((a) => a.appointmentDate === '2026-12-01'),
    [appointments]
  );

  // Compute week days (Mon-Sun) and month grid
  const weekRange = useMemo(() => {
    const [y, m, d] = anchorDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay(); // 0=Sun
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const mon = addDaysIso(anchorDate, diffToMon);
    const days = Array.from({ length: 7 }, (_, i) => addDaysIso(mon, i));
    return { start: days[0], end: days[6], days };
  }, [anchorDate]);

  const monthRange = useMemo(() => {
    const [y, m] = anchorDate.split('-').map(Number);
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const leadingBlanks = firstDow === 0 ? 6 : firstDow - 1;
    const days = Array.from({ length: lastDay }, (_, i) => `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
    return { start, end, leadingBlanks, days, monthLabel: `Tháng ${String(m).padStart(2, '0')}/${y}` };
  }, [anchorDate]);

  const filteredAppointments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments
      .filter((a) => {
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        if (serviceFilter !== 'all' && a.serviceId !== serviceFilter) return false;
        if (q) {
          const hit =
            a.customerName.toLowerCase().includes(q) ||
            a.code.toLowerCase().includes(q) ||
            a.serviceName.toLowerCase().includes(q) ||
            a.providerName.toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (viewMode === 'day') return a.appointmentDate === anchorDate;
        if (viewMode === 'week') return a.appointmentDate >= weekRange.start && a.appointmentDate <= weekRange.end;
        return a.appointmentDate >= monthRange.start && a.appointmentDate <= monthRange.end;
      })
      .sort((a, b) => `${a.appointmentDate} ${a.startTime}`.localeCompare(`${b.appointmentDate} ${b.startTime}`));
  }, [appointments, search, statusFilter, serviceFilter, viewMode, anchorDate, weekRange, monthRange]);

  const shiftAnchor = (dir: -1 | 1) => {
    if (viewMode === 'day') {
      setAnchorDate(addDaysIso(anchorDate, dir));
    } else if (viewMode === 'week') {
      setAnchorDate(addDaysIso(anchorDate, dir * 7));
    } else {
      const [y, m] = anchorDate.split('-').map(Number);
      const next = new Date(Date.UTC(y, m - 1 + dir, 1));
      setAnchorDate(next.toISOString().slice(0, 10));
    }
  };

  const matchedCustomer = useMemo(() => {
    const clean = form.customerName.trim().toLowerCase();
    if (!clean) return null;
    return customers.find((c) => c.fullName.trim().toLowerCase() === clean) ?? null;
  }, [customers, form.customerName]);

  // Live conflict check in Create/Edit modal
  const conflictCheck = useMemo(() => {
    if (!formOpen || !form.providerName || !form.appointmentDate || !form.startTime) {
      return { hasConflict: false, customerConflicts: [], providerConflicts: [] };
    }
    const endTime = addMinutesToTime(form.startTime, INTERNAL_SLOT_MINUTES);
    return detectAppointmentConflicts(appointments, {
      id: editingAppt?.id,
      customerId: editingAppt?.customerId ?? matchedCustomer?.id ?? '__new_customer__',
      providerName: form.providerName,
      appointmentDate: form.appointmentDate,
      startTime: form.startTime,
      endTime,
    });
  }, [formOpen, form, appointments, editingAppt, matchedCustomer]);

  const openCreateModal = (presetDate?: string) => {
    const firstSvc = activeServices[0];
    setEditingAppt(null);
    setForm({
      customerName: '',
      customerPhone: '',
      serviceId: firstSvc?.id ?? '',
      appointmentDate: presetDate ?? anchorDate,
      startTime: '09:00',
      providerName: providersList[0] ?? 'BS. Nguyễn Minh Anh',
      estimatedPriceVnd: '',
      notes: '',
    });
    setOverrideConflict(false);
    setFormOpen(true);
  };

  const openEditModal = (appt: Appointment) => {
    setEditingAppt(appt);
    setForm({
      customerName: appt.customerName,
      customerPhone: '',
      serviceId: appt.serviceId,
      appointmentDate: appt.appointmentDate,
      startTime: appt.startTime,
      providerName: appt.providerName,
      estimatedPriceVnd: appt.estimatedPriceVnd > 0 ? String(appt.estimatedPriceVnd) : '',
      notes: appt.notes ?? '',
    });
    setOverrideConflict(false);
    setFormOpen(true);
  };

  const handleServiceSelect = (serviceId: string) => {
    setForm((prev) => ({
      ...prev,
      serviceId,
    }));
  };

  const handleSaveAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    const cleanCustomerName = form.customerName.trim();
    const svc = services.find((s) => s.id === form.serviceId);
    if (!cleanCustomerName || !svc) {
      notify('error', 'Thiếu thông tin bắt buộc', 'Vui lòng nhập tên khách hàng và chọn dịch vụ.');
      return;
    }

    const endTime = addMinutesToTime(form.startTime, INTERNAL_SLOT_MINUTES);
    if (timeToMinutes(endTime) <= timeToMinutes(form.startTime)) {
      notify('error', 'Giờ hẹn không hợp lệ');
      return;
    }

    if (conflictCheck.hasConflict) {
      if (!canOverrideConflict) {
        notify(
          'error',
          'Không thể đặt lịch do trùng thời gian',
          'Tài khoản của bạn chưa được cấp quyền xác nhận ngoại lệ trùng lịch. Vui lòng chọn giờ khác hoặc liên hệ Chủ phòng khám.'
        );
        return;
      }
      if (!overrideConflict) {
        notify('warning', 'Vui lòng xác nhận ngoại lệ trùng lịch', 'Đánh dấu ô xác nhận bên dưới nếu vẫn muốn đặt lịch này.');
        return;
      }
    }

    setSaving(true);
    try {
      const price = form.estimatedPriceVnd.trim() === '' ? 0 : Math.max(0, Math.round(Number(form.estimatedPriceVnd) || 0));
      if (editingAppt) {
        await updateAppointment(
          editingAppt.id,
          editingAppt.code,
          {
            customerName: cleanCustomerName,
            serviceId: svc.id,
            serviceName: svc.name,
            appointmentDate: form.appointmentDate,
            startTime: form.startTime,
            endTime,
            durationMinutes: INTERNAL_SLOT_MINUTES,
            providerName: form.providerName,
            estimatedPriceVnd: price,
            status: editingAppt.status,
            notes: form.notes,
            conflictOverridden: conflictCheck.hasConflict && overrideConflict,
          },
          profile.uid,
          profile.displayName
        );
        notify('success', 'Đã cập nhật lịch hẹn', `${editingAppt.code} – ${cleanCustomerName}`);
      } else {
        const nextCode = generateNextCode(
          'LH',
          appointments.map((a) => a.code)
        );
        if (matchedCustomer) {
          await createAppointment(
            {
              code: nextCode,
              customerId: matchedCustomer.id,
              customerCode: matchedCustomer.code,
              customerName: matchedCustomer.fullName,
              serviceId: svc.id,
              serviceName: svc.name,
              appointmentDate: form.appointmentDate,
              startTime: form.startTime,
              endTime,
              durationMinutes: INTERNAL_SLOT_MINUTES,
              providerName: form.providerName,
              estimatedPriceVnd: price,
              status: 'booked',
              notes: form.notes,
              invoiceId: '',
              conflictOverridden: conflictCheck.hasConflict && overrideConflict,
            },
            profile.uid,
            profile.displayName
          );
        } else {
          const nextCustCode = generateNextCode(
            'KH',
            customers.map((c) => c.code)
          );
          await createCustomerAndAppointment(
            {
              code: nextCustCode,
              fullName: cleanCustomerName,
              phone: form.customerPhone.trim(),
              nationality: 'Việt Nam',
            },
            {
              code: nextCode,
              serviceId: svc.id,
              serviceName: svc.name,
              appointmentDate: form.appointmentDate,
              startTime: form.startTime,
              endTime,
              durationMinutes: INTERNAL_SLOT_MINUTES,
              providerName: form.providerName,
              estimatedPriceVnd: price,
              status: 'booked',
              notes: form.notes,
              invoiceId: '',
              conflictOverridden: conflictCheck.hasConflict && overrideConflict,
            },
            profile.uid,
            profile.displayName
          );
        }
        notify('success', 'Đã tạo lịch hẹn mới', `${nextCode} – ${cleanCustomerName} (${formatDateVn(form.appointmentDate)} ${form.startTime})`);
      }
      setFormOpen(false);
    } catch {
      notify('error', 'Không thể lưu lịch hẹn', 'Vui lòng kiểm tra quyền hoặc thử lại.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (appt: Appointment, nextStatus: AppointmentStatus) => {
    if (!profile) return;
    if (nextStatus === appt.status) return;

    if (nextStatus === 'completed') {
      if (!canComplete) {
        notify('error', 'Không có quyền hoàn thành dịch vụ');
        return;
      }
      openCompleteModal(appt);
      return;
    }

    if (nextStatus === 'cancelled' || nextStatus === 'no_show') {
      const ok = await confirmAction({
        title: `Xác nhận đổi trạng thái sang "${APPOINTMENT_STATUS_META[nextStatus].label}"?`,
        message: `Lịch hẹn ${appt.code} của khách ${appt.customerName} sẽ không ghi nhận doanh thu và không tự động tạo hóa đơn/công nợ.`,
        confirmLabel: 'Xác nhận',
        danger: nextStatus === 'cancelled',
      });
      if (!ok) return;
    }

    try {
      await updateAppointmentStatus(appt.id, appt.code, nextStatus, profile.uid, profile.displayName);
      notify('success', 'Đã cập nhật trạng thái', `${appt.code} → ${APPOINTMENT_STATUS_META[nextStatus].label}`);
    } catch {
      notify('error', 'Không thể cập nhật trạng thái lịch hẹn');
    }
  };

  const openCompleteModal = (appt: Appointment) => {
    setCompletingAppt(appt);
    setCompleteItems([
      {
        serviceId: appt.serviceId,
        serviceName: appt.serviceName,
        unitPriceVnd: Math.round(appt.estimatedPriceVnd),
        quantity: 1,
        lineTotalVnd: Math.round(appt.estimatedPriceVnd),
      },
    ]);
    setCompleteDiscount('0');
    setCompleteDate(appt.appointmentDate);
    setCompleteNotes(appt.notes ?? '');
    setRecordPaymentNow(false);
    setDraftPayments([
      {
        id: 'line_1',
        amountOriginal: appt.estimatedPriceVnd > 0 ? String(Math.round(appt.estimatedPriceVnd)) : '',
        currencyCode: 'VND',
        exchangeRateToVnd: '1',
        paymentMethodId: activeMethods[0]?.id ?? 'pm_cash',
        paymentDate: appt.appointmentDate,
        notes: '',
      },
    ]);
  };

  const completeTotals = useMemo(() => {
    const subtotal = completeItems.reduce((s, i) => s + Math.round(i.lineTotalVnd), 0);
    const discount = Math.min(subtotal, Math.max(0, Math.round(Number(completeDiscount) || 0)));
    const total = subtotal - discount;
    const paid = recordPaymentNow
      ? draftPayments.reduce(
          (s, l) => s + convertToVnd(Number(l.amountOriginal) || 0, Number(l.exchangeRateToVnd) || 0),
          0
        )
      : 0;
    return { subtotal, discount, total, paid, debt: Math.max(0, total - paid), overpaid: paid > total };
  }, [completeItems, completeDiscount, recordPaymentNow, draftPayments]);

  const handleConfirmComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !completingAppt) return;
    if (completeItems.length === 0) {
      notify('error', 'Cần ít nhất một dịch vụ thực hiện');
      return;
    }

    const validPayLines: NewPaymentLineInput[] = [];
    if (recordPaymentNow) {
      if (!canRecordPay) {
        notify('error', 'Bạn không có quyền nhập thông tin thanh toán');
        return;
      }
      if (completeTotals.overpaid && !hasPermission('canOverpayOrRefund')) {
        notify('error', 'Số tiền thanh toán vượt tổng hóa đơn', 'Không cho phép thanh toán vượt số tiền phải trả nếu chưa có quyền xử lý ngoại lệ.');
        return;
      }
      for (const l of draftPayments) {
        const amt = Number(l.amountOriginal);
        const rate = Number(l.exchangeRateToVnd);
        const method = activeMethods.find((m) => m.id === l.paymentMethodId);
        if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0 || !method) {
          notify('error', 'Dòng thanh toán chưa hợp lệ', 'Vui lòng kiểm tra số tiền, tỷ giá và phương thức thanh toán.');
          return;
        }
        validPayLines.push({
          amountOriginal: amt,
          currencyCode: l.currencyCode,
          exchangeRateToVnd: rate,
          paymentMethodId: method.id,
          paymentMethodName: method.name,
          paymentDate: l.paymentDate || completeDate,
          notes: l.notes,
        });
      }
    }

    setCompleting(true);
    try {
      const nextInvCode = generateNextCode(
        'HD',
        invoices.map((i) => i.code)
      );
      const existingPayCodes = payments.map((p) => p.code);
      const basePayCode = generateNextCode('TT', existingPayCodes);
      const basePayNum = parseInt(basePayCode.replace('TT-', ''), 10) || 1;

      await completeAppointmentAndCreateInvoice({
        appointment: completingAppt,
        invoiceCode: nextInvCode,
        customerId: completingAppt.customerId,
        customerCode: completingAppt.customerCode,
        customerName: completingAppt.customerName,
        serviceDate: completeDate,
        items: completeItems,
        discountVnd: completeTotals.discount,
        notes: completeNotes,
        initialPayments: validPayLines,
        nextPaymentCodeFn: (offset) => `TT-${String(basePayNum + offset).padStart(4, '0')}`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });

      notify(
        'success',
        `Đã hoàn thành dịch vụ & lập hóa đơn ${nextInvCode}`,
        recordPaymentNow
          ? `Đã ghi nhận thanh toán ${formatVnd(completeTotals.paid)} · Còn nợ ${formatVnd(completeTotals.debt)}.`
          : `Hóa đơn ở trạng thái Chưa thanh toán (${formatVnd(completeTotals.total)}).`
      );
      setCompletingAppt(null);
    } catch {
      notify('error', 'Không thể hoàn thành dịch vụ', 'Vui lòng kiểm tra quyền và thử lại.');
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#F8FAFA] border border-slate-200 rounded-lg">
            {(
              [
                ['day', 'Theo ngày'],
                ['week', 'Theo tuần'],
                ['month', 'Theo tháng'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === mode ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftAnchor(-1)}
              className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 cursor-pointer"
              aria-label="Trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(getVietnamDateIso())}
              className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 whitespace-nowrap cursor-pointer"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => shiftAnchor(1)}
              className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 cursor-pointer"
              aria-label="Tiếp"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <input
            type="date"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            className="px-3 py-2 text-xs font-mono-num border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-600"
          />

          {hasTestDay && anchorDate !== '2026-12-01' && (
            <button
              type="button"
              onClick={() => {
                setViewMode('day');
                setAnchorDate('2026-12-01');
              }}
              className="px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              Xem mẫu 01/12/2026
            </button>
          )}
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Đặt lịch hẹn mới
          </button>
        )}
      </div>

      {/* Search + Filters + Color Legend */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm lịch hẹn theo tên khách hàng, mã lịch, bác sĩ..."
            className="flex-1 max-w-md"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AppointmentStatus | 'all')}
            className="px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">Tất cả trạng thái</option>
            {(Object.keys(APPOINTMENT_STATUS_META) as AppointmentStatus[]).map((st) => (
              <option key={st} value={st}>
                {APPOINTMENT_STATUS_META[st].label}
              </option>
            ))}
          </select>
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">Tất cả dịch vụ</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          {(Object.keys(APPOINTMENT_STATUS_META) as AppointmentStatus[]).map((st) => (
            <StatusLabel
              key={st}
              label={APPOINTMENT_STATUS_META[st].label}
              dotClass={APPOINTMENT_STATUS_META[st].dotClass}
              textClass={APPOINTMENT_STATUS_META[st].textClass}
            />
          ))}
        </div>
      </div>

      {/* View Content: Day Table, Week Columns, or Month Grid */}
      {viewMode === 'day' && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-slate-800">
            Lịch hẹn ngày {formatDateVn(anchorDate)} ({filteredAppointments.length} lịch)
          </p>
          {filteredAppointments.length === 0 ? (
            <EmptyState
              title={`Chưa có lịch hẹn ngày ${formatDateVn(anchorDate)}`}
              description="Đặt lịch hẹn mới cho khách hàng. Khi đặt lịch chưa cần nhập phương thức thanh toán."
              actionLabel={canCreate ? 'Đặt lịch hẹn cho ngày này' : undefined}
              onAction={canCreate ? () => openCreateModal(anchorDate) : undefined}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Mã LH</th>
                      <th className="py-3 px-4">Giờ hẹn</th>
                      <th className="py-3 px-4">Khách hàng</th>
                      <th className="py-3 px-4">Dịch vụ</th>
                      <th className="py-3 px-4">Bác sĩ / KTV</th>
                      <th className="py-3 px-4 text-right">Giá dịch vụ</th>
                      <th className="py-3 px-4">Trạng thái</th>
                      <th className="py-3 px-4 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredAppointments.map((a) => {
                      const meta = APPOINTMENT_STATUS_META[a.status];
                      const locked = a.status === 'completed' && !isOwner;
                      return (
                        <tr key={a.id} className={`transition-colors ${a.status === 'cancelled' ? 'bg-red-50/35' : 'hover:bg-teal-50/30'}`}>
                          <td className="py-3.5 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                            {a.code}
                          </td>
                          <td className="py-3.5 px-4 font-mono-num text-xs font-semibold text-slate-900 whitespace-nowrap">
                            {a.startTime}
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-semibold text-slate-900">{a.customerName}</p>
                            {a.notes && <p className="text-xs text-slate-500 truncate max-w-xs">{a.notes}</p>}
                          </td>
                          <td className="py-3.5 px-4 text-slate-800 whitespace-nowrap">{a.serviceName}</td>
                          <td className="py-3.5 px-4 text-slate-600 text-xs whitespace-nowrap">{a.providerName}</td>
                          <td className="py-3.5 px-4 text-right font-mono-num text-slate-900 whitespace-nowrap">
                            {a.estimatedPriceVnd > 0 ? formatVnd(a.estimatedPriceVnd) : <span className="text-xs text-slate-400 font-sans">Tự nhập</span>}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {canUpdateStatus && !locked ? (
                              <select
                                value={a.status}
                                onChange={(e) => handleQuickStatusChange(a, e.target.value as AppointmentStatus)}
                                className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer focus:outline-none ${meta.surfaceClass} ${meta.borderClass} ${meta.textClass}`}
                              >
                                <option value="booked">Đã đặt lịch</option>
                                <option value="confirmed">Đã xác nhận</option>
                                <option value="arrived">Đã đến</option>
                                <option value="completed" disabled={!canComplete}>
                                  Đã hoàn thành (Lập HĐ)
                                </option>
                                <option value="cancelled">Đã hủy</option>
                                <option value="no_show">Không đến</option>
                              </select>
                            ) : (
                              <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {a.status !== 'completed' && a.status !== 'cancelled' && a.status !== 'no_show' && canComplete && (
                                <button
                                  type="button"
                                  onClick={() => openCompleteModal(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Hoàn thành & Lập HĐ
                                </button>
                              )}
                              {canEdit && !locked && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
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
        </div>
      )}

      {viewMode === 'week' && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-slate-800">
            Lịch tuần: {formatDateVn(weekRange.start)} – {formatDateVn(weekRange.end)}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
            {weekRange.days.map((dayIso, idx) => {
              const dayNames = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];
              const dayAppts = filteredAppointments.filter((a) => a.appointmentDate === dayIso);
              const isToday = dayIso === getVietnamDateIso();
              return (
                <div
                  key={dayIso}
                  className={`bg-white border rounded-xl p-3 flex flex-col min-h-[220px] ${
                    isToday ? 'border-teal-600' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{dayNames[idx]}</p>
                      <p className="text-xs font-mono-num text-slate-500">{formatDateVn(dayIso)}</p>
                    </div>
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() => openCreateModal(dayIso)}
                        className="p-1 text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                        title="Đặt lịch ngày này"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-2 flex-1">
                    {dayAppts.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">Trống</p>
                    ) : (
                      dayAppts.map((a) => {
                        const meta = APPOINTMENT_STATUS_META[a.status];
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setAnchorDate(dayIso);
                              setViewMode('day');
                            }}
                            className={`w-full text-left p-2 rounded-lg border text-xs transition-colors cursor-pointer ${meta.surfaceClass} ${meta.borderClass}`}
                          >
                            <p className={`font-mono-num font-semibold ${meta.textClass}`}>
                              {a.startTime}
                            </p>
                            <p className="font-semibold text-slate-900 truncate mt-0.5">{a.customerName}</p>
                            <p className="text-slate-600 truncate">{a.serviceName}</p>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'month' && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-slate-800">{monthRange.monthLabel}</p>
          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-7 gap-2 mb-2 text-xs font-semibold text-slate-500 text-center">
                {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: monthRange.leadingBlanks }).map((_, i) => (
                  <div key={`blank_${i}`} className="min-h-[96px] bg-slate-50/60 rounded-lg" />
                ))}
                {monthRange.days.map((dayIso) => {
                  const dayAppts = filteredAppointments.filter((a) => a.appointmentDate === dayIso);
                  const dayNum = dayIso.slice(8, 10);
                  const isToday = dayIso === getVietnamDateIso();
                  return (
                    <div
                      key={dayIso}
                      onClick={() => {
                        setAnchorDate(dayIso);
                        setViewMode('day');
                      }}
                      className={`min-h-[96px] border rounded-lg p-2 cursor-pointer transition-colors hover:border-teal-500 ${
                        isToday ? 'border-teal-600 bg-teal-50/20' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className={`text-xs font-mono-num font-semibold ${isToday ? 'text-teal-800' : 'text-slate-700'}`}>
                          {dayNum}
                        </span>
                        {dayAppts.length > 0 && (
                          <span className="text-[11px] font-mono-num text-teal-700 font-semibold">
                            {dayAppts.length} lịch
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        {dayAppts.slice(0, 3).map((a) => {
                          const meta = APPOINTMENT_STATUS_META[a.status];
                          return (
                            <div
                              key={a.id}
                              className={`px-1.5 py-0.5 rounded text-[11px] truncate ${meta.surfaceClass} ${meta.textClass}`}
                            >
                              {a.startTime} {a.customerName}
                            </div>
                          );
                        })}
                        {dayAppts.length > 3 && (
                          <p className="text-[10px] text-slate-400">+{dayAppts.length - 3} lịch khác</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Appointment Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingAppt ? `Chỉnh sửa / Chuyển lịch hẹn (${editingAppt.code})` : 'Đặt lịch hẹn mới'}
        subtitle="Khi đặt lịch chưa cần nhập phương thức thanh toán. Hệ thống tự động kiểm tra trùng lịch."
        size="lg"
      >
        <form onSubmit={handleSaveAppointment} className="space-y-4">
          {conflictCheck.hasConflict && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-2">
              <div className="flex items-start gap-2.5 text-xs text-red-900">
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Cảnh báo trùng lịch hẹn! Hệ thống không tự động ghi đè lịch cũ.</p>
                  {conflictCheck.customerConflicts.length > 0 && (
                    <p className="mt-1">
                      <strong>Trùng khách hàng:</strong>{' '}
                      {conflictCheck.customerConflicts
                        .map((c) => `${c.code} (${c.startTime}–${c.endTime}, ${c.serviceName})`)
                        .join('; ')}
                    </p>
                  )}
                  {conflictCheck.providerConflicts.length > 0 && (
                    <p className="mt-1">
                      <strong>Trùng bác sĩ / KTV phụ trách:</strong>{' '}
                      {conflictCheck.providerConflicts
                        .map((c) => `${c.code} – ${c.customerName} (${c.startTime}–${c.endTime})`)
                        .join('; ')}
                    </p>
                  )}
                </div>
              </div>
              {canOverrideConflict ? (
                <label className="flex items-center gap-2 text-xs font-semibold text-red-950 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideConflict}
                    onChange={(e) => setOverrideConflict(e.target.checked)}
                    className="rounded border-red-400 text-red-700"
                  />
                  Xác nhận ngoại lệ trùng lịch (quyền quản trị / được cấp phép)
                </label>
              ) : (
                <p className="text-xs font-medium text-red-700 pt-1">
                  Tài khoản hiện tại không có quyền xác nhận ngoại lệ trùng lịch. Vui lòng chọn giờ hoặc bác sĩ khác.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Tên khách hàng *</label>
              <input
                type="text"
                list="existing-customers-list"
                required
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                placeholder="Nhập họ tên khách hàng..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
              <datalist id="existing-customers-list">
                {customers.map((c) => (
                  <option key={c.id} value={c.fullName} />
                ))}
              </datalist>
              {!editingAppt && form.customerName.trim().length > 0 && !matchedCustomer && (
                <p className="text-[11px] text-teal-700 mt-1">
                  Khách mới — hệ thống sẽ tự động tạo hồ sơ khách hàng khi lưu lịch hẹn.
                </p>
              )}
            </div>

            {!editingAppt && !matchedCustomer && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Số điện thoại (không bắt buộc)
                </label>
                <input
                  type="text"
                  value={form.customerPhone}
                  onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                  placeholder="VD: +84 901 234 567"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Dịch vụ *</label>
              <select
                required
                value={form.serviceId}
                onChange={(e) => handleServiceSelect(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">-- Chọn dịch vụ --</option>
                {activeServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Ngày hẹn *</label>
              <input
                type="date"
                required
                value={form.appointmentDate}
                onChange={(e) => setForm({ ...form, appointmentDate: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Giờ hẹn *</label>
              <input
                type="time"
                required
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Bác sĩ / Kỹ thuật viên phụ trách *</label>
              <input
                type="text"
                list="providers-list"
                required
                value={form.providerName}
                onChange={(e) => setForm({ ...form, providerName: e.target.value })}
                placeholder="Chọn hoặc nhập tên bác sĩ/KTV"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
              <datalist id="providers-list">
                {providersList.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Giá tiền (VND) – tự điền</label>
              <input
                type="number"
                min={0}
                step={50000}
                value={form.estimatedPriceVnd}
                onChange={(e) => setForm({ ...form, estimatedPriceVnd: e.target.value })}
                placeholder="Tự nhập giá tiền (để trống nếu nhập sau)"
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú lịch hẹn</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Yêu cầu đặc biệt của khách, phòng điều trị..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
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
              className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {saving ? 'Đang lưu...' : editingAppt ? 'Lưu thay đổi' : 'Xác nhận đặt lịch'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Complete Service & Create Invoice Modal */}
      <Modal
        open={Boolean(completingAppt)}
        onClose={() => setCompletingAppt(null)}
        title={completingAppt ? `Hoàn thành dịch vụ & Lập hóa đơn – ${completingAppt.customerName}` : ''}
        subtitle="Doanh thu dịch vụ được ghi nhận chính thức sau khi lập hóa đơn. Giá thực tế lưu độc lập với bảng giá."
        size="xl"
      >
        {completingAppt && (
          <form onSubmit={handleConfirmComplete} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Ngày thực hiện dịch vụ</label>
                <input
                  type="date"
                  required
                  value={completeDate}
                  onChange={(e) => setCompleteDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Giảm giá hóa đơn (VND)</label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={completeDiscount}
                  onChange={(e) => setCompleteDiscount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            {/* Service Lines */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-slate-900">Dịch vụ đã thực hiện</label>
                <button
                  type="button"
                  onClick={() => {
                    const svc = activeServices[0];
                    if (!svc) return;
                    setCompleteItems((prev) => [
                      ...prev,
                      {
                        serviceId: svc.id,
                        serviceName: svc.name,
                        unitPriceVnd: 0,
                        quantity: 1,
                        lineTotalVnd: 0,
                      },
                    ]);
                  }}
                  className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  + Thêm dịch vụ phát sinh
                </button>
              </div>
              <div className="space-y-2">
                {completeItems.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[#F8FAFA] p-2.5 rounded-lg border border-slate-200">
                    <div className="col-span-12 sm:col-span-5">
                      <select
                        value={item.serviceId}
                        onChange={(e) => {
                          const svc = services.find((s) => s.id === e.target.value);
                          if (!svc) return;
                          setCompleteItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    serviceId: svc.id,
                                    serviceName: svc.name,
                                  }
                                : row
                            )
                          );
                        }}
                        className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-5 sm:col-span-3">
                      <input
                        type="number"
                        min={0}
                        step={50000}
                        value={item.unitPriceVnd === 0 ? '' : item.unitPriceVnd}
                        onChange={(e) => {
                          const price = Math.max(0, Math.round(Number(e.target.value) || 0));
                          setCompleteItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, unitPriceVnd: price, lineTotalVnd: price * row.quantity } : row
                            )
                          );
                        }}
                        className="w-full px-2.5 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-md"
                        placeholder="Tự nhập giá VND"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={item.quantity}
                        onChange={(e) => {
                          const qty = Math.max(1, Math.round(Number(e.target.value) || 1));
                          setCompleteItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, quantity: qty, lineTotalVnd: row.unitPriceVnd * qty } : row
                            )
                          );
                        }}
                        className="w-full px-2.5 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2 flex items-center justify-end gap-1.5">
                      <span className="font-mono-num text-xs font-semibold text-slate-900">
                        {formatVnd(item.lineTotalVnd)}
                      </span>
                      {completeItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setCompleteItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Optional Immediate Multi-Method / Multi-Currency Payment */}
            {canRecordPay && (
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recordPaymentNow}
                    onChange={(e) => setRecordPaymentNow(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Ghi nhận thanh toán ngay bây giờ (hỗ trợ nhiều phương thức & ngoại tệ)
                </label>

                {recordPaymentNow && (
                  <div className="space-y-2.5">
                    {draftPayments.map((line, idx) => {
                      const vndVal = convertToVnd(Number(line.amountOriginal) || 0, Number(line.exchangeRateToVnd) || 0);
                      return (
                        <div key={line.id} className="grid grid-cols-12 gap-2 items-end bg-teal-50/40 border border-teal-100 p-3 rounded-lg">
                          <div className="col-span-6 sm:col-span-3">
                            <label className="block text-[11px] text-slate-500 mb-1">Số tiền khách trả</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={line.amountOriginal}
                              onChange={(e) =>
                                setDraftPayments((prev) =>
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
                                const rate = currentRatesMap[code] ?? 1;
                                setDraftPayments((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, currencyCode: code, exchangeRateToVnd: String(rate) } : r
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
                            <label className="block text-[11px] text-slate-500 mb-1">Tỷ giá → VND</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              disabled={line.currencyCode === 'VND'}
                              value={line.exchangeRateToVnd}
                              onChange={(e) =>
                                setDraftPayments((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, exchangeRateToVnd: e.target.value } : r))
                                )
                              }
                              className="w-full px-2.5 py-2 text-xs font-mono-num bg-white disabled:bg-slate-50 border border-slate-200 rounded-md"
                            />
                          </div>
                          <div className="col-span-6 sm:col-span-3">
                            <label className="block text-[11px] text-slate-500 mb-1">Phương thức</label>
                            <select
                              value={line.paymentMethodId}
                              onChange={(e) =>
                                setDraftPayments((prev) =>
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
                          <div className="col-span-12 sm:col-span-2 flex items-center justify-between sm:justify-end gap-1.5 pb-1.5">
                            <span className="font-mono-num text-xs font-semibold text-teal-900">
                              {formatVnd(vndVal)}
                            </span>
                            {draftPayments.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setDraftPayments((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() =>
                        setDraftPayments((prev) => [
                          ...prev,
                          {
                            id: `line_${Date.now()}`,
                            amountOriginal: String(Math.max(0, completeTotals.debt)),
                            currencyCode: 'VND',
                            exchangeRateToVnd: '1',
                            paymentMethodId: activeMethods[1]?.id ?? activeMethods[0]?.id ?? 'pm_credit',
                            paymentDate: completeDate,
                            notes: '',
                          },
                        ])
                      }
                      className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                    >
                      + Thêm dòng thanh toán (kết hợp phương thức / ngoại tệ khác)
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Totals Summary */}
            <div className="bg-[#F8FAFA] border border-slate-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <p className="text-slate-500">Tổng tiền sau giảm giá</p>
                <p className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                  {formatVnd(completeTotals.total)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Thanh toán ngay (VND)</p>
                <p className="text-base font-bold font-mono-num text-emerald-700 mt-0.5">
                  {formatVnd(completeTotals.paid)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Công nợ còn lại</p>
                <p className="text-base font-bold font-mono-num text-red-600 mt-0.5">
                  {formatVnd(completeTotals.debt)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Trạng thái hóa đơn</p>
                <p className="text-sm font-semibold text-teal-800 mt-1">
                  {completeTotals.paid === 0
                    ? 'Chưa thanh toán'
                    : completeTotals.debt === 0
                    ? 'Đã thanh toán'
                    : 'Thanh toán một phần'}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setCompletingAppt(null)}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={completing}
                className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                {completing ? 'Đang xử lý...' : 'Xác nhận hoàn thành & Lưu hóa đơn'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
