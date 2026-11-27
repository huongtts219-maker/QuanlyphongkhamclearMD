export const CLINIC_ID = 'clearmd_main';
export const OWNER_BOOTSTRAP_EMAIL = 'huongtts.219@gmail.com';
export const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

export type UserRole = 'owner' | 'receptionist' | 'pending';

export interface StaffPermissions {
  canAddCustomer: boolean;
  canEditCustomer: boolean;
  canCreateAppointment: boolean;
  canEditAppointment: boolean;
  canUpdateAppointmentStatus: boolean;
  canCompleteService: boolean;
  canRecordPayment: boolean;
  canViewPayments: boolean;
  canViewReports: boolean;
  canOverrideConflict: boolean;
  canManageExpenses: boolean;
  canOverpayOrRefund: boolean;
}

export const DEFAULT_OWNER_PERMISSIONS: StaffPermissions = {
  canAddCustomer: true,
  canEditCustomer: true,
  canCreateAppointment: true,
  canEditAppointment: true,
  canUpdateAppointmentStatus: true,
  canCompleteService: true,
  canRecordPayment: true,
  canViewPayments: true,
  canViewReports: true,
  canOverrideConflict: true,
  canManageExpenses: true,
  canOverpayOrRefund: true,
};

export const DEFAULT_RECEPTIONIST_PERMISSIONS: StaffPermissions = {
  canAddCustomer: true,
  canEditCustomer: true,
  canCreateAppointment: true,
  canEditAppointment: true,
  canUpdateAppointmentStatus: true,
  canCompleteService: true,
  canRecordPayment: true,
  canViewPayments: true,
  canViewReports: false,
  canOverrideConflict: false,
  canManageExpenses: false,
  canOverpayOrRefund: false,
};

export const EMPTY_PERMISSIONS: StaffPermissions = {
  canAddCustomer: false,
  canEditCustomer: false,
  canCreateAppointment: false,
  canEditAppointment: false,
  canUpdateAppointmentStatus: false,
  canCompleteService: false,
  canRecordPayment: false,
  canViewPayments: false,
  canViewReports: false,
  canOverrideConflict: false,
  canManageExpenses: false,
  canOverpayOrRefund: false,
};

export const PERMISSION_LABELS: Record<keyof StaffPermissions, { label: string; description: string }> = {
  canAddCustomer: { label: 'Thêm khách hàng', description: 'Tạo hồ sơ khách hàng mới' },
  canEditCustomer: { label: 'Sửa thông tin khách hàng', description: 'Cập nhật hồ sơ khách hàng hiện có' },
  canCreateAppointment: { label: 'Đặt lịch hẹn', description: 'Tạo lịch hẹn khám/điều trị mới' },
  canEditAppointment: { label: 'Chỉnh sửa lịch hẹn', description: 'Đổi giờ, chuyển lịch hoặc hủy lịch hẹn' },
  canUpdateAppointmentStatus: { label: 'Cập nhật trạng thái lịch hẹn', description: 'Chuyển trạng thái Đã xác nhận, Đã đến, Đã hủy, Không đến' },
  canCompleteService: { label: 'Ghi nhận hoàn thành dịch vụ', description: 'Hoàn thành lịch hẹn và tạo hóa đơn dịch vụ' },
  canRecordPayment: { label: 'Nhập thông tin thanh toán', description: 'Ghi nhận thanh toán một phần hoặc toàn phần cho hóa đơn' },
  canViewPayments: { label: 'Xem lịch sử thanh toán', description: 'Tra cứu hóa đơn và giao dịch thanh toán' },
  canViewReports: { label: 'Xem báo cáo tài chính', description: 'Truy cập doanh thu, sổ thu chi và báo cáo thống kê' },
  canOverrideConflict: { label: 'Xác nhận ngoại lệ trùng lịch', description: 'Cho phép đặt lịch khi trùng khung giờ khách hoặc bác sĩ' },
  canManageExpenses: { label: 'Quản lý thu chi', description: 'Tạo và chỉnh sửa phiếu chi, khoản thu ngoài hóa đơn' },
  canOverpayOrRefund: { label: 'Điều chỉnh / hoàn tiền thanh toán', description: 'Thực hiện hoàn tiền hoặc điều chỉnh giao dịch có lý do' },
};

