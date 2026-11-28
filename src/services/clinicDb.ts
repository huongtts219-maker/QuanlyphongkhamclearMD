import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { createUserWithEmailAndPassword, getAuth, sendEmailVerification } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, withSecondaryAuth } from '../firebase';
import {
  Appointment,
  AppointmentStatus,
  CLINIC_ID,
  ClinicSettings,
  CurrencyItem,
  Customer,
  DEFAULT_OWNER_PERMISSIONS,
  ExpenseRecord,
  Invoice,
  InvoiceLineItem,
  PaymentMethodItem,
  PaymentRecord,
  PaymentType,
  ServiceItem,
  StaffPermissions,
  UserProfile,
} from '../types';
import { computeInvoiceTotals, convertToVnd, generateNextCode, getVietnamDateIso } from '../utils/finance';

export const STANDARD_CLINIC_SERVICES = [
  { id: 'svc_derma_exam', code: 'DV-001', name: 'Khám da liễu', description: 'Khám, soi da và tư vấn điều trị chuyên khoa da liễu' },
  { id: 'svc_acne', code: 'DV-002', name: 'Điều trị mụn', description: 'Phác đồ điều trị mụn chuẩn y khoa và chăm sóc phục hồi' },
  { id: 'svc_hair_loss', code: 'DV-003', name: 'Khám rụng tóc', description: 'Khám da đầu, chẩn đoán nguyên nhân và phác đồ điều trị rụng tóc' },
  { id: 'svc_laser', code: 'DV-004', name: 'Bắn Laser', description: 'Điều trị sắc tố, trẻ hóa và cải thiện bề mặt da bằng Laser y khoa' },
  { id: 'svc_mole_removal', code: 'DV-005', name: 'Đốt nốt ruồi', description: 'Loại bỏ nốt ruồi, mụn thịt bằng công nghệ thẩm mỹ y khoa an toàn' },
  { id: 'svc_filler', code: 'DV-006', name: 'Tiêm filler', description: 'Tạo hình thẩm mỹ và làm đầy rãnh nhăn bằng filler chính hãng' },
  { id: 'svc_skincare', code: 'DV-007', name: 'Chăm sóc da', description: 'Chăm sóc, phục hồi và cấp ẩm chuyên sâu cho da nhạy cảm' },
  { id: 'svc_melasma', code: 'DV-008', name: 'Điều trị nám', description: 'Phác đồ đặc trị nám, tàn nhang và tăng sắc tố da' },
  { id: 'svc_peel', code: 'DV-009', name: 'Peel da', description: 'Thay da sinh học y khoa làm đều màu và thu nhỏ lỗ chân lông' },
  { id: 'svc_other', code: 'DV-010', name: 'Dịch vụ khác', description: 'Các thủ thuật hoặc dịch vụ da liễu phát sinh theo chỉ định bác sĩ' },
] as const;

export const STANDARD_PAYMENT_METHODS = [
  { id: 'pm_cash', code: 'cash', name: 'Tiền mặt', sortOrder: 1 },
  { id: 'pm_bank', code: 'bank_transfer', name: 'Chuyển khoản', sortOrder: 2 },
  { id: 'pm_credit', code: 'credit_card', name: 'Quẹt thẻ Tín dụng', sortOrder: 3 },
] as const;

