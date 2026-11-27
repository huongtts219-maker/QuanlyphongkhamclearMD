import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  FlaskConical,
  Users,
} from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { APPOINTMENT_STATUS_META, NavTab } from '../types';
import {
  calculateFinancialSummary,
  DatePreset,
  formatDateVn,
  formatVnd,
  getPresetDateRange,
  getVietnamDateIso,
  isDateInRange,
} from '../utils/finance';
import { seedFiveTestScenarios } from '../services/clinicDb';
import { StatusLabel } from '../components/ui/CommonUI';

const PRESET_OPTIONS: { id: DatePreset; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: 'yesterday', label: 'Hôm qua' },
  { id: 'last7', label: '7 ngày gần nhất' },
  { id: 'this_month', label: 'Tháng này' },
  { id: 'last_month', label: 'Tháng trước' },
  { id: 'this_year', label: 'Năm nay' },
  { id: 'custom', label: 'Tùy chọn' },
];

export const DashboardPage: React.FC<{ onNavigate: (tab: NavTab) => void }> = ({ onNavigate }) => {
  const {
    profile,
    isOwner,
    hasPermission,
    customers,
    appointments,
    invoices,
    payments,
    expenses,
    notify,
    confirmAction,
  } = useClinic();

  const [preset, setPreset] = useState<DatePreset>('today');
  const [customStart, setCustomStart] = useState(getVietnamDateIso());
  const [customEnd, setCustomEnd] = useState(getVietnamDateIso());
  const [chartGranularity, setChartGranularity] = useState<'day' | 'month' | 'year'>('day');
  const [seeding, setSeeding] = useState(false);

  const canSeeFinance = isOwner || hasPermission('canViewReports');

  const dateRange = useMemo(() => {
    if (preset === 'custom') {
      return {
        start: customStart <= customEnd ? customStart : customEnd,
        end: customEnd >= customStart ? customEnd : customStart,
      };
    }
    return getPresetDateRange(preset);
  }, [preset, customStart, customEnd]);

  const hasTestScenarioData = useMemo(
    () => invoices.some((i) => i.serviceDate === '2026-12-01'),
    [invoices]
  );

  // Appointment metrics in selected period
  const periodAppointments = useMemo(
    () =>
      appointments.filter((a) => isDateInRange(a.appointmentDate, dateRange.start, dateRange.end)),
    [appointments, dateRange]
  );

  const todayIso = getVietnamDateIso();
  const todayAppointmentsCount = useMemo(
    () => appointments.filter((a) => a.appointmentDate === todayIso).length,
    [appointments, todayIso]
  );

  const apptStats = useMemo(() => {
    let confirmed = 0;
    let arrived = 0;
    let completed = 0;
    let cancelled = 0;
    for (const a of periodAppointments) {
      if (a.status === 'confirmed') confirmed += 1;
      else if (a.status === 'arrived') arrived += 1;
      else if (a.status === 'completed') completed += 1;
      else if (a.status === 'cancelled') cancelled += 1;
    }
    return {
      total: periodAppointments.length,
      confirmed,
      arrived,
      completed,
      cancelled,
    };
  }, [periodAppointments]);

  const finance = useMemo(
    () =>
      calculateFinancialSummary(invoices, payments, expenses, dateRange.start, dateRange.end),
    [invoices, payments, expenses, dateRange]
  );

  // Total all-time outstanding customer debt (useful alongside period debt)
  const totalOutstandingDebtVnd = useMemo(
    () =>
      invoices
        .filter((i) => !i.isDeleted && i.paymentStatus !== 'refunded' && i.debtVnd > 0)
        .reduce((s, i) => s + Math.round(i.debtVnd), 0),
    [invoices]
  );

  // Chart series aggregated by day, month, or year
  const chartData = useMemo(() => {
    const map = new Map<string, { bucket: string; doanhThu: number; thucThu: number; tongChi: number }>();

    const toKey = (iso: string) => {
      if (chartGranularity === 'year') return iso.slice(0, 4);
      if (chartGranularity === 'month') return `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
      return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
    };

    const sortKeyMap = new Map<string, string>();
    const ensure = (iso: string) => {
      const label = toKey(iso);
      const sortKey =
        chartGranularity === 'year'
          ? iso.slice(0, 4)
          : chartGranularity === 'month'
          ? iso.slice(0, 7)
          : iso;
      if (!map.has(label)) {
        map.set(label, { bucket: label, doanhThu: 0, thucThu: 0, tongChi: 0 });
        sortKeyMap.set(label, sortKey);
      }
      return map.get(label)!;
    };

    for (const inv of invoices) {
      if (inv.isDeleted || inv.paymentStatus === 'refunded') continue;
      if (chartGranularity === 'day' && !isDateInRange(inv.serviceDate, dateRange.start, dateRange.end)) {
        continue;
      }
      ensure(inv.serviceDate).doanhThu += Math.round(inv.totalVnd);
    }

    for (const pay of payments) {
      if (chartGranularity === 'day' && !isDateInRange(pay.paymentDate, dateRange.start, dateRange.end)) {
        continue;
      }
      const delta = pay.type === 'refund' ? -Math.round(pay.amountVnd) : Math.round(pay.amountVnd);
      ensure(pay.paymentDate).thucThu += delta;
    }

    for (const exp of expenses) {
      if (exp.isDeleted) continue;
      if (chartGranularity === 'day' && !isDateInRange(exp.entryDate, dateRange.start, dateRange.end)) {
        continue;
      }
      if (exp.entryType === 'expense') {
        ensure(exp.entryDate).tongChi += Math.round(exp.amountVnd);
      } else {
        ensure(exp.entryDate).thucThu += Math.round(exp.amountVnd);
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      (sortKeyMap.get(a.bucket) ?? '').localeCompare(sortKeyMap.get(b.bucket) ?? '')
    );
  }, [invoices, payments, expenses, dateRange, chartGranularity]);

  const handleLoadTestScenarios = async () => {
    if (!profile) return;
    const ok = await confirmAction({
      title: 'Nạp 5 tình huống dữ liệu mẫu kiểm thử (01/12/2026)?',
      message:
        'Hệ thống sẽ tạo 4 khách hàng quốc tế (Anna Smith, Kim Minji, Maria Rossi, John Lee), 4 lịch hẹn, 3 hóa đơn, 4 giao dịch đa tiền tệ (VND, USD, EUR) và 1 phiếu chi điện 1.200.000 VND vào ngày 01/12/2026 để bạn kiểm tra chính xác toàn bộ số liệu tài chính.',
      confirmLabel: 'Nạp dữ liệu kiểm thử',
    });
    if (!ok) return;

    setSeeding(true);
    try {
      const { createdCount } = await seedFiveTestScenarios(profile.uid, profile.displayName);
      setPreset('custom');
      setCustomStart('2026-12-01');
      setCustomEnd('2026-12-01');
      notify(
        'success',
        createdCount > 0 ? 'Đã nạp 5 tình huống kiểm thử' : 'Dữ liệu kiểm thử đã sẵn sàng',
        'Bộ lọc đã tự động chuyển sang ngày 01/12/2026 để bạn đối chiếu kết quả.'
      );
    } catch {
      notify('error', 'Không thể nạp dữ liệu kiểm thử', 'Vui lòng thử lại sau.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Date Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPreset(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                preset === opt.id
                  ? 'bg-teal-700 text-white'
                  : 'bg-[#F8FAFA] text-slate-700 hover:bg-teal-50 hover:text-teal-900 border border-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {hasTestScenarioData && (
            <button
              type="button"
              onClick={() => {
                setPreset('custom');
                setCustomStart('2026-12-01');
                setCustomEnd('2026-12-01');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer border ${
                preset === 'custom' && customStart === '2026-12-01' && customEnd === '2026-12-01'
                  ? 'bg-teal-900 text-white border-teal-900'
                  : 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100'
              }`}
            >
              Kiểm thử 01/12/2026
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
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num text-slate-800 focus:outline-none focus:border-teal-600"
              />
              <span className="text-slate-400">đến</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num text-slate-800 focus:outline-none focus:border-teal-600"
              />
            </>
          ) : (
            <span className="text-slate-500 font-mono-num">
              Kỳ xem: {formatDateVn(dateRange.start)} – {formatDateVn(dateRange.end)}
            </span>
          )}
        </div>
      </div>

      {/* Empty Clinic Onboarding Banner for Owner */}
      {isOwner && invoices.length === 0 && (
        <div className="bg-white border border-teal-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-teal-950">
              Chào mừng đến với CLEARMD MANAGEMENT
            </p>
            <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
              Cơ sở dữ liệu hiện đang sạch (không có dữ liệu giả). Bạn có thể bắt đầu tạo khách hàng thực tế ngay, hoặc nạp sẵn <strong>5 tình huống kiểm thử ngày 01/12/2026</strong> để đối chiếu ngay toàn bộ phép tính doanh thu, ngoại tệ, công nợ và thu chi.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={seeding}
              onClick={handleLoadTestScenarios}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-4 h-4" />
              {seeding ? 'Đang nạp...' : 'Nạp 5 tình huống kiểm thử (01/12/2026)'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              Đặt lịch hẹn mới
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Operations KPI Row */}
      <section>
        <h2 className="text-sm font-semibold text-slate-800 mb-3">Tình hình khách hàng & lịch hẹn</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3.5">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Tổng số khách hàng</p>
            <p className="text-2xl font-bold text-slate-900 font-mono-num mt-1.5">{customers.length}</p>
            <p className="text-xs text-slate-400 mt-1">Hồ sơ đang hoạt động</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Lịch hẹn trong kỳ</p>
            <p className="text-2xl font-bold text-teal-800 font-mono-num mt-1.5">{apptStats.total}</p>
            <p className="text-xs text-slate-400 mt-1">Hôm nay: {todayAppointmentsCount}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Khách đã xác nhận</p>
            <p className="text-2xl font-bold text-blue-700 font-mono-num mt-1.5">{apptStats.confirmed}</p>
            <p className="text-xs text-slate-400 mt-1">Trạng thái xanh dương</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Khách đã đến</p>
            <p className="text-2xl font-bold text-purple-700 font-mono-num mt-1.5">{apptStats.arrived}</p>
            <p className="text-xs text-slate-400 mt-1">Đang chờ / thực hiện</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Đã hoàn thành dịch vụ</p>
            <p className="text-2xl font-bold text-emerald-700 font-mono-num mt-1.5">{apptStats.completed}</p>
            <p className="text-xs text-slate-400 mt-1">Được ghi nhận doanh thu</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Khách hủy lịch</p>
            <p className="text-2xl font-bold text-red-600 font-mono-num mt-1.5">{apptStats.cancelled}</p>
            <p className="text-xs text-slate-400 mt-1">Không tính doanh thu</p>
          </div>
        </div>
      </section>

      {/* Financial KPI Row (Strictly distinguished metrics) */}
      {canSeeFinance && (
        <section>
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-800">
              Tổng hợp tài chính (hiển thị mặc định bằng VND)
            </h2>
            <p className="text-xs text-slate-500">
              Phân biệt rõ doanh thu dịch vụ hoàn thành, tiền thực thu và dòng tiền thực tế
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Tổng doanh thu dịch vụ hoàn thành</p>
              <p className="text-2xl font-bold text-slate-900 font-mono-num mt-1.5">
                {formatVnd(finance.completedServiceRevenueVnd)}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                Chỉ tính từ hóa đơn của dịch vụ đã hoàn thành (không cộng trùng thanh toán).
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Tổng tiền thực thu</p>
              <p className="text-2xl font-bold text-teal-800 font-mono-num mt-1.5">
                {formatVnd(finance.totalActualCollectedVnd)}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                Thu hóa đơn: {formatVnd(finance.invoicePaymentsNetVnd)}
                {finance.otherIncomeVnd > 0 ? ` · Thu khác: ${formatVnd(finance.otherIncomeVnd)}` : ''}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Tổng chi trong kỳ</p>
              <p className="text-2xl font-bold text-red-700 font-mono-num mt-1.5">
                {formatVnd(finance.totalExpensesVnd)}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                Tổng các khoản chi phí vận hành, vật tư, lương... đã ghi nhận.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Công nợ khách hàng (trong kỳ)</p>
              <p className="text-2xl font-bold text-amber-700 font-mono-num mt-1.5">
                {formatVnd(finance.customerDebtVnd)}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                Tổng công nợ lũy kế toàn hệ thống: <span className="font-mono-num font-medium text-slate-700">{formatVnd(totalOutstandingDebtVnd)}</span>
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Chênh lệch thu chi tiền thực tế</p>
              <p
                className={`text-2xl font-bold font-mono-num mt-1.5 ${
                  finance.cashflowDiffVnd >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatVnd(finance.cashflowDiffVnd)}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                = Tiền thực thu − Tổng chi (dòng tiền thực tế, chưa phải lợi nhuận kế toán chính thức).
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Lợi nhuận ước tính</p>
              <p
                className={`text-2xl font-bold font-mono-num mt-1.5 ${
                  finance.estimatedProfitVnd >= 0 ? 'text-teal-900' : 'text-red-700'
                }`}
              >
                {formatVnd(finance.estimatedProfitVnd)}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                = Doanh thu dịch vụ hoàn thành − Tổng chi phí đã ghi nhận.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Charts + Period Appointments */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {canSeeFinance && (
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Biểu đồ doanh thu & thu chi (VND)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  So sánh doanh thu dịch vụ, tiền thực thu và chi phí
                </p>
              </div>
              <div className="inline-flex items-center p-1 bg-[#F8FAFA] border border-slate-200 rounded-lg self-start">
                {(
                  [
                    ['day', 'Theo ngày'],
                    ['month', 'Theo tháng'],
                    ['year', 'Theo năm'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setChartGranularity(key)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      chartGranularity === key
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {chartData.length === 0 ? (
              <div className="h-72 flex flex-col items-center justify-center text-center text-slate-400 text-sm">
                <p>Chưa có phát sinh doanh thu hoặc thu chi trong khoảng thời gian này.</p>
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 10, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${(Number(v) / 1_000_000).toFixed(1)}tr`}
                    />
                    <Tooltip
                      formatter={(val) => formatVnd(Number(val ?? 0))}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="doanhThu" name="Doanh thu dịch vụ" fill="#0F766E" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="thucThu" name="Tiền thực thu" fill="#14B8A6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="tongChi" name="Tổng chi" fill="#DC2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}

        {/* Period Appointments List */}
        <div className={`${canSeeFinance ? 'xl:col-span-5' : 'xl:col-span-12'} bg-white border border-slate-200 rounded-xl p-5 flex flex-col`}>
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Lịch hẹn trong kỳ</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {formatDateVn(dateRange.start)} – {formatDateVn(dateRange.end)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              Mở lịch hẹn
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {periodAppointments.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
              <CalendarDays className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm text-slate-500">Không có lịch hẹn trong khoảng thời gian đã chọn.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 overflow-y-auto max-h-80">
              {[...periodAppointments]
                .sort((a, b) => `${a.appointmentDate} ${a.startTime}`.localeCompare(`${b.appointmentDate} ${b.startTime}`))
                .slice(0, 12)
                .map((a) => {
                  const meta = APPOINTMENT_STATUS_META[a.status];
                  return (
                    <div key={a.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {a.customerName}{' '}
                          <span className="font-normal text-xs text-slate-400 font-mono-num">
                            {a.code}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {formatDateVn(a.appointmentDate)} · <span className="font-mono-num">{a.startTime}–{a.endTime}</span> · {a.serviceName}
                        </p>
                      </div>
                      <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                    </div>
                  );
                })}
            </div>
          )}

          {/* Quick links */}
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-teal-700" />
              Khách hàng
            </button>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
              Hóa đơn & Thanh toán
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
