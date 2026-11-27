import {
  Appointment,
  ExpenseRecord,
  Invoice,
  InvoicePaymentStatus,
  PaymentRecord,
  VIETNAM_TIMEZONE,
} from '../types';

/**
 * Exact integer-scaled currency conversion to VND to avoid floating-point errors.
 * Formula: amountVnd = round(amountOriginal * exchangeRateToVnd)
 */
export function convertToVnd(amountOriginal: number, exchangeRateToVnd: number): number {
  if (!Number.isFinite(amountOriginal) || !Number.isFinite(exchangeRateToVnd)) {
    return 0;
  }
  const scale = 1_000_000;
  const scaledAmount = Math.round(amountOriginal * scale);
  const scaledRate = Math.round(exchangeRateToVnd * scale);
  const product = BigInt(scaledAmount) * BigInt(scaledRate);
  const divisor = BigInt(scale) * BigInt(scale);
  const half = divisor / 2n;
  const rounded = product >= 0n ? (product + half) / divisor : (product - half) / divisor;
  return Number(rounded);
}

export function formatVnd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('vi-VN').format(safe)} ₫`;
}

export function formatNumber(amount: number, maxDecimals = 2): string {
  if (!Number.isFinite(amount)) return '0';
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(amount);
}

export function formatCurrencyAmount(amount: number, currencyCode: string): string {
  if (currencyCode === 'VND') {
    return formatVnd(amount);
  }
  const decimals = currencyCode === 'KRW' || currencyCode === 'JPY' ? 0 : 2;
  return `${formatNumber(amount, decimals)} ${currencyCode}`;
}

/**
 * Returns YYYY-MM-DD in Asia/Ho_Chi_Minh timezone.
 */
export function getVietnamDateIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VIETNAM_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getVietnamTimeHm(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: VIETNAM_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

export function formatDateVn(isoDate?: string): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatDateTimeVn(value: unknown): string {
  if (!value) return '—';
  let date: Date | null = null;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (value instanceof Date) {
    date = value;
  } else if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    date = (value as { toDate: () => Date }).toDate();
  }
  if (!date) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VIETNAM_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function addMinutesToTime(timeHm: string, minutesToAdd: number): string {
  const [h, m] = timeHm.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutesToAdd));
  const nh = String(Math.floor(total / 60)).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

export function timeToMinutes(timeHm: string): number {
  const [h, m] = timeHm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'all'
  | 'custom';

export function getPresetDateRange(preset: DatePreset): { start: string; end: string } {
  const today = getVietnamDateIso();
  const [year, month] = today.split('-').map(Number);

  switch (preset) {
    case 'today':
      return { start: today, end: today };
    case 'yesterday': {
      const y = addDaysIso(today, -1);
      return { start: y, end: y };
    }
    case 'last7':
      return { start: addDaysIso(today, -6), end: today };
    case 'this_month': {
      const start = `${year}-${String(month).padStart(2, '0')}-01`;
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      return { start, end };
    }
    case 'last_month': {
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const start = `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`;
      const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
      const end = `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      return { start, end };
    }
    case 'this_year':
      return { start: `${year}-01-01`, end: `${year}-12-31` };
    case 'all':
      return { start: '2020-01-01', end: '2099-12-31' };
    case 'custom':
    default:
      return { start: today, end: today };
  }
}

export function isDateInRange(dateIso: string, startIso: string, endIso: string): boolean {
  if (!dateIso) return false;
  return dateIso >= startIso && dateIso <= endIso;
}

export function computeInvoiceTotals(
  totalVnd: number,
  paidVnd: number,
  refundedVnd: number
): {
  netPaidVnd: number;
  debtVnd: number;
  paymentStatus: InvoicePaymentStatus;
  isLocked: boolean;
} {
  const safeTotal = Math.max(0, Math.round(totalVnd));
  const safePaid = Math.max(0, Math.round(paidVnd));
  const safeRefunded = Math.max(0, Math.round(refundedVnd));
  const netPaidVnd = Math.max(0, safePaid - safeRefunded);
  const debtVnd = Math.max(0, safeTotal - netPaidVnd);

  let paymentStatus: InvoicePaymentStatus = 'unpaid';
  if (safePaid > 0 && safeRefunded >= safePaid && netPaidVnd === 0) {
    paymentStatus = 'refunded';
  } else if (safeTotal === 0 || (netPaidVnd >= safeTotal && safeTotal > 0)) {
    paymentStatus = 'paid';
  } else if (netPaidVnd > 0 && netPaidVnd < safeTotal) {
    paymentStatus = 'partial';
  }

  const isLocked = paymentStatus === 'paid' || paymentStatus === 'refunded';
  return { netPaidVnd, debtVnd, paymentStatus, isLocked };
}