const LEGACY_DISABLED_PAYMENT_METHOD_IDS = new Set(['pm_debit', 'pm_ewallet', 'pm_other']);

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function logAudit(params: {
  action: string;
  entityType: string;
  entityId: string;
  entityCode?: string;
  summary: string;
  reason?: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const id = makeDocId('log');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      clinicId: CLINIC_ID,
      action: params.action.slice(0, 80),
      entityType: params.entityType.slice(0, 60),
      entityId: params.entityId.slice(0, 128),
      entityCode: (params.entityCode ?? '').slice(0, 40),
      summary: params.summary.slice(0, 500),
      reason: (params.reason ?? '').slice(0, 500),
      performedBy: params.actorUid,
      performedByName: params.actorName.slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_logs/${id}`);
  }
}

/**
 * Initializes essential clinic master configuration on first Owner login
 * (currencies, initial exchange rates, payment methods, default services, settings).
 * Does NOT seed fake customer or transaction data automatically.
 */
/**
 * Ensures all standard dermatology service types exist in Firestore (idempotent for existing databases).
 */
export async function ensureStandardServices(actorUid: string): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, 'services'), where('clinicId', '==', CLINIC_ID)));
    const existingNames = new Set<string>();
    const existingCodes: string[] = [];
    const existingIds = new Set<string>();

    snap.docs.forEach((d) => {
      const data = d.data() as Partial<ServiceItem>;
      existingIds.add(d.id);
      if (data.name) existingNames.add(data.name.trim().toLowerCase());
      if (data.code) existingCodes.push(data.code);
    });

    const batch = writeBatch(db);
    let writes = 0;

    for (const svc of STANDARD_CLINIC_SERVICES) {
      const nameLower = svc.name.trim().toLowerCase();
      if (existingNames.has(nameLower)) continue;

      const docId = existingIds.has(svc.id) ? makeDocId('svc') : svc.id;
      const code = existingCodes.includes(svc.code)
        ? generateNextCode('DV', existingCodes, 3)
        : svc.code;
      existingCodes.push(code);
      existingIds.add(docId);
      existingNames.add(nameLower);

      batch.set(doc(db, 'services', docId), {
        clinicId: CLINIC_ID,
        code,
        name: svc.name,
        description: svc.description,
        defaultPriceVnd: 0,
        durationMinutes: 30,
        isActive: true,
        createdBy: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      writes += 1;
    }

    if (writes > 0) {
      await batch.commit();
    }
  } catch (error) {
    console.error('Không thể đồng bộ danh mục dịch vụ chuẩn:', error);
  }
}

/**
 * Ensures payment methods match the clinic's 3 standard methods:
 * Tiền mặt, Chuyển khoản, Quẹt thẻ Tín dụng (idempotent and firestore.rules-compliant).
 */
export async function ensureStandardPaymentMethods(): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, 'payment_methods'), where('clinicId', '==', CLINIC_ID)));
    const existingById = new Map<string, Partial<PaymentMethodItem>>();
    snap.docs.forEach((d) => {
      existingById.set(d.id, d.data() as Partial<PaymentMethodItem>);
    });

    const batch = writeBatch(db);
    let writes = 0;

    for (const pm of STANDARD_PAYMENT_METHODS) {
      const existing = existingById.get(pm.id);
      if (existing) {
        if (
          existing.name !== pm.name ||
          existing.isActive !== true ||
          existing.sortOrder !== pm.sortOrder
        ) {
          batch.update(doc(db, 'payment_methods', pm.id), {
            name: pm.name,
            isActive: true,
            sortOrder: pm.sortOrder,
            updatedAt: serverTimestamp(),
          });
          writes += 1;
        }
      } else {
        batch.set(doc(db, 'payment_methods', pm.id), {
          clinicId: CLINIC_ID,
          code: pm.code,
          name: pm.name,
          isActive: true,
          sortOrder: pm.sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        writes += 1;
      }
    }

    for (const [id, existing] of existingById.entries()) {
      if (LEGACY_DISABLED_PAYMENT_METHOD_IDS.has(id) && existing.isActive !== false) {
        batch.update(doc(db, 'payment_methods', id), {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
        writes += 1;
      }
    }

    if (writes > 0) {
      await batch.commit();
    }
  } catch (error) {
    console.error('Không thể đồng bộ phương thức thanh toán chuẩn:', error);
  }
}

export async function ensureClinicMasterData(actorUid: string, actorName: string): Promise<void> {
  const settingsRef = doc(db, 'settings', 'clinic');
  try {
    const snap = await getDoc(settingsRef);
    if (snap.exists()) {
      await Promise.all([ensureStandardServices(actorUid), ensureStandardPaymentMethods()]);
      return;
    }

    const batch = writeBatch(db);
    const today = getVietnamDateIso();

    batch.set(settingsRef, {
      clinicId: CLINIC_ID,
      clinicName: 'CLEARMD DERMATOLOGY CLINIC',
      address: 'Quận 1, TP. Hồ Chí Minh, Việt Nam',
      phone: '+84 28 3822 8899',
      email: 'contact@clearmdclinic.vn',
      timezone: 'Asia/Ho_Chi_Minh',
      reminderMinutesBefore: 60,
      providers: [
        'BS. Nguyễn Minh Anh',
        'BS. Trần Quốc Bảo',
        'KTV. Lê Thu Thảo',
        'KTV. Phạm Ngọc Hân',
      ],
      expenseCategories: [
        'Tiền thuê mặt bằng',
        'Lương nhân viên',
        'Tiền điện',
        'Tiền nước',
        'Mua mỹ phẩm',
        'Mua vật tư y tế',
        'Chi phí quảng cáo',
        'Chi phí vận hành',
        'Chi phí khác',
      ],
      otherIncomeCategories: ['Thu tiền đặt cọc', 'Thu công nợ cũ', 'Khoản thu khác'],
      updatedAt: serverTimestamp(),
    });

    const defaultCurrencies = [
      { code: 'VND', name: 'Việt Nam Đồng', symbol: '₫', decimalPlaces: 0, isBase: true },
      { code: 'USD', name: 'Đô la Mỹ', symbol: '$', decimalPlaces: 2, isBase: false },
      { code: 'EUR', name: 'Euro', symbol: '€', decimalPlaces: 2, isBase: false },
      { code: 'KRW', name: 'Won Hàn Quốc', symbol: '₩', decimalPlaces: 0, isBase: false },
    ];
    for (const c of defaultCurrencies) {
      batch.set(doc(db, 'currencies', c.code), {
        clinicId: CLINIC_ID,
        ...c,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    }

    const defaultRates = [
      { id: 'rate_init_VND', currencyCode: 'VND', rateToVnd: 1 },
      { id: 'rate_init_USD', currencyCode: 'USD', rateToVnd: 26000 },
      { id: 'rate_init_EUR', currencyCode: 'EUR', rateToVnd: 30000 },
      { id: 'rate_init_KRW', currencyCode: 'KRW', rateToVnd: 18.5 },
    ];
    for (const r of defaultRates) {
      batch.set(doc(db, 'exchange_rates', r.id), {
        clinicId: CLINIC_ID,
        currencyCode: r.currencyCode,
        rateToVnd: r.rateToVnd,
        effectiveDate: today,
        isCurrent: true,
        updatedBy: actorUid,
        updatedByName: actorName.slice(0, 120),
        notes: 'Tỷ giá khởi tạo mặc định (có thể cập nhật bất cứ lúc nào)',
        createdAt: serverTimestamp(),
      });
    }

    for (const pm of STANDARD_PAYMENT_METHODS) {
      batch.set(doc(db, 'payment_methods', pm.id), {
        clinicId: CLINIC_ID,
        code: pm.code,
        name: pm.name,
        isActive: true,
        sortOrder: pm.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const svc of STANDARD_CLINIC_SERVICES) {
      batch.set(doc(db, 'services', svc.id), {
        clinicId: CLINIC_ID,
        code: svc.code,
        name: svc.name,
        description: svc.description,
        defaultPriceVnd: 0,
        durationMinutes: 30,
        isActive: true,
        createdBy: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/clinic');
  }
}

// =============================================================================
// CUSTOMERS
// =============================================================================
export async function createCustomer(
  data: Omit<Customer, 'id' | 'clinicId' | 'isDeleted' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorName: string
): Promise<string> {
  const id = makeDocId('cust');
  try {
    await setDoc(doc(db, 'customers', id), {
      clinicId: CLINIC_ID,
      code: data.code.trim().toUpperCase(),
      fullName: data.fullName.trim().slice(0, 150),
      phone: data.phone.trim().slice(0, 40),
      whatsapp: (data.whatsapp ?? '').trim().slice(0, 40),
      email: (data.email ?? '').trim().slice(0, 200),
      nationality: data.nationality.trim().slice(0, 80),
      dateOfBirth: (data.dateOfBirth ?? '').trim().slice(0, 20),
      address: (data.address ?? '').trim().slice(0, 300),
      notes: (data.notes ?? '').trim().slice(0, 1000),
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'CREATE_CUSTOMER',
      entityType: 'customer',
      entityId: id,
      entityCode: data.code,
      summary: `Tạo hồ sơ khách hàng ${data.fullName} (${data.nationality})`,
      actorUid,
      actorName,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `customers/${id}`);
  }
}

export async function updateCustomer(
  id: string,
  code: string,
  updates: Partial<Pick<Customer, 'fullName' | 'phone' | 'whatsapp' | 'email' | 'nationality' | 'dateOfBirth' | 'address' | 'notes'>>,
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'customers', id), {
      fullName: (updates.fullName ?? '').trim().slice(0, 150),
      phone: (updates.phone ?? '').trim().slice(0, 40),
      whatsapp: (updates.whatsapp ?? '').trim().slice(0, 40),
      nationality: (updates.nationality ?? '').trim().slice(0, 80),
      dateOfBirth: (updates.dateOfBirth ?? '').trim().slice(0, 20),
      notes: (updates.notes ?? '').trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'UPDATE_CUSTOMER',
      entityType: 'customer',
      entityId: id,
      entityCode: code,
      summary: `Cập nhật hồ sơ khách hàng ${updates.fullName ?? code}`,
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `customers/${id}`);
  }
}

// =============================================================================
// SERVICES
// =============================================================================
export async function createService(
  data: Omit<ServiceItem, 'id' | 'clinicId' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorName: string
): Promise<string> {
  const id = makeDocId('svc');
  try {
    await setDoc(doc(db, 'services', id), {
      clinicId: CLINIC_ID,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim().slice(0, 150),
      description: (data.description ?? '').trim().slice(0, 600),
      defaultPriceVnd: Math.max(0, Math.round(data.defaultPriceVnd)),
      durationMinutes: Math.max(5, Math.min(600, Math.round(data.durationMinutes))),
      isActive: data.isActive,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'CREATE_SERVICE',
      entityType: 'service',
      entityId: id,
      entityCode: data.code,
      summary: `Thêm dịch vụ ${data.name} (giá tự điền khi thực hiện)`,
      actorUid,
      actorName,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `services/${id}`);
  }
}

export async function updateService(
  id: string,
  code: string,
  data: Pick<ServiceItem, 'name' | 'description' | 'defaultPriceVnd' | 'durationMinutes' | 'isActive'>,
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'services', id), {
      name: data.name.trim().slice(0, 150),
      description: (data.description ?? '').trim().slice(0, 600),
      defaultPriceVnd: Math.max(0, Math.round(data.defaultPriceVnd)),
      durationMinutes: Math.max(5, Math.min(600, Math.round(data.durationMinutes))),
      isActive: data.isActive,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'UPDATE_SERVICE',
      entityType: 'service',
      entityId: id,
      entityCode: code,
      summary: `Cập nhật dịch vụ ${data.name} (${data.isActive ? 'Đang hoạt động' : 'Đã ẩn'})`,
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `services/${id}`);
  }
}

// =============================================================================
// APPOINTMENTS
// =============================================================================
export async function createAppointment(
  data: Omit<Appointment, 'id' | 'clinicId' | 'isDeleted' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorName: string
): Promise<string> {
  const id = makeDocId('appt');
  try {
    await setDoc(doc(db, 'appointments', id), {
      clinicId: CLINIC_ID,
      code: data.code.trim().toUpperCase(),
      customerId: data.customerId,
      customerCode: (data.customerCode ?? '').slice(0, 32),
      customerName: data.customerName.trim().slice(0, 150),
      serviceId: data.serviceId,
      serviceName: data.serviceName.trim().slice(0, 150),
      appointmentDate: data.appointmentDate,
      startTime: data.startTime,
      endTime: data.endTime,
      durationMinutes: Math.max(5, Math.round(data.durationMinutes)),
      providerName: data.providerName.trim().slice(0, 120),
      estimatedPriceVnd: Math.max(0, Math.round(data.estimatedPriceVnd)),
      status: data.status,
      notes: (data.notes ?? '').trim().slice(0, 1000),
      invoiceId: data.invoiceId ?? '',
      conflictOverridden: Boolean(data.conflictOverridden),
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'CREATE_APPOINTMENT',
      entityType: 'appointment',
      entityId: id,
      entityCode: data.code,
      summary: `Đặt lịch ${data.code} cho ${data.customerName} (${data.serviceName}) ngày ${data.appointmentDate} ${data.startTime}${data.conflictOverridden ? ' [Ngoại lệ trùng lịch]' : ''}`,
      actorUid,
      actorName,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${id}`);
  }
}

