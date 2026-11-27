import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { INVOICE_STATUS_META } from '../types';
import {
  calculateFinancialSummary,
  DatePreset,
  formatCurrencyAmount,
  formatDateVn,
  formatVnd,
  getPresetDateRange,
  getVietnamDateIso,
  isDateInRange,
} from '../utils/finance';
import { exportToCsv, exportToExcel } from '../utils/export';
import { StatusLabel } from '../components/ui/CommonUI';

type ReportTab = 'revenue' | 'methods' | 'currencies' | 'cashflow' | 'debts';

function getIsoWeekLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `Tuần ${String(weekNo).padStart(2, '0')}/${dt.getUTCFullYear()}`;
}

export const ReportsPage: React.FC = () => {
  const { invoices, payments, expenses, paymentMethods, notify } = useClinic();
  const [tab, setTab] = useState<ReportTab>('revenue');
  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [customStart, setCustomStart] = useState(getVietnamDateIso());
  const [customEnd, setCustomEnd] = useState(getVietnamDateIso());
  const [groupBy, setGroupBy] = useState<'day' | 'week' | 'month' | 'year'>('day');

  const dateRange = useMemo(() => {
    if (preset === 'custom') {
      return {
        start: customStart <= customEnd ? customStart : customEnd,
        end: customEnd >= customStart ? customEnd : customStart,
      };
    }
    return getPresetDateRange(preset);
  }, [preset, customStart, customEnd]);

  const hasTestDay = useMemo(() => invoices.some((i) => i.serviceDate === '2026-12-01'), [invoices]);

  const finance = useMemo(
    () => calculateFinancialSummary(invoices, payments, expenses, dateRange.start, dateRange.end),
    [invoices, payments, expenses, dateRange]
  );

  const periodInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => !i.isDeleted && i.paymentStatus !== 'refunded' && isDateInRange(i.serviceDate, dateRange.start, dateRange.end)
      ),
    [invoices, dateRange]
  );

  const periodPayments = useMemo(
    () => payments.filter((p) => isDateInRange(p.paymentDate, dateRange.start, dateRange.end)),
    [payments, dateRange]
  );

  const periodExpenses = useMemo(
    () => expenses.filter((e) => !e.isDeleted && isDateInRange(e.entryDate, dateRange.start, dateRange.end)),
    [expenses, dateRange]
  );

  // 1. Revenue by Time Period
  const revenueByPeriod = useMemo(() => {
    const map = new Map<string, { label: string; sortKey: string; invoiceCount: number; revenueVnd: number; paidVnd: number; debtVnd: number }>();
    const bucketFor = (iso: string) => {
      if (groupBy === 'year') return { label: iso.slice(0, 4), sortKey: iso.slice(0, 4) };
      if (groupBy === 'month') return { label: `${iso.slice(5, 7)}/${iso.slice(0, 4)}`, sortKey: iso.slice(0, 7) };
      if (groupBy === 'week') return { label: getIsoWeekLabel(iso), sortKey: `${iso.slice(0, 4)}-${getIsoWeekLabel(iso)}` };
      return { label: formatDateVn(iso), sortKey: iso };
    };
    for (const inv of periodInvoices) {
      const b = bucketFor(inv.serviceDate);
      const cur = map.get(b.label) ?? { label: b.label, sortKey: b.sortKey, invoiceCount: 0, revenueVnd: 0, paidVnd: 0, debtVnd: 0 };
      cur.invoiceCount += 1;
      cur.revenueVnd += Math.round(inv.totalVnd);
      cur.paidVnd += Math.round(inv.netPaidVnd);
      cur.debtVnd += Math.max(0, Math.round(inv.debtVnd));
      map.set(b.label, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [periodInvoices, groupBy]);

  // Revenue by Service
  const revenueByService = useMemo(() => {
    const map = new Map<string, { serviceName: string; count: number; totalVnd: number }>();
    for (const inv of periodInvoices) {
      for (const item of inv.items) {
        const cur = map.get(item.serviceName) ?? { serviceName: item.serviceName, count: 0, totalVnd: 0 };
        cur.count += item.quantity;
        cur.totalVnd += Math.round(item.lineTotalVnd);
        map.set(item.serviceName, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalVnd - a.totalVnd);
  }, [periodInvoices]);

  // Revenue by Customer
  const revenueByCustomer = useMemo(() => {
    const map = new Map<string, { customerName: string; customerCode: string; visits: number; totalVnd: number; paidVnd: number; debtVnd: number }>();
    for (const inv of periodInvoices) {
      const cur = map.get(inv.customerId) ?? {
        customerName: inv.customerName,
        customerCode: inv.customerCode ?? '',
        visits: 0,
        totalVnd: 0,
        paidVnd: 0,
        debtVnd: 0,
      };
      cur.visits += 1;
      cur.totalVnd += Math.round(inv.totalVnd);
      cur.paidVnd += Math.round(inv.netPaidVnd);
      cur.debtVnd += Math.max(0, Math.round(inv.debtVnd));
      map.set(inv.customerId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalVnd - a.totalVnd);
  }, [periodInvoices]);

  // 2. Payment Methods Report
  const methodBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; count: number; totalVnd: number }>();
    for (const pm of paymentMethods) {
      map.set(pm.name, { name: pm.name, count: 0, totalVnd: 0 });
    }
    for (const p of periodPayments) {
      const cur = map.get(p.paymentMethodName) ?? { name: p.paymentMethodName, count: 0, totalVnd: 0 };
      cur.count += 1;
      cur.totalVnd += p.type === 'refund' ? -Math.round(p.amountVnd) : Math.round(p.amountVnd);
      map.set(p.paymentMethodName, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalVnd - a.totalVnd);
  }, [periodPayments, paymentMethods]);

  // 3. Foreign Currencies Report (NEVER sums different original currencies together!)
  const currencyBreakdown = useMemo(() => {
    const map = new Map<string, { currencyCode: string; count: number; totalOriginal: number; totalVnd: number }>();
    ['VND', 'USD', 'EUR', 'KRW'].forEach((c) => {
      map.set(c, { currencyCode: c, count: 0, totalOriginal: 0, totalVnd: 0 });
    });
    for (const p of periodPayments) {
      const cur = map.get(p.currencyCode) ?? { currencyCode: p.currencyCode, count: 0, totalOriginal: 0, totalVnd: 0 };
      const sign = p.type === 'refund' ? -1 : 1;
      cur.count += 1;
      cur.totalOriginal += sign * Number(p.amountOriginal);
      cur.totalVnd += sign * Math.round(p.amountVnd);
      map.set(p.currencyCode, cur);
    }
    return Array.from(map.values());
  }, [periodPayments]);

  // 4. Expenses by Category
  const expenseByCategory = useMemo(() => {
    const map = new Map<string, { category: string; count: number; totalVnd: number }>();
    for (const e of periodExpenses) {
      if (e.entryType !== 'expense') continue;
      const cur = map.get(e.category) ?? { category: e.category, count: 0, totalVnd: 0 };
      cur.count += 1;
      cur.totalVnd += Math.round(e.amountVnd);
      map.set(e.category, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalVnd - a.totalVnd);
  }, [periodExpenses]);

  // 5. Debt Report in period (plus option to see all-time)
  const periodDebtInvoices = useMemo(
    () => periodInvoices.filter((i) => i.debtVnd > 0).sort((a, b) => b.debtVnd - a.debtVnd),
    [periodInvoices]
  );

  const handleExportExcel = () => {
    exportToExcel('CLEARMD_BaoCaoTaiChinh', [
      {
        sheetName: 'TongHopTaiChinh',
        rows: [
          { 'Chỉ tiêu': 'Kỳ báo cáo', 'Giá trị': `${formatDateVn(dateRange.start)} - ${formatDateVn(dateRange.end)}` },
          { 'Chỉ tiêu': 'Doanh thu dịch vụ hoàn thành (VND)', 'Giá trị': finance.completedServiceRevenueVnd },
          { 'Chỉ tiêu': 'Tiền thực thu từ hóa đơn (VND)', 'Giá trị': finance.invoicePaymentsNetVnd },
          { 'Chỉ tiêu': 'Thu ngoài hóa đơn (VND)', 'Giá trị': finance.otherIncomeVnd },
          { 'Chỉ tiêu': 'Tổng tiền thực thu (VND)', 'Giá trị': finance.totalActualCollectedVnd },
          { 'Chỉ tiêu': 'Tổng chi phí (VND)', 'Giá trị': finance.totalExpensesVnd },
          { 'Chỉ tiêu': 'Công nợ khách hàng trong kỳ (VND)', 'Giá trị': finance.customerDebtVnd },
          { 'Chỉ tiêu': 'Chênh lệch thu chi thực tế (VND)', 'Giá trị': finance.cashflowDiffVnd },
          { 'Chỉ tiêu': 'Lợi nhuận ước tính (VND)', 'Giá trị': finance.estimatedProfitVnd },
        ],
      },
      {
        sheetName: 'DoanhThuDichVu',
        rows: revenueByService.map((s) => ({
          'Dịch vụ': s.serviceName,
          'Số lượt': s.count,
          'Doanh thu (VND)': s.totalVnd,
        })),
      },
      {
        sheetName: 'PhuongThucThanhToan',
        rows: methodBreakdown.map((m) => ({
          'Phương thức': m.name,
          'Số giao dịch': m.count,
          'Tổng tiền quy đổi (VND)': m.totalVnd,
        })),
      },
      {
        sheetName: 'NgoaiTe',
        rows: currencyBreakdown.map((c) => ({
          'Loại tiền tệ': c.currencyCode,
          'Số giao dịch': c.count,
          'Tổng nguyên tệ': c.totalOriginal,
          'Tổng quy đổi (VND)': c.totalVnd,
        })),
      },
      {
        sheetName: 'ChiPhiTheoDanhMuc',
        rows: expenseByCategory.map((e) => ({
          'Danh mục chi': e.category,
          'Số phiếu': e.count,
          'Tổng chi (VND)': e.totalVnd,
        })),
      },
      {
        sheetName: 'CongNoKhachHang',
        rows: periodDebtInvoices.map((i) => ({
          'Mã KH': i.customerCode ?? '',
          'Tên khách hàng': i.customerName,
          'Mã hóa đơn': i.code,
          'Ngày dịch vụ': formatDateVn(i.serviceDate),
          'Tổng hóa đơn (VND)': i.totalVnd,
          'Đã trả (VND)': i.netPaidVnd,
          'Còn nợ (VND)': i.debtVnd,
          'Trạng thái': INVOICE_STATUS_META[i.paymentStatus].label,
        })),
      },
    ]);
    notify('success', 'Đã xuất báo cáo Excel (.xlsx)', 'File gồm 6 sheet đầy đủ số liệu đã lọc.');
  };

  const handleExportCsv = () => {
    if (tab === 'methods') {
      exportToCsv(
        'CLEARMD_PhuongThucThanhToan',
        methodBreakdown.map((m) => ({
          'Phương thức': m.name,
          'Số giao dịch': m.count,
          'Tổng quy đổi VND': m.totalVnd,
        }))
      );
    } else if (tab === 'currencies') {
      exportToCsv(
        'CLEARMD_NgoaiTe',
        currencyBreakdown.map((c) => ({
          'Loại tiền tệ': c.currencyCode,
          'Số giao dịch': c.count,
          'Tổng nguyên tệ': c.totalOriginal,
          'Tổng quy đổi VND': c.totalVnd,
        }))
      );
    } else if (tab === 'cashflow') {
      exportToCsv(
        'CLEARMD_ThuChi',
        periodExpenses.map((e) => ({
          'Mã phiếu': e.code,
          'Ngày': formatDateVn(e.entryDate),
          'Loại': e.entryType === 'expense' ? 'Chi' : 'Thu khác',
          'Nội dung': e.title,
          'Danh mục': e.category,
          'Số tiền nguyên tệ': e.amountOriginal,
          'Tiền tệ': e.currencyCode,
          'Quy đổi VND': e.amountVnd,
        }))
      );
    } else if (tab === 'debts') {
      exportToCsv(
        'CLEARMD_CongNo',
        periodDebtInvoices.map((i) => ({
          'Mã KH': i.customerCode ?? '',
          'Khách hàng': i.customerName,
          'Mã hóa đơn': i.code,
          'Ngày dịch vụ': formatDateVn(i.serviceDate),
          'Tổng hóa đơn VND': i.totalVnd,
          'Đã trả VND': i.netPaidVnd,
          'Còn nợ VND': i.debtVnd,
        }))
      );
    } else {
      exportToCsv(
        'CLEARMD_DoanhThu',
        periodInvoices.map((i) => ({
          'Mã hóa đơn': i.code,
          'Ngày dịch vụ': formatDateVn(i.serviceDate),
          'Khách hàng': i.customerName,
          'Dịch vụ': i.items.map((x) => x.serviceName).join('; '),
          'Doanh thu VND': i.totalVnd,
          'Đã thanh toán VND': i.netPaidVnd,
          'Còn nợ VND': i.debtVnd,
        }))
      );
    }
    notify('success', 'Đã xuất file CSV');
  };

  return (
    <div className="space-y-5">
      {/* Date Filter + Export Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 no-print">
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
              className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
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
              Đối chiếu 01/12/2026
            </button>
          )}
          {preset === 'custom' && (
            <div className="inline-flex items-center gap-1.5 ml-1">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded-lg"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-2 text-xs font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Xuất Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Xuất CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            In báo cáo
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">Báo cáo tổng hợp tài chính – CLEARMD MANAGEMENT</h2>
            <p className="text-xs text-slate-500 font-mono-num mt-0.5">
              Kỳ báo cáo: {formatDateVn(dateRange.start)} đến {formatDateVn(dateRange.end)}
            </p>
          </div>
          <span className="text-xs text-slate-500">Đơn vị quy đổi chuẩn: VND</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-4 text-xs">
          <div>
            <p className="text-slate-500">Doanh thu DV hoàn thành</p>
            <p className="text-base font-bold font-mono-num text-slate-900 mt-1">{formatVnd(finance.completedServiceRevenueVnd)}</p>
          </div>
          <div>
            <p className="text-slate-500">Tiền thực thu</p>
            <p className="text-base font-bold font-mono-num text-teal-800 mt-1">{formatVnd(finance.totalActualCollectedVnd)}</p>
          </div>
          <div>
            <p className="text-slate-500">Tổng chi</p>
            <p className="text-base font-bold font-mono-num text-red-700 mt-1">{formatVnd(finance.totalExpensesVnd)}</p>
          </div>
          <div>
            <p className="text-slate-500">Công nợ khách hàng</p>
            <p className="text-base font-bold font-mono-num text-amber-700 mt-1">{formatVnd(finance.customerDebtVnd)}</p>
          </div>
          <div>
            <p className="text-slate-500">Chênh lệch thu chi thực tế</p>
            <p className="text-base font-bold font-mono-num text-emerald-700 mt-1">{formatVnd(finance.cashflowDiffVnd)}</p>
          </div>
          <div>
            <p className="text-slate-500">Lợi nhuận ước tính</p>
            <p className="text-base font-bold font-mono-num text-teal-950 mt-1">{formatVnd(finance.estimatedProfitVnd)}</p>
          </div>
        </div>
      </div>

      {/* Report Sub-tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg no-print">
        {(
          [
            ['revenue', 'Báo cáo doanh thu'],
            ['methods', 'Phương thức thanh toán'],
            ['currencies', 'Báo cáo ngoại tệ'],
            ['cashflow', 'Báo cáo thu chi'],
            ['debts', 'Báo cáo công nợ'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === id ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Revenue */}
      {tab === 'revenue' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Doanh thu theo thời gian</h3>
              <div className="inline-flex items-center gap-1 p-1 bg-[#F8FAFA] border border-slate-200 rounded-lg no-print">
                {(
                  [
                    ['day', 'Theo ngày'],
                    ['week', 'Theo tuần'],
                    ['month', 'Theo tháng'],
                    ['year', 'Theo năm'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setGroupBy(k)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      groupBy === k ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs text-slate-600">
                    <th className="py-2.5 px-4">Kỳ thời gian</th>
                    <th className="py-2.5 px-4 text-right">Số hóa đơn</th>
                    <th className="py-2.5 px-4 text-right">Doanh thu dịch vụ</th>
                    <th className="py-2.5 px-4 text-right">Đã thu (theo HĐ)</th>
                    <th className="py-2.5 px-4 text-right">Còn nợ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {revenueByPeriod.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                        Chưa có doanh thu trong kỳ đã chọn.
                      </td>
                    </tr>
                  ) : (
                    revenueByPeriod.map((r) => (
                      <tr key={r.label}>
                        <td className="py-2.5 px-4 font-mono-num font-medium text-slate-900">{r.label}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num">{r.invoiceCount}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{formatVnd(r.revenueVnd)}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-emerald-700">{formatVnd(r.paidVnd)}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-red-600">{formatVnd(r.debtVnd)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Doanh thu theo dịch vụ</h3>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2">Dịch vụ</th>
                    <th className="py-2 text-right">Số lượt</th>
                    <th className="py-2 text-right">Doanh thu (VND)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {revenueByService.map((s) => (
                    <tr key={s.serviceName}>
                      <td className="py-2.5 font-medium text-slate-900">{s.serviceName}</td>
                      <td className="py-2.5 text-right font-mono-num text-slate-600">{s.count}</td>
                      <td className="py-2.5 text-right font-mono-num font-semibold text-slate-900">{formatVnd(s.totalVnd)}</td>
                    </tr>
                  ))}
                  {revenueByService.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-6 text-center text-xs text-slate-400">
                        Chưa có dữ liệu.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Doanh thu theo khách hàng</h3>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2">Khách hàng</th>
                    <th className="py-2 text-right">Lượt</th>
                    <th className="py-2 text-right">Doanh thu</th>
                    <th className="py-2 text-right">Còn nợ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {revenueByCustomer.map((c) => (
                    <tr key={c.customerCode + c.customerName}>
                      <td className="py-2.5 font-medium text-slate-900">{c.customerName}</td>
                      <td className="py-2.5 text-right font-mono-num text-slate-600">{c.visits}</td>
                      <td className="py-2.5 text-right font-mono-num font-semibold">{formatVnd(c.totalVnd)}</td>
                      <td className="py-2.5 text-right font-mono-num text-red-600">{formatVnd(c.debtVnd)}</td>
                    </tr>
                  ))}
                  {revenueByCustomer.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-xs text-slate-400">
                        Chưa có dữ liệu.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Payment Methods */}
      {tab === 'methods' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Thống kê theo phương thức thanh toán (VND)</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs text-slate-600">
                <th className="py-3 px-4">Phương thức thanh toán</th>
                <th className="py-3 px-4 text-right">Số giao dịch</th>
                <th className="py-3 px-4 text-right">Tổng tiền thực thu quy đổi (VND)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {methodBreakdown.map((m) => (
                <tr key={m.name}>
                  <td className="py-3 px-4 font-medium text-slate-900">{m.name}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{m.count}</td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-teal-900">{formatVnd(m.totalVnd)}</td>
                </tr>
              ))}
              <tr className="bg-[#F8FAFA] font-bold">
                <td className="py-3 px-4">Tổng cộng thanh toán hóa đơn</td>
                <td className="py-3 px-4 text-right font-mono-num">{periodPayments.length}</td>
                <td className="py-3 px-4 text-right font-mono-num text-teal-900">{formatVnd(finance.invoicePaymentsNetVnd)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: Foreign Currencies */}
      {tab === 'currencies' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Báo cáo thu theo từng loại ngoại tệ</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tách biệt rõ từng loại tiền tệ (VND, USD, EUR, KRW...) theo số nguyên tệ thực nhận và tổng giá trị quy đổi sang VND theo đúng tỷ giá tại thời điểm giao dịch. Không gộp các ngoại tệ khác nhau trước khi quy đổi.
            </p>
          </div>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs text-slate-600">
                <th className="py-3 px-4">Loại tiền tệ</th>
                <th className="py-3 px-4 text-right">Số giao dịch</th>
                <th className="py-3 px-4 text-right">Tổng nguyên tệ đã nhận</th>
                <th className="py-3 px-4 text-right">Tổng giá trị quy đổi VND</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currencyBreakdown.map((c) => (
                <tr key={c.currencyCode}>
                  <td className="py-3 px-4 font-mono-num font-bold text-slate-900">{c.currencyCode}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{c.count}</td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                    {formatCurrencyAmount(c.totalOriginal, c.currencyCode)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-teal-900">
                    {formatVnd(c.totalVnd)}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#F8FAFA] font-bold">
                <td colSpan={3} className="py-3 px-4">
                  Tổng giá trị quy đổi sang VND
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-teal-900">
                  {formatVnd(finance.invoicePaymentsNetVnd)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: Cashflow & Expense Categories */}
      {tab === 'cashflow' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Chi tiết chi phí theo danh mục</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs text-slate-600">
                <th className="py-3 px-4">Danh mục chi phí</th>
                <th className="py-3 px-4 text-right">Số phiếu chi</th>
                <th className="py-3 px-4 text-right">Tổng chi (VND)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenseByCategory.map((e) => (
                <tr key={e.category}>
                  <td className="py-3 px-4 font-medium text-slate-900">{e.category}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{e.count}</td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-red-700">{formatVnd(e.totalVnd)}</td>
                </tr>
              ))}
              {expenseByCategory.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-xs text-slate-400">
                    Chưa có khoản chi nào trong kỳ.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: Debts */}
      {tab === 'debts' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Danh sách hóa đơn còn công nợ trong kỳ</h3>
            <span className="text-xs font-mono-num font-bold text-red-700">
              Tổng nợ: {formatVnd(finance.customerDebtVnd)} ({new Set(periodDebtInvoices.map((i) => i.customerId)).size} khách hàng)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs text-slate-600">
                  <th className="py-3 px-4">Mã HĐ</th>
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-4">Ngày dịch vụ</th>
                  <th className="py-3 px-4 text-right">Tổng HĐ</th>
                  <th className="py-3 px-4 text-right">Đã trả</th>
                  <th className="py-3 px-4 text-right">Còn nợ</th>
                  <th className="py-3 px-4">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodDebtInvoices.map((i) => {
                  const meta = INVOICE_STATUS_META[i.paymentStatus];
                  return (
                    <tr key={i.id}>
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-teal-800">{i.code}</td>
                      <td className="py-3 px-4 font-medium text-slate-900">{i.customerName}</td>
                      <td className="py-3 px-4 font-mono-num text-xs">{formatDateVn(i.serviceDate)}</td>
                      <td className="py-3 px-4 text-right font-mono-num">{formatVnd(i.totalVnd)}</td>
                      <td className="py-3 px-4 text-right font-mono-num text-emerald-700">{formatVnd(i.netPaidVnd)}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-red-600">{formatVnd(i.debtVnd)}</td>
                      <td className="py-3 px-4">
                        <StatusLabel label={meta.label} dotClass={meta.dotClass} textClass={meta.textClass} />
                      </td>
                    </tr>
                  );
                })}
                {periodDebtInvoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-xs text-slate-400">
                      Không có công nợ trong kỳ báo cáo này.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