export interface FinancialSummary {
  completedServiceRevenueVnd: number; // Doanh thu dịch vụ hoàn thành (từ hóa đơn)
  invoicePaymentsNetVnd: number; // Tiền thực thu từ hóa đơn (thanh toán - hoàn tiền)
  otherIncomeVnd: number; // Thu ngoài hóa đơn (đặt cọc / thu khác không trùng hóa đơn)
  totalActualCollectedVnd: number; // Tổng tiền thực thu = invoicePaymentsNetVnd + otherIncomeVnd
  totalExpensesVnd: number; // Tổng chi phí đã ghi nhận
  customerDebtVnd: number; // Công nợ khách hàng còn phải thu
  cashflowDiffVnd: number; // Chênh lệch thu chi thực tế = totalActualCollectedVnd - totalExpensesVnd
  estimatedProfitVnd: number; // Lợi nhuận ước tính = completedServiceRevenueVnd - totalExpensesVnd
}

/**
 * Calculates exact clinic financial metrics for a given date range [startIso, endIso].
 * Strictly distinguishes Service Revenue, Actual Cash Received, Total Expenses,
 * Customer Debt, Real Cashflow Difference, and Estimated Profit with zero double counting.
 */
export function calculateFinancialSummary(
  invoices: Invoice[],
  payments: PaymentRecord[],
  expenses: ExpenseRecord[],
  startIso: string,
  endIso: string
): FinancialSummary {
  const activeInvoices = invoices.filter(
    (inv) => !inv.isDeleted && inv.paymentStatus !== 'refunded' && isDateInRange(inv.serviceDate, startIso, endIso)
  );

  const completedServiceRevenueVnd = activeInvoices.reduce((sum, inv) => sum + Math.round(inv.totalVnd), 0);
  const customerDebtVnd = activeInvoices.reduce((sum, inv) => sum + Math.max(0, Math.round(inv.debtVnd)), 0);

  const rangePayments = payments.filter((p) => isDateInRange(p.paymentDate, startIso, endIso));
  const invoicePaymentsNetVnd = rangePayments.reduce((sum, p) => {
    if (p.type === 'refund') return sum - Math.round(p.amountVnd);
    return sum + Math.round(p.amountVnd);
  }, 0);

  const rangeCashbook = expenses.filter((e) => !e.isDeleted && isDateInRange(e.entryDate, startIso, endIso));
  const otherIncomeVnd = rangeCashbook
    .filter((e) => e.entryType === 'other_income')
    .reduce((sum, e) => sum + Math.round(e.amountVnd), 0);
  const totalExpensesVnd = rangeCashbook
    .filter((e) => e.entryType === 'expense')
    .reduce((sum, e) => sum + Math.round(e.amountVnd), 0);

  const totalActualCollectedVnd = invoicePaymentsNetVnd + otherIncomeVnd;
  const cashflowDiffVnd = totalActualCollectedVnd - totalExpensesVnd;
  const estimatedProfitVnd = completedServiceRevenueVnd - totalExpensesVnd;

  return {
    completedServiceRevenueVnd,
    invoicePaymentsNetVnd,
    otherIncomeVnd,
    totalActualCollectedVnd,
    totalExpensesVnd,
    customerDebtVnd,
    cashflowDiffVnd,
    estimatedProfitVnd,
  };
}

export interface ConflictCheckResult {
  hasConflict: boolean;
  customerConflicts: Appointment[];
  providerConflicts: Appointment[];
}

export function detectAppointmentConflicts(
  appointments: Appointment[],
  candidate: {
    id?: string;
    customerId: string;
    providerName: string;
    appointmentDate: string;
    startTime: string;
    endTime: string;
  }
): ConflictCheckResult {
  const candStart = timeToMinutes(candidate.startTime);
  const candEnd = timeToMinutes(candidate.endTime);

  const activeSameDay = appointments.filter(
    (a) =>
      !a.isDeleted &&
      a.id !== candidate.id &&
      a.appointmentDate === candidate.appointmentDate &&
      a.status !== 'cancelled' &&
      a.status !== 'no_show'
  );

  const overlaps = (a: Appointment) => {
    const s = timeToMinutes(a.startTime);
    const e = timeToMinutes(a.endTime);
    return candStart < e && candEnd > s;
  };

  const customerConflicts = activeSameDay.filter(
    (a) => a.customerId === candidate.customerId && overlaps(a)
  );
  const providerConflicts = activeSameDay.filter(
    (a) =>
      a.providerName.trim().toLowerCase() === candidate.providerName.trim().toLowerCase() &&
      overlaps(a)
  );

  return {
    hasConflict: customerConflicts.length > 0 || providerConflicts.length > 0,
    customerConflicts,
    providerConflicts,
  };
}

export function generateNextCode(prefix: string, existingCodes: string[], padLength = 4): string {
  let maxNum = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  for (const code of existingCodes) {
    const match = re.exec(code);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(padLength, '0')}`;
}

export function normalizePhone(val?: string): string {
  return (val ?? '').replace(/[\s\-().]/g, '').toLowerCase();
}