/**
 * Atomically creates a new customer record and an appointment in one batch
 * when staff manually types a brand-new customer name while booking.
 */
export async function createCustomerAndAppointment(
  customerData: {
    code: string;
    fullName: string;
    phone?: string;
    nationality?: string;
  },
  appointmentData: Omit<
    Appointment,
    'id' | 'clinicId' | 'customerId' | 'customerCode' | 'customerName' | 'isDeleted' | 'createdBy' | 'createdAt' | 'updatedAt'
  >,
  actorUid: string,
  actorName: string
): Promise<{ customerId: string; appointmentId: string }> {
  const customerId = makeDocId('cust');
  const appointmentId = makeDocId('appt');
  const cleanName = customerData.fullName.trim().slice(0, 150);
  const cleanCustCode = customerData.code.trim().toUpperCase();
  const cleanApptCode = appointmentData.code.trim().toUpperCase();
  const batch = writeBatch(db);

  try {
    batch.set(doc(db, 'customers', customerId), {
      clinicId: CLINIC_ID,
      code: cleanCustCode,
      fullName: cleanName,
      phone: (customerData.phone ?? '').trim().slice(0, 40),
      whatsapp: '',
      email: '',
      nationality: (customerData.nationality ?? 'Việt Nam').trim().slice(0, 80) || 'Việt Nam',
      dateOfBirth: '',
      address: '',
      notes: '',
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'appointments', appointmentId), {
      clinicId: CLINIC_ID,
      code: cleanApptCode,
      customerId,
      customerCode: cleanCustCode.slice(0, 32),
      customerName: cleanName,
      serviceId: appointmentData.serviceId,
      serviceName: appointmentData.serviceName.trim().slice(0, 150),
      appointmentDate: appointmentData.appointmentDate,
      startTime: appointmentData.startTime,
      endTime: appointmentData.endTime,
      durationMinutes: Math.max(5, Math.round(appointmentData.durationMinutes)),
      providerName: appointmentData.providerName.trim().slice(0, 120),
      estimatedPriceVnd: Math.max(0, Math.round(appointmentData.estimatedPriceVnd)),
      status: appointmentData.status,
      notes: (appointmentData.notes ?? '').trim().slice(0, 1000),
      invoiceId: appointmentData.invoiceId ?? '',
      conflictOverridden: Boolean(appointmentData.conflictOverridden),
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await logAudit({
      action: 'CREATE_APPOINTMENT',
      entityType: 'appointment',
      entityId: appointmentId,
      entityCode: cleanApptCode,
      summary: `Tạo nhanh khách ${cleanName} (${cleanCustCode}) và đặt lịch ${cleanApptCode} (${appointmentData.serviceName}) ngày ${appointmentData.appointmentDate} ${appointmentData.startTime}`,
      actorUid,
      actorName,
    });

    return { customerId, appointmentId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${appointmentId}`);
  }
}

export async function updateAppointment(
  id: string,
  code: string,
  data: Pick<
    Appointment,
    | 'serviceId'
    | 'serviceName'
    | 'appointmentDate'
    | 'startTime'
    | 'endTime'
    | 'durationMinutes'
    | 'providerName'
    | 'estimatedPriceVnd'
    | 'status'
    | 'notes'
    | 'conflictOverridden'
  > & { customerName?: string },
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      serviceId: data.serviceId,
      serviceName: data.serviceName.trim().slice(0, 150),
      appointmentDate: data.appointmentDate,
      startTime: data.startTime,
      endTime: data.endTime,
      durationMinutes: Math.max(5, Math.round(data.durationMinutes)),
      providerName: data.providerName.trim().slice(0, 120),
      estimatedPriceVnd: Math.max(0, Math.round(data.estimatedPriceVnd)),
      status: data.status,
      notes: (data.notes ?? '').trim().slice(0, 1000),
      conflictOverridden: Boolean(data.conflictOverridden),
      updatedAt: serverTimestamp(),
    };
    if (data.customerName && data.customerName.trim()) {
      payload.customerName = data.customerName.trim().slice(0, 150);
    }
    await updateDoc(doc(db, 'appointments', id), payload);
    await logAudit({
      action: 'UPDATE_APPOINTMENT',
      entityType: 'appointment',
      entityId: id,
      entityCode: code,
      summary: `Cập nhật lịch hẹn ${code} (${data.appointmentDate} ${data.startTime}, trạng thái: ${data.status})`,
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${id}`);
  }
}

export async function updateAppointmentStatus(
  id: string,
  code: string,
  newStatus: AppointmentStatus,
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'appointments', id), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'UPDATE_APPOINTMENT_STATUS',
      entityType: 'appointment',
      entityId: id,
      entityCode: code,
      summary: `Đổi trạng thái lịch hẹn ${code} sang ${newStatus}`,
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${id}`);
  }
}

// =============================================================================
// COMPLETE SERVICE -> CREATE INVOICE (AND OPTIONAL INITIAL PAYMENTS)
// =============================================================================
export interface NewPaymentLineInput {
  amountOriginal: number;
  currencyCode: string;
  exchangeRateToVnd: number;
  paymentMethodId: string;
  paymentMethodName: string;
  paymentDate: string;
  notes?: string;
}

export async function completeAppointmentAndCreateInvoice(params: {
  appointment?: Appointment;
  invoiceCode: string;
  customerId: string;
  customerCode?: string;
  customerName: string;
  serviceDate: string;
  items: InvoiceLineItem[];
  discountVnd: number;
  notes?: string;
  initialPayments?: NewPaymentLineInput[];
  nextPaymentCodeFn?: (offset: number) => string;
  actorUid: string;
  actorName: string;
}): Promise<string> {
  const invoiceId = makeDocId('inv');
  const subtotalVnd = params.items.reduce((s, item) => s + Math.round(item.lineTotalVnd), 0);
  const discountVnd = Math.min(subtotalVnd, Math.max(0, Math.round(params.discountVnd)));
  const totalVnd = subtotalVnd - discountVnd;

  const paymentLines = params.initialPayments ?? [];
  const totalPaidVnd = paymentLines.reduce(
    (s, line) => s + convertToVnd(line.amountOriginal, line.exchangeRateToVnd),
    0
  );
  const computed = computeInvoiceTotals(totalVnd, totalPaidVnd, 0);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'invoices', invoiceId), {
      clinicId: CLINIC_ID,
      code: params.invoiceCode.trim().toUpperCase(),
      appointmentId: params.appointment?.id ?? '',
      customerId: params.customerId,
      customerCode: (params.customerCode ?? '').slice(0, 32),
      customerName: params.customerName.trim().slice(0, 150),
      serviceDate: params.serviceDate,
      items: params.items,
      subtotalVnd,
      discountVnd,
      totalVnd,
      paidVnd: totalPaidVnd,
      refundedVnd: 0,
      netPaidVnd: computed.netPaidVnd,
      debtVnd: computed.debtVnd,
      paymentStatus: computed.paymentStatus,
      notes: (params.notes ?? '').trim().slice(0, 1000),
      isLocked: computed.isLocked,
      isDeleted: false,
      createdBy: params.actorUid,
      createdByName: params.actorName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (params.appointment) {
      batch.update(doc(db, 'appointments', params.appointment.id), {
        status: 'completed',
        invoiceId,
        updatedAt: serverTimestamp(),
      });
    }

    const nowIso = new Date().toISOString();
    paymentLines.forEach((line, index) => {
      const paymentId = makeDocId(`pay${index}`);
      const payCode = params.nextPaymentCodeFn ? params.nextPaymentCodeFn(index) : `TT-${Date.now().toString().slice(-4)}${index}`;
      const amountVnd = convertToVnd(line.amountOriginal, line.exchangeRateToVnd);
      batch.set(doc(db, 'payments', paymentId), {
        clinicId: CLINIC_ID,
        code: payCode,
        invoiceId,
        invoiceCode: params.invoiceCode.trim().toUpperCase(),
        customerId: params.customerId,
        customerName: params.customerName.trim().slice(0, 150),
        paymentDate: line.paymentDate,
        paidAtIso: nowIso,
        type: 'payment' as PaymentType,
        amountOriginal: Number(line.amountOriginal),
        currencyCode: line.currencyCode.toUpperCase(),
        exchangeRateToVnd: Number(line.exchangeRateToVnd),
        amountVnd,
        paymentMethodId: line.paymentMethodId,
        paymentMethodName: line.paymentMethodName,
        notes: (line.notes ?? '').trim().slice(0, 600),
        adjustmentReason: '',
        relatedPaymentId: '',
        createdBy: params.actorUid,
        createdByName: params.actorName.slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();

    await logAudit({
      action: 'CREATE_INVOICE',
      entityType: 'invoice',
      entityId: invoiceId,
      entityCode: params.invoiceCode,
      summary: `Lập hóa đơn ${params.invoiceCode} cho ${params.customerName} (${totalVnd.toLocaleString('vi-VN')} VND, đã thu ${totalPaidVnd.toLocaleString('vi-VN')} VND)`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
    return invoiceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invoices/${invoiceId}`);
  }
}