export interface UserProfile {
  id: string;
  uid: string;
  clinicId: string;
  email: string;
  displayName: string;
  phone?: string;
  role: UserRole;
  isActive: boolean;
  permissions: StaffPermissions;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffInvite {
  id: string;
  clinicId: string;
  email: string;
  displayName: string;
  phone?: string;
  role: 'owner' | 'receptionist';
  isActive: boolean;
  permissions: StaffPermissions;
  createdBy: string;
  createdAt?: unknown;
}

export interface Customer {
  id: string;
  clinicId: string;
  code: string;
  fullName: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  nationality: string;
  dateOfBirth?: string;
  address?: string;
  notes?: string;
  isDeleted: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceItem {
  id: string;
  clinicId: string;
  code: string;
  name: string;
  description?: string;
  defaultPriceVnd: number;
  durationMinutes: number;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppointmentStatus =
  | 'booked'
  | 'confirmed'
  | 'arrived'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export const APPOINTMENT_STATUS_META: Record<
  AppointmentStatus,
  { label: string; dotClass: string; textClass: string; surfaceClass: string; borderClass: string }
> = {
  booked: {
    label: 'Đã đặt lịch',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-800',
    surfaceClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
  },
  confirmed: {
    label: 'Đã xác nhận',
    dotClass: 'bg-blue-600',
    textClass: 'text-blue-800',
    surfaceClass: 'bg-blue-50',
    borderClass: 'border-blue-200',
  },
  arrived: {
    label: 'Đã đến',
    dotClass: 'bg-purple-600',
    textClass: 'text-purple-800',
    surfaceClass: 'bg-purple-50',
    borderClass: 'border-purple-200',
  },
  completed: {
    label: 'Đã hoàn thành',
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-800',
    surfaceClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
  },
  cancelled: {
    label: 'Đã hủy',
    dotClass: 'bg-red-600',
    textClass: 'text-red-800',
    surfaceClass: 'bg-red-50',
    borderClass: 'border-red-200',
  },
  no_show: {
    label: 'Không đến',
    dotClass: 'bg-slate-600',
    textClass: 'text-slate-700',
    surfaceClass: 'bg-slate-100',
    borderClass: 'border-slate-300',
  },
};

export interface Appointment {
  id: string;
  clinicId: string;
  code: string;
  customerId: string;
  customerCode?: string;
  customerName: string;
  serviceId: string;
  serviceName: string;
  appointmentDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  durationMinutes: number;
  providerName: string;
  estimatedPriceVnd: number;
  status: AppointmentStatus;
  notes?: string;
  invoiceId?: string;
  conflictOverridden: boolean;
  isDeleted: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InvoiceLineItem {
  serviceId: string;
  serviceName: string;
  unitPriceVnd: number;
  quantity: number;
  lineTotalVnd: number;
}

export type InvoicePaymentStatus = 'unpaid' | 'partial' | 'paid' | 'refunded';

export const INVOICE_STATUS_META: Record<
  InvoicePaymentStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  unpaid: { label: 'Chưa thanh toán', dotClass: 'bg-red-500', textClass: 'text-red-700' },
  partial: { label: 'Thanh toán một phần', dotClass: 'bg-amber-500', textClass: 'text-amber-700' },
  paid: { label: 'Đã thanh toán', dotClass: 'bg-emerald-600', textClass: 'text-emerald-700' },
  refunded: { label: 'Đã hoàn tiền', dotClass: 'bg-slate-500', textClass: 'text-slate-600' },
};

export interface Invoice {
  id: string;
  clinicId: string;
  code: string;
  appointmentId?: string;
  customerId: string;
  customerCode?: string;
  customerName: string;
  serviceDate: string; // YYYY-MM-DD
  items: InvoiceLineItem[];
  subtotalVnd: number;
  discountVnd: number;
  totalVnd: number;
  paidVnd: number;
  refundedVnd: number;
  netPaidVnd: number;
  debtVnd: number;
  paymentStatus: InvoicePaymentStatus;
  notes?: string;
  isLocked: boolean;
  isDeleted: boolean;
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentType = 'payment' | 'refund' | 'adjustment';

export interface PaymentRecord {
  id: string;
  clinicId: string;
  code: string;
  invoiceId: string;
  invoiceCode: string;
  customerId: string;
  customerName: string;
  paymentDate: string; // YYYY-MM-DD
  paidAtIso: string;
  type: PaymentType;
  amountOriginal: number;
  currencyCode: string;
  exchangeRateToVnd: number;
  amountVnd: number;
  paymentMethodId: string;
  paymentMethodName: string;
  notes?: string;
  adjustmentReason?: string;
  relatedPaymentId?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
}

export type CashbookEntryType = 'expense' | 'other_income';

export interface ExpenseRecord {
  id: string;
  clinicId: string;
  code: string;
  entryType: CashbookEntryType;
  entryDate: string; // YYYY-MM-DD
  title: string;
  category: string;
  amountOriginal: number;
  currencyCode: string;
  exchangeRateToVnd: number;
  amountVnd: number;
  paymentMethodId: string;
  paymentMethodName: string;
  performedByName: string;
  notes?: string;
  isDeleted: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CurrencyItem {
  id: string;
  clinicId: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  isBase: boolean;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface ExchangeRateItem {
  id: string;
  clinicId: string;
  currencyCode: string;
  rateToVnd: number;
  effectiveDate: string;
  isCurrent: boolean;
  updatedBy: string;
  updatedByName: string;
  notes?: string;
  createdAt?: unknown;
}

export interface PaymentMethodItem {
  id: string;
  clinicId: string;
  code: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogItem {
  id: string;
  clinicId: string;
  action: string;
  entityType: string;
  entityId: string;
  entityCode?: string;
  summary: string;
  reason?: string;
  performedBy: string;
  performedByName: string;
  createdAt?: unknown;
}

export interface ClinicSettings {
  id: string;
  clinicId: string;
  clinicName: string;
  address?: string;
  phone?: string;
  email?: string;
  timezone: string;
  reminderMinutesBefore: number;
  providers: string[];
  expenseCategories: string[];
  otherIncomeCategories: string[];
  updatedAt?: unknown;
}

export type NavTab =
  | 'dashboard'
  | 'appointments'
  | 'customers'
  | 'services'
  | 'payments'
  | 'cashbook'
  | 'debts'
  | 'reports'
  | 'accounts'
  | 'settings';