// =============================================================================
// RECORD PAYMENTS / REFUNDS / ADJUSTMENTS ON EXISTING INVOICE
// =============================================================================
export async function recordInvoicePayments(params: {
  invoice: Invoice;
  lines: NewPaymentLineInput[];
  nextPaymentCodeFn: (offset: number) => string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const addedVnd = params.lines.reduce(
    (s, line) => s + convertToVnd(line.amountOriginal, line.exchangeRateToVnd),
    0
  );
  const newPaidVnd = Math.round(params.invoice.paidVnd) + addedVnd;
  const computed = computeInvoiceTotals(params.invoice.totalVnd, newPaidVnd, params.invoice.refundedVnd);

  try {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();

    params.lines.forEach((line, idx) => {
      const paymentId = makeDocId(`pay${idx}`);
      const payCode = params.nextPaymentCodeFn(idx);
      const amountVnd = convertToVnd(line.amountOriginal, line.exchangeRateToVnd);
      batch.set(doc(db, 'payments', paymentId), {
        clinicId: CLINIC_ID,
        code: payCode,
        invoiceId: params.invoice.id,
        invoiceCode: params.invoice.code,
        customerId: params.invoice.customerId,
        customerName: params.invoice.customerName,
        paymentDate: line.paymentDate,
        paidAtIso: nowIso,
        type: 'payment' as PaymentType,
        amountOriginal: Number(line.amountOriginal),
        currencyCode: line.currencyCode.toUpperCase(),
        exchangeRateToVnd: Number(line.exchangeRateToVnd),
        amountVnd,
        paymentMethodId: line.paymentMethodId,
        paymentMethodName: line.paymentMethodName,
        notes: (line.notes ?? '').trim().slice(0, 600),
        adjustmentReason: '',
        relatedPaymentId: '',
        createdBy: params.actorUid,
        createdByName: params.actorName.slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });

    batch.update(doc(db, 'invoices', params.invoice.id), {
      paidVnd: newPaidVnd,
      refundedVnd: Math.round(params.invoice.refundedVnd),
      netPaidVnd: computed.netPaidVnd,
      debtVnd: computed.debtVnd,
      paymentStatus: computed.paymentStatus,
      isLocked: computed.isLocked,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await logAudit({
      action: 'RECORD_PAYMENT',
      entityType: 'invoice',
      entityId: params.invoice.id,
      entityCode: params.invoice.code,
      summary: `Ghi nhận ${params.lines.length} dòng thanh toán (+${addedVnd.toLocaleString('vi-VN')} VND) cho hóa đơn ${params.invoice.code}`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invoices/${params.invoice.id}`);
  }
}

export async function recordInvoiceRefundOrAdjustment(params: {
  invoice: Invoice;
  type: 'refund' | 'adjustment';
  paymentCode: string;
  amountOriginal: number;
  currencyCode: string;
  exchangeRateToVnd: number;
  paymentMethodId: string;
  paymentMethodName: string;
  paymentDate: string;
  reason: string;
  relatedPaymentId?: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const amountVnd = convertToVnd(params.amountOriginal, params.exchangeRateToVnd);
  const newPaidVnd =
    params.type === 'adjustment'
      ? Math.round(params.invoice.paidVnd) + amountVnd
      : Math.round(params.invoice.paidVnd);
  const newRefundedVnd =
    params.type === 'refund'
      ? Math.round(params.invoice.refundedVnd) + amountVnd
      : Math.round(params.invoice.refundedVnd);
  const computed = computeInvoiceTotals(params.invoice.totalVnd, newPaidVnd, newRefundedVnd);
  const paymentId = makeDocId(params.type === 'refund' ? 'ref' : 'adj');

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'payments', paymentId), {
      clinicId: CLINIC_ID,
      code: params.paymentCode,
      invoiceId: params.invoice.id,
      invoiceCode: params.invoice.code,
      customerId: params.invoice.customerId,
      customerName: params.invoice.customerName,
      paymentDate: params.paymentDate,
      paidAtIso: new Date().toISOString(),
      type: params.type,
      amountOriginal: Number(params.amountOriginal),
      currencyCode: params.currencyCode.toUpperCase(),
      exchangeRateToVnd: Number(params.exchangeRateToVnd),
      amountVnd,
      paymentMethodId: params.paymentMethodId,
      paymentMethodName: params.paymentMethodName,
      notes: '',
      adjustmentReason: params.reason.trim().slice(0, 600),
      relatedPaymentId: params.relatedPaymentId ?? '',
      createdBy: params.actorUid,
      createdByName: params.actorName.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'invoices', params.invoice.id), {
      paidVnd: newPaidVnd,
      refundedVnd: newRefundedVnd,
      netPaidVnd: computed.netPaidVnd,
      debtVnd: computed.debtVnd,
      paymentStatus: computed.paymentStatus,
      isLocked: computed.isLocked,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await logAudit({
      action: params.type === 'refund' ? 'REFUND_PAYMENT' : 'ADJUST_PAYMENT',
      entityType: 'invoice',
      entityId: params.invoice.id,
      entityCode: params.invoice.code,
      summary: `${params.type === 'refund' ? 'Hoàn tiền' : 'Điều chỉnh'} ${amountVnd.toLocaleString('vi-VN')} VND cho hóa đơn ${params.invoice.code}`,
      reason: params.reason,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payments/${paymentId}`);
  }
}

// =============================================================================
// EXPENSES & OTHER INCOME (CASHBOOK)
// =============================================================================
export async function createExpenseEntry(
  data: Omit<ExpenseRecord, 'id' | 'clinicId' | 'isDeleted' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorName: string
): Promise<string> {
  const id = makeDocId(data.entryType === 'expense' ? 'exp' : 'inc');
  const amountVnd = convertToVnd(data.amountOriginal, data.exchangeRateToVnd);
  try {
    await setDoc(doc(db, 'expenses', id), {
      clinicId: CLINIC_ID,
      code: data.code.trim().toUpperCase(),
      entryType: data.entryType,
      entryDate: data.entryDate,
      title: data.title.trim().slice(0, 200),
      category: data.category.trim().slice(0, 100),
      amountOriginal: Number(data.amountOriginal),
      currencyCode: data.currencyCode.toUpperCase(),
      exchangeRateToVnd: Number(data.exchangeRateToVnd),
      amountVnd,
      paymentMethodId: data.paymentMethodId,
      paymentMethodName: data.paymentMethodName,
      performedByName: data.performedByName.trim().slice(0, 120),
      notes: (data.notes ?? '').trim().slice(0, 600),
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: data.entryType === 'expense' ? 'CREATE_EXPENSE' : 'CREATE_OTHER_INCOME',
      entityType: 'expense',
      entityId: id,
      entityCode: data.code,
      summary: `${data.entryType === 'expense' ? 'Phiếu chi' : 'Phiếu thu khác'} ${data.code}: ${data.title} (${amountVnd.toLocaleString('vi-VN')} VND)`,
      actorUid,
      actorName,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function updateExpenseEntry(
  id: string,
  code: string,
  data: Pick<
    ExpenseRecord,
    | 'entryDate'
    | 'title'
    | 'category'
    | 'amountOriginal'
    | 'currencyCode'
    | 'exchangeRateToVnd'
    | 'paymentMethodId'
    | 'paymentMethodName'
    | 'performedByName'
    | 'notes'
  >,
  reason: string,
  actorUid: string,
  actorName: string
): Promise<void> {
  const amountVnd = convertToVnd(data.amountOriginal, data.exchangeRateToVnd);
  try {
    await updateDoc(doc(db, 'expenses', id), {
      entryDate: data.entryDate,
      title: data.title.trim().slice(0, 200),
      category: data.category.trim().slice(0, 100),
      amountOriginal: Number(data.amountOriginal),
      currencyCode: data.currencyCode.toUpperCase(),
      exchangeRateToVnd: Number(data.exchangeRateToVnd),
      amountVnd,
      paymentMethodId: data.paymentMethodId,
      paymentMethodName: data.paymentMethodName,
      performedByName: data.performedByName.trim().slice(0, 120),
      notes: (data.notes ?? '').trim().slice(0, 600),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'UPDATE_EXPENSE',
      entityType: 'expense',
      entityId: id,
      entityCode: code,
      summary: `Chỉnh sửa phiếu thu chi ${code}: ${data.title} (${amountVnd.toLocaleString('vi-VN')} VND)`,
      reason: reason || 'Cập nhật thông tin thu chi',
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `expenses/${id}`);
  }
}

// =============================================================================
// CURRENCIES, EXCHANGE RATES, PAYMENT METHODS, SETTINGS
// =============================================================================
export async function addCurrencyAndRate(params: {
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  rateToVnd: number;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const code = params.code.trim().toUpperCase();
  const rateId = makeDocId(`rate_${code}`);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'currencies', code), {
      clinicId: CLINIC_ID,
      code,
      name: params.name.trim().slice(0, 80),
      symbol: params.symbol.trim().slice(0, 10),
      decimalPlaces: Math.max(0, Math.min(4, Math.round(params.decimalPlaces))),
      isBase: code === 'VND',
      isActive: true,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'exchange_rates', rateId), {
      clinicId: CLINIC_ID,
      currencyCode: code,
      rateToVnd: Number(params.rateToVnd),
      effectiveDate: getVietnamDateIso(),
      isCurrent: true,
      updatedBy: params.actorUid,
      updatedByName: params.actorName.slice(0, 120),
      notes: 'Thêm loại tiền tệ mới',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit({
      action: 'ADD_CURRENCY',
      entityType: 'currency',
      entityId: code,
      entityCode: code,
      summary: `Thêm ngoại tệ ${code} (${params.name}) với tỷ giá ${params.rateToVnd} VND`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `currencies/${code}`);
  }
}

export async function updateExchangeRate(params: {
  currencyCode: string;
  newRateToVnd: number;
  effectiveDate: string;
  notes?: string;
  existingCurrentRateIds: string[];
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const rateId = makeDocId(`rate_${params.currencyCode}`);
  try {
    const batch = writeBatch(db);
    for (const oldId of params.existingCurrentRateIds) {
      batch.update(doc(db, 'exchange_rates', oldId), { isCurrent: false });
    }
    batch.set(doc(db, 'exchange_rates', rateId), {
      clinicId: CLINIC_ID,
      currencyCode: params.currencyCode.toUpperCase(),
      rateToVnd: Number(params.newRateToVnd),
      effectiveDate: params.effectiveDate,
      isCurrent: true,
      updatedBy: params.actorUid,
      updatedByName: params.actorName.slice(0, 120),
      notes: (params.notes ?? '').trim().slice(0, 300),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit({
      action: 'UPDATE_EXCHANGE_RATE',
      entityType: 'exchange_rate',
      entityId: rateId,
      entityCode: params.currencyCode,
      summary: `Cập nhật tỷ giá ${params.currencyCode} = ${params.newRateToVnd.toLocaleString('vi-VN')} VND (không ảnh hưởng giao dịch cũ)`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `exchange_rates/${rateId}`);
  }
}

export async function savePaymentMethod(params: {
  id?: string;
  code: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const id = params.id ?? makeDocId('pm');
  try {
    if (params.id) {
      await updateDoc(doc(db, 'payment_methods', id), {
        name: params.name.trim().slice(0, 100),
        isActive: params.isActive,
        sortOrder: Math.max(0, Math.round(params.sortOrder)),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'payment_methods', id), {
        clinicId: CLINIC_ID,
        code: params.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
        name: params.name.trim().slice(0, 100),
        isActive: params.isActive,
        sortOrder: Math.max(0, Math.round(params.sortOrder)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      action: params.id ? 'UPDATE_PAYMENT_METHOD' : 'CREATE_PAYMENT_METHOD',
      entityType: 'payment_method',
      entityId: id,
      entityCode: params.code,
      summary: `${params.id ? 'Cập nhật' : 'Thêm'} phương thức thanh toán: ${params.name}`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payment_methods/${id}`);
  }
}

export async function updateClinicSettings(
  settings: Omit<ClinicSettings, 'id' | 'clinicId' | 'updatedAt'>,
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'settings', 'clinic'), {
      clinicName: settings.clinicName.trim().slice(0, 150),
      address: (settings.address ?? '').trim().slice(0, 300),
      phone: (settings.phone ?? '').trim().slice(0, 40),
      email: (settings.email ?? '').trim().slice(0, 200),
      timezone: settings.timezone || 'Asia/Ho_Chi_Minh',
      reminderMinutesBefore: Math.max(5, Math.min(1440, Math.round(settings.reminderMinutesBefore))),
      providers: settings.providers.slice(0, 50),
      expenseCategories: settings.expenseCategories.slice(0, 30),
      otherIncomeCategories: settings.otherIncomeCategories.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'UPDATE_SETTINGS',
      entityType: 'settings',
      entityId: 'clinic',
      summary: 'Cập nhật cấu hình phòng khám',
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'settings/clinic');
  }
}

// =============================================================================
// STAFF ACCOUNTS & PERMISSIONS
// =============================================================================
export async function createStaffAccountWithPassword(params: {
  email: string;
  password: string;
  displayName: string;
  phone?: string;
  role: 'owner' | 'receptionist';
  permissions: StaffPermissions;
  actorUid: string;
  actorName: string;
}): Promise<{ uid: string; verificationSent: boolean }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const created = await withSecondaryAuth(async (secondaryApp) => {
    const secondaryAuth = getAuth(secondaryApp);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
    let verificationSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
    return { uid: cred.user.uid, verificationSent };
  });

  try {
    await setDoc(doc(db, 'users', created.uid), {
      uid: created.uid,
      clinicId: CLINIC_ID,
      email: cleanEmail,
      displayName: params.displayName.trim().slice(0, 120),
      phone: (params.phone ?? '').trim().slice(0, 32),
      role: params.role,
      isActive: true,
      permissions: params.role === 'owner' ? DEFAULT_OWNER_PERMISSIONS : params.permissions,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'CREATE_STAFF_ACCOUNT',
      entityType: 'user',
      entityId: created.uid,
      summary: `Tạo tài khoản ${params.role === 'owner' ? 'Chủ phòng khám' : 'Nhân viên lễ tân'}: ${params.displayName} (${cleanEmail})`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${created.uid}`);
  }
}

export async function createStaffInvite(params: {
  email: string;
  displayName: string;
  phone?: string;
  role: 'owner' | 'receptionist';
  permissions: StaffPermissions;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  const id = makeDocId('invstaff');
  try {
    await setDoc(doc(db, 'staff_invites', id), {
      clinicId: CLINIC_ID,
      email: cleanEmail,
      displayName: params.displayName.trim().slice(0, 120),
      phone: (params.phone ?? '').trim().slice(0, 32),
      role: params.role,
      isActive: true,
      permissions: params.role === 'owner' ? DEFAULT_OWNER_PERMISSIONS : params.permissions,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
    });
    await logAudit({
      action: 'CREATE_STAFF_INVITE',
      entityType: 'staff_invite',
      entityId: id,
      summary: `Cấp quyền trước cho email ${cleanEmail} (${params.displayName})`,
      actorUid: params.actorUid,
      actorName: params.actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `staff_invites/${id}`);
  }
}

export async function deleteStaffInvite(id: string, email: string, actorUid: string, actorName: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'staff_invites', id));
    await logAudit({
      action: 'DELETE_STAFF_INVITE',
      entityType: 'staff_invite',
      entityId: id,
      summary: `Hủy lời mời tài khoản cho ${email}`,
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `staff_invites/${id}`);
  }
}

export async function updateStaffProfileAndPermissions(
  user: UserProfile,
  updates: {
    displayName: string;
    phone?: string;
    role: 'owner' | 'receptionist' | 'pending';
    isActive: boolean;
    permissions: StaffPermissions;
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      displayName: updates.displayName.trim().slice(0, 120),
      phone: (updates.phone ?? '').trim().slice(0, 32),
      role: updates.role,
      isActive: updates.isActive,
      permissions: updates.role === 'owner' ? DEFAULT_OWNER_PERMISSIONS : updates.permissions,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      action: 'UPDATE_USER_ACCESS',
      entityType: 'user',
      entityId: user.uid,
      summary: `Cập nhật quyền tài khoản ${user.email || user.phone || user.displayName}: vai trò=${updates.role}, trạng thái=${updates.isActive ? 'Hoạt động' : 'Đã khóa'}`,
      actorUid,
      actorName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }
}

// =============================================================================
// 5 TEST SCENARIOS SEEDER (SECTION 18 & 19 VERIFICATION - 01/12/2026)
// =============================================================================
export async function seedFiveTestScenarios(actorUid: string, actorName: string): Promise<{ createdCount: number }> {
  const testDate = '2026-12-01';
  const batch = writeBatch(db);
  let createdCount = 0;

  const ensureDoc = async (colName: string, docId: string, data: Record<string, unknown>) => {
    const ref = doc(db, colName, docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, data);
      createdCount += 1;
    }
  };

  try {
    // Ensure required services exist
    await ensureDoc('services', 'svc_laser', {
      clinicId: CLINIC_ID,
      code: 'DV-002',
      name: 'Laser',
      description: 'Điều trị sắc tố và trẻ hóa bề mặt da bằng công nghệ Laser y khoa',
      defaultPriceVnd: 2000000,
      durationMinutes: 60,
      isActive: true,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('services', 'svc_skincare', {
      clinicId: CLINIC_ID,
      code: 'DV-003',
      name: 'Chăm sóc da',
      description: 'Chăm sóc, phục hồi và cấp ẩm chuyên sâu',
      defaultPriceVnd: 3000000,
      durationMinutes: 60,
      isActive: true,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('services', 'svc_melasma', {
      clinicId: CLINIC_ID,
      code: 'DV-005',
      name: 'Điều trị nám',
      description: 'Phác đồ đặc trị nám chuyên sâu',
      defaultPriceVnd: 4500000,
      durationMinutes: 60,
      isActive: true,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('services', 'svc_peel', {
      clinicId: CLINIC_ID,
      code: 'DV-006',
      name: 'Peel da',
      description: 'Thay da sinh học y khoa',
      defaultPriceVnd: 2500000,
      durationMinutes: 45,
      isActive: true,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4 Customers from Scenarios 1-4
    await ensureDoc('customers', 'cust_test_anna', {
      clinicId: CLINIC_ID,
      code: 'KH-0001',
      fullName: 'Anna Smith',
      phone: '+1 415 555 0101',
      whatsapp: '+1 415 555 0101',
      email: 'anna.smith@example.com',
      nationality: 'Mỹ',
      dateOfBirth: '1991-04-12',
      address: 'Quận 1, TP.HCM',
      notes: 'Khách hàng kiểm thử Mẫu 1 - Thanh toán tiền mặt VND',
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('customers', 'cust_test_kim', {
      clinicId: CLINIC_ID,
      code: 'KH-0002',
      fullName: 'Kim Minji',
      phone: '+82 10 5555 0202',
      whatsapp: '+82 10 5555 0202',
      email: 'kim.minji@example.com',
      nationality: 'Hàn Quốc',
      dateOfBirth: '1994-08-21',
      address: 'Thảo Điền, TP. Thủ Đức',
      notes: 'Khách hàng kiểm thử Mẫu 2 - Thanh toán 2 phương thức (USD + Thẻ tín dụng)',
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('customers', 'cust_test_maria', {
      clinicId: CLINIC_ID,
      code: 'KH-0003',
      fullName: 'Maria Rossi',
      phone: '+39 340 555 0303',
      whatsapp: '+39 340 555 0303',
      email: 'maria.rossi@example.com',
      nationality: 'Ý',
      dateOfBirth: '1988-11-05',
      address: 'Quận 3, TP.HCM',
      notes: 'Khách hàng kiểm thử Mẫu 3 - Thanh toán một phần bằng EUR',
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('customers', 'cust_test_john', {
      clinicId: CLINIC_ID,
      code: 'KH-0004',
      fullName: 'John Lee',
      phone: '+44 7700 900404',
      whatsapp: '+44 7700 900404',
      email: 'john.lee@example.com',
      nationality: 'Anh',
      dateOfBirth: '1985-02-18',
      address: 'Quận 7, TP.HCM',
      notes: 'Khách hàng kiểm thử Mẫu 4 - Hủy lịch hẹn',
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4 Appointments on 01/12/2026
    await ensureDoc('appointments', 'appt_test_1', {
      clinicId: CLINIC_ID,
      code: 'LH-0001',
      customerId: 'cust_test_anna',
      customerCode: 'KH-0001',
      customerName: 'Anna Smith',
      serviceId: 'svc_laser',
      serviceName: 'Laser',
      appointmentDate: testDate,
      startTime: '09:00',
      endTime: '10:00',
      durationMinutes: 60,
      providerName: 'BS. Nguyễn Minh Anh',
      estimatedPriceVnd: 2000000,
      status: 'completed',
      notes: 'Mẫu 1: Đã hoàn thành dịch vụ Laser',
      invoiceId: 'inv_test_1',
      conflictOverridden: false,
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('appointments', 'appt_test_2', {
      clinicId: CLINIC_ID,
      code: 'LH-0002',
      customerId: 'cust_test_kim',
      customerCode: 'KH-0002',
      customerName: 'Kim Minji',
      serviceId: 'svc_skincare',
      serviceName: 'Chăm sóc da',
      appointmentDate: testDate,
      startTime: '10:00',
      endTime: '11:00',
      durationMinutes: 60,
      providerName: 'KTV. Lê Thu Thảo',
      estimatedPriceVnd: 3000000,
      status: 'completed',
      notes: 'Mẫu 2: Đã hoàn thành chăm sóc da',
      invoiceId: 'inv_test_2',
      conflictOverridden: false,
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('appointments', 'appt_test_3', {
      clinicId: CLINIC_ID,
      code: 'LH-0003',
      customerId: 'cust_test_maria',
      customerCode: 'KH-0003',
      customerName: 'Maria Rossi',
      serviceId: 'svc_melasma',
      serviceName: 'Điều trị nám',
      appointmentDate: testDate,
      startTime: '11:00',
      endTime: '12:00',
      durationMinutes: 60,
      providerName: 'BS. Trần Quốc Bảo',
      estimatedPriceVnd: 4500000,
      status: 'completed',
      notes: 'Mẫu 3: Đã hoàn thành điều trị nám',
      invoiceId: 'inv_test_3',
      conflictOverridden: false,
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('appointments', 'appt_test_4', {
      clinicId: CLINIC_ID,
      code: 'LH-0004',
      customerId: 'cust_test_john',
      customerCode: 'KH-0004',
      customerName: 'John Lee',
      serviceId: 'svc_peel',
      serviceName: 'Peel da',
      appointmentDate: testDate,
      startTime: '14:00',
      endTime: '14:45',
      durationMinutes: 45,
      providerName: 'BS. Nguyễn Minh Anh',
      estimatedPriceVnd: 2500000,
      status: 'cancelled',
      notes: 'Mẫu 4: Khách hủy lịch - không tính doanh thu, không tạo hóa đơn',
      invoiceId: '',
      conflictOverridden: false,
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3 Invoices (ONLY for completed services)
    await ensureDoc('invoices', 'inv_test_1', {
      clinicId: CLINIC_ID,
      code: 'HD-0001',
      appointmentId: 'appt_test_1',
      customerId: 'cust_test_anna',
      customerCode: 'KH-0001',
      customerName: 'Anna Smith',
      serviceDate: testDate,
      items: [{ serviceId: 'svc_laser', serviceName: 'Laser', unitPriceVnd: 2000000, quantity: 1, lineTotalVnd: 2000000 }],
      subtotalVnd: 2000000,
      discountVnd: 0,
      totalVnd: 2000000,
      paidVnd: 2000000,
      refundedVnd: 0,
      netPaidVnd: 2000000,
      debtVnd: 0,
      paymentStatus: 'paid',
      notes: 'Mẫu 1 - Thanh toán đủ tiền mặt VND',
      isLocked: true,
      isDeleted: false,
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('invoices', 'inv_test_2', {
      clinicId: CLINIC_ID,
      code: 'HD-0002',
      appointmentId: 'appt_test_2',
      customerId: 'cust_test_kim',
      customerCode: 'KH-0002',
      customerName: 'Kim Minji',
      serviceDate: testDate,
      items: [{ serviceId: 'svc_skincare', serviceName: 'Chăm sóc da', unitPriceVnd: 3000000, quantity: 1, lineTotalVnd: 3000000 }],
      subtotalVnd: 3000000,
      discountVnd: 0,
      totalVnd: 3000000,
      paidVnd: 3000000,
      refundedVnd: 0,
      netPaidVnd: 3000000,
      debtVnd: 0,
      paymentStatus: 'paid',
      notes: 'Mẫu 2 - Thanh toán kết hợp 50 USD + 1.700.000 VND thẻ tín dụng',
      isLocked: true,
      isDeleted: false,
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await ensureDoc('invoices', 'inv_test_3', {
      clinicId: CLINIC_ID,
      code: 'HD-0003',
      appointmentId: 'appt_test_3',
      customerId: 'cust_test_maria',
      customerCode: 'KH-0003',
      customerName: 'Maria Rossi',
      serviceDate: testDate,
      items: [{ serviceId: 'svc_melasma', serviceName: 'Điều trị nám', unitPriceVnd: 4500000, quantity: 1, lineTotalVnd: 4500000 }],
      subtotalVnd: 4500000,
      discountVnd: 0,
      totalVnd: 4500000,
      paidVnd: 3000000,
      refundedVnd: 0,
      netPaidVnd: 3000000,
      debtVnd: 1500000,
      paymentStatus: 'partial',
      notes: 'Mẫu 3 - Thanh toán một phần 100 EUR (tỷ giá 30.000), còn nợ 1.500.000 VND',
      isLocked: false,
      isDeleted: false,
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4 Payments (immutable)
    await ensureDoc('payments', 'pay_test_1', {
      clinicId: CLINIC_ID,
      code: 'TT-0001',
      invoiceId: 'inv_test_1',
      invoiceCode: 'HD-0001',
      customerId: 'cust_test_anna',
      customerName: 'Anna Smith',
      paymentDate: testDate,
      paidAtIso: '2026-12-01T03:05:00.000Z',
      type: 'payment',
      amountOriginal: 2000000,
      currencyCode: 'VND',
      exchangeRateToVnd: 1,
      amountVnd: 2000000,
      paymentMethodId: 'pm_cash',
      paymentMethodName: 'Tiền mặt',
      notes: 'Mẫu 1 - Tiền mặt VND',
      adjustmentReason: '',
      relatedPaymentId: '',
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
    });
    await ensureDoc('payments', 'pay_test_2a', {
      clinicId: CLINIC_ID,
      code: 'TT-0002',
      invoiceId: 'inv_test_2',
      invoiceCode: 'HD-0002',
      customerId: 'cust_test_kim',
      customerName: 'Kim Minji',
      paymentDate: testDate,
      paidAtIso: '2026-12-01T04:05:00.000Z',
      type: 'payment',
      amountOriginal: 50,
      currencyCode: 'USD',
      exchangeRateToVnd: 26000,
      amountVnd: 1300000,
      paymentMethodId: 'pm_cash',
      paymentMethodName: 'Tiền mặt',
      notes: 'Mẫu 2 (Phần 1) - 50 USD tiền mặt @ 26.000',
      adjustmentReason: '',
      relatedPaymentId: '',
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
    });
    await ensureDoc('payments', 'pay_test_2b', {
      clinicId: CLINIC_ID,
      code: 'TT-0003',
      invoiceId: 'inv_test_2',
      invoiceCode: 'HD-0002',
      customerId: 'cust_test_kim',
      customerName: 'Kim Minji',
      paymentDate: testDate,
      paidAtIso: '2026-12-01T04:06:00.000Z',
      type: 'payment',
      amountOriginal: 1700000,
      currencyCode: 'VND',
      exchangeRateToVnd: 1,
      amountVnd: 1700000,
      paymentMethodId: 'pm_credit',
      paymentMethodName: 'Thẻ tín dụng',
      notes: 'Mẫu 2 (Phần 2) - 1.700.000 VND thẻ tín dụng',
      adjustmentReason: '',
      relatedPaymentId: '',
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
    });
    await ensureDoc('payments', 'pay_test_3', {
      clinicId: CLINIC_ID,
      code: 'TT-0004',
      invoiceId: 'inv_test_3',
      invoiceCode: 'HD-0003',
      customerId: 'cust_test_maria',
      customerName: 'Maria Rossi',
      paymentDate: testDate,
      paidAtIso: '2026-12-01T05:05:00.000Z',
      type: 'payment',
      amountOriginal: 100,
      currencyCode: 'EUR',
      exchangeRateToVnd: 30000,
      amountVnd: 3000000,
      paymentMethodId: 'pm_bank',
      paymentMethodName: 'Chuyển khoản ngân hàng',
      notes: 'Mẫu 3 - 100 EUR chuyển khoản @ 30.000',
      adjustmentReason: '',
      relatedPaymentId: '',
      createdBy: actorUid,
      createdByName: actorName.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    // Scenario 5: Operating Expense on 01/12/2026
    await ensureDoc('expenses', 'exp_test_1', {
      clinicId: CLINIC_ID,
      code: 'PC-0001',
      entryType: 'expense',
      entryDate: testDate,
      title: 'Tiền điện phòng khám',
      category: 'Chi phí vận hành',
      amountOriginal: 1200000,
      currencyCode: 'VND',
      exchangeRateToVnd: 1,
      amountVnd: 1200000,
      paymentMethodId: 'pm_cash',
      paymentMethodName: 'Tiền mặt',
      performedByName: actorName.slice(0, 120),
      notes: 'Mẫu 5 - Khoản chi trong ngày 01/12/2026',
      isDeleted: false,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (createdCount > 0) {
      await batch.commit();
      await logAudit({
        action: 'SEED_TEST_SCENARIOS',
        entityType: 'system',
        entityId: 'test_2026_12_01',
        summary: `Nạp ${createdCount} bản ghi dữ liệu mẫu kiểm thử (5 tình huống ngày 01/12/2026)`,
        actorUid,
        actorName,
      });
    }
    return { createdCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed_five_scenarios');
  }
}

export async function fetchAllAuditLogsForBackup(): Promise<Record<string, unknown>[]> {
  try {
    const snap = await getDocs(query(collection(db, 'audit_logs'), where('clinicId', '==', CLINIC_ID)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}
