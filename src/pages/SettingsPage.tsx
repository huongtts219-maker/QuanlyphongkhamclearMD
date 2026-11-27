import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FlaskConical,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import {
  addCurrencyAndRate,
  fetchAllAuditLogsForBackup,
  savePaymentMethod,
  seedFiveTestScenarios,
  updateClinicSettings,
  updateExchangeRate,
} from '../services/clinicDb';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../firebase';
import {
  calculateFinancialSummary,
  formatDateVn,
  formatVnd,
  getVietnamDateIso,
} from '../utils/finance';
import { exportJsonBackup, exportToExcel } from '../utils/export';
import { Modal } from '../components/ui/CommonUI';

type SettingsTab = 'rates' | 'methods' | 'clinic' | 'backup' | 'guide';

export const SettingsPage: React.FC = () => {
  const {
    profile,
    isOwner,
    customers,
    services,
    appointments,
    invoices,
    payments,
    expenses,
    currencies,
    exchangeRates,
    currentRatesMap,
    paymentMethods,
    settings,
    notify,
    confirmAction,
  } = useClinic();

  const [tab, setTab] = useState<SettingsTab>('rates');

  // Exchange Rate Update Modal
  const [rateModalCurrency, setRateModalCurrency] = useState<string | null>(null);
  const [newRateValue, setNewRateValue] = useState('');
  const [newRateNotes, setNewRateNotes] = useState('');
  const [savingRate, setSavingRate] = useState(false);

  // Add New Currency Modal
  const [addCurrOpen, setAddCurrOpen] = useState(false);
  const [currCode, setCurrCode] = useState('');
  const [currName, setCurrName] = useState('');
  const [currSymbol, setCurrSymbol] = useState('');
  const [currDecimals, setCurrDecimals] = useState('2');
  const [currInitialRate, setCurrInitialRate] = useState('');

  // Payment Method Modal
  const [pmOpen, setPmOpen] = useState(false);
  const [pmName, setPmName] = useState('');
  const [pmCode, setPmCode] = useState('');

  // Clinic Profile Form
  const [clinicName, setClinicName] = useState(settings?.clinicName ?? 'CLEARMD DERMATOLOGY CLINIC');
  const [clinicAddress, setClinicAddress] = useState(settings?.address ?? '');
  const [clinicPhone, setClinicPhone] = useState(settings?.phone ?? '');
  const [clinicEmail, setClinicEmail] = useState(settings?.email ?? '');
  const [reminderMinutes, setReminderMinutes] = useState(String(settings?.reminderMinutesBefore ?? 60));
  const [providersText, setProvidersText] = useState((settings?.providers ?? []).join('\n'));
  const [expenseCatsText, setExpenseCatsText] = useState((settings?.expenseCategories ?? []).join('\n'));
  const [savingClinic, setSavingClinic] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setClinicName(settings.clinicName);
    setClinicAddress(settings.address ?? '');
    setClinicPhone(settings.phone ?? '');
    setClinicEmail(settings.email ?? '');
    setReminderMinutes(String(settings.reminderMinutesBefore ?? 60));
    setProvidersText((settings.providers ?? []).join('\n'));
    setExpenseCatsText((settings.expenseCategories ?? []).join('\n'));
  }, [settings]);

  const [seeding, setSeeding] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  // Live verification of 5 test scenarios on 2026-12-01
  const testDayFinance = useMemo(
    () => calculateFinancialSummary(invoices, payments, expenses, '2026-12-01', '2026-12-01'),
    [invoices, payments, expenses]
  );

  const sortedRateHistory = useMemo(
    () =>
      [...exchangeRates].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      }),
    [exchangeRates]
  );

  const handleUpdateRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner || !rateModalCurrency) return;
    const rate = Number(newRateValue);
    if (!Number.isFinite(rate) || rate <= 0) {
      notify('error', 'Tỷ giá phải lớn hơn 0');
      return;
    }
    setSavingRate(true);
    try {
      const currentIds = exchangeRates
        .filter((r) => r.currencyCode === rateModalCurrency && r.isCurrent)
        .map((r) => r.id);
      await updateExchangeRate({
        currencyCode: rateModalCurrency,
        newRateToVnd: rate,
        effectiveDate: getVietnamDateIso(),
        notes: newRateNotes,
        existingCurrentRateIds: currentIds,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify(
        'success',
        `Đã cập nhật tỷ giá ${rateModalCurrency} = ${rate.toLocaleString('vi-VN')} VND`,
        'Các giao dịch thanh toán cũ giữ nguyên tỷ giá lịch sử đã lưu.'
      );
      setRateModalCurrency(null);
    } catch {
      notify('error', 'Không thể cập nhật tỷ giá');
    } finally {
      setSavingRate(false);
    }
  };

  const handleAddCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner) return;
    const code = currCode.trim().toUpperCase();
    const rate = Number(currInitialRate);
    if (!/^[A-Z]{3,10}$/.test(code) || !currName.trim() || !currSymbol.trim() || !Number.isFinite(rate) || rate <= 0) {
      notify('error', 'Thông tin ngoại tệ chưa hợp lệ', 'Mã tiền tệ gồm 3 ký tự in hoa (VD: JPY, AUD, GBP) và tỷ giá > 0.');
      return;
    }
    try {
      await addCurrencyAndRate({
        code,
        name: currName,
        symbol: currSymbol,
        decimalPlaces: Number(currDecimals) || 0,
        rateToVnd: rate,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify('success', `Đã thêm loại tiền tệ ${code}`);
      setAddCurrOpen(false);
      setCurrCode('');
      setCurrName('');
      setCurrSymbol('');
      setCurrInitialRate('');
    } catch {
      notify('error', 'Không thể thêm loại tiền tệ');
    }
  };

  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner || !pmName.trim()) return;
    try {
      await savePaymentMethod({
        code: pmCode.trim() || `pm_${Date.now()}`,
        name: pmName,
        isActive: true,
        sortOrder: paymentMethods.length + 1,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify('success', `Đã thêm phương thức "${pmName}"`);
      setPmOpen(false);
      setPmName('');
      setPmCode('');
    } catch {
      notify('error', 'Không thể thêm phương thức thanh toán');
    }
  };

  const handleSaveClinicInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner) return;
    const providers = providersText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const expenseCategories = expenseCatsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (providers.length === 0 || expenseCategories.length === 0) {
      notify('error', 'Danh sách bác sĩ/KTV và danh mục chi không được để trống');
      return;
    }
    setSavingClinic(true);
    try {
      await updateClinicSettings(
        {
          clinicName,
          address: clinicAddress,
          phone: clinicPhone,
          email: clinicEmail,
          timezone: 'Asia/Ho_Chi_Minh',
          reminderMinutesBefore: Number(reminderMinutes) || 60,
          providers,
          expenseCategories,
          otherIncomeCategories: settings?.otherIncomeCategories ?? [
            'Thu tiền đặt cọc',
            'Thu công nợ cũ',
            'Khoản thu khác',
          ],
        },
        profile.uid,
        profile.displayName
      );
      notify('success', 'Đã lưu cài đặt phòng khám');
    } catch {
      notify('error', 'Không thể lưu cài đặt');
    } finally {
      setSavingClinic(false);
    }
  };

  const handleExportSingleExcel = (type: 'customers' | 'appointments' | 'invoices' | 'cashbook' | 'all') => {
    const customerRows = customers.map((c) => ({
      'Mã KH': c.code,
      'Họ và tên': c.fullName,
      'Quốc tịch': c.nationality,
      'Số điện thoại': c.phone,
      'WhatsApp': c.whatsapp ?? '',
      'Email': c.email ?? '',
      'Ngày sinh': c.dateOfBirth ?? '',
      'Địa chỉ': c.address ?? '',
      'Ghi chú': c.notes ?? '',
    }));
    const apptRows = appointments.map((a) => ({
      'Mã LH': a.code,
      'Ngày hẹn': formatDateVn(a.appointmentDate),
      'Giờ': `${a.startTime}-${a.endTime}`,
      'Khách hàng': a.customerName,
      'Dịch vụ': a.serviceName,
      'Phụ trách': a.providerName,
      'Giá dự kiến VND': a.estimatedPriceVnd,
      'Trạng thái': a.status,
      'Ghi chú': a.notes ?? '',
    }));
    const invRows = invoices.map((i) => ({
      'Mã HĐ': i.code,
      'Ngày dịch vụ': formatDateVn(i.serviceDate),
      'Khách hàng': i.customerName,
      'Dịch vụ': i.items.map((x) => x.serviceName).join('; '),
      'Tổng tiền VND': i.totalVnd,
      'Đã thanh toán VND': i.netPaidVnd,
      'Còn nợ VND': i.debtVnd,
      'Trạng thái': i.paymentStatus,
    }));
    const payRows = payments.map((p) => ({
      'Mã TT': p.code,
      'Mã HĐ': p.invoiceCode,
      'Ngày TT': formatDateVn(p.paymentDate),
      'Khách hàng': p.customerName,
      'Loại': p.type,
      'Phương thức': p.paymentMethodName,
      'Số tiền gốc': p.amountOriginal,
      'Tiền tệ': p.currencyCode,
      'Tỷ giá': p.exchangeRateToVnd,
      'Quy đổi VND': p.amountVnd,
      'Người thu': p.createdByName,
    }));
    const expRows = expenses.map((e) => ({
      'Mã phiếu': e.code,
      'Ngày': formatDateVn(e.entryDate),
      'Loại': e.entryType === 'expense' ? 'Chi' : 'Thu khác',
      'Nội dung': e.title,
      'Danh mục': e.category,
      'Số tiền gốc': e.amountOriginal,
      'Tiền tệ': e.currencyCode,
      'Tỷ giá': e.exchangeRateToVnd,
      'Quy đổi VND': e.amountVnd,
      'Người thực hiện': e.performedByName,
    }));

    if (type === 'customers') exportToExcel('CLEARMD_KhachHang', [{ sheetName: 'KhachHang', rows: customerRows }]);
    else if (type === 'appointments') exportToExcel('CLEARMD_LichHen', [{ sheetName: 'LichHen', rows: apptRows }]);
    else if (type === 'invoices')
      exportToExcel('CLEARMD_HoaDon_ThanhToan', [
        { sheetName: 'HoaDon', rows: invRows },
        { sheetName: 'ThanhToan', rows: payRows },
      ]);
    else if (type === 'cashbook') exportToExcel('CLEARMD_ThuChi', [{ sheetName: 'ThuChi', rows: expRows }]);
    else
      exportToExcel('CLEARMD_SaoLuuToanBo', [
        { sheetName: 'KhachHang', rows: customerRows },
        { sheetName: 'LichHen', rows: apptRows },
        { sheetName: 'HoaDon', rows: invRows },
        { sheetName: 'ThanhToan', rows: payRows },
        { sheetName: 'ThuChi', rows: expRows },
      ]);
    notify('success', 'Đã xuất dữ liệu về máy tính thành công');
  };

  const handleFullJsonBackup = async () => {
    setBackingUp(true);
    try {
      const logs = isOwner ? await fetchAllAuditLogsForBackup() : [];
      exportJsonBackup('CLEARMD_Backup_Full', {
        exportedAtIso: new Date().toISOString(),
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIRESTORE_DATABASE_ID,
        settings,
        currencies,
        exchangeRates,
        paymentMethods,
        services,
        customers,
        appointments,
        invoices,
        payments,
        expenses,
        auditLogs: logs,
      });
      notify('success', 'Đã tải xuống bản sao lưu JSON đầy đủ');
    } catch {
      notify('error', 'Không thể tạo bản sao lưu JSON');
    } finally {
      setBackingUp(false);
    }
  };

  const handleSeedScenarios = async () => {
    if (!profile || !isOwner) return;
    const ok = await confirmAction({
      title: 'Nạp 5 tình huống kiểm thử ngày 01/12/2026?',
      message: 'Thao tác sẽ thêm 5 tình huống chuẩn (Anna Smith, Kim Minji, Maria Rossi, John Lee, Tiền điện) nếu chưa tồn tại để kiểm chứng chính xác toàn bộ báo cáo tài chính.',
      confirmLabel: 'Nạp dữ liệu kiểm thử',
    });
    if (!ok) return;
    setSeeding(true);
    try {
      const { createdCount } = await seedFiveTestScenarios(profile.uid, profile.displayName);
      notify(
        'success',
        createdCount > 0 ? `Đã nạp ${createdCount} bản ghi kiểm thử` : 'Toàn bộ 5 tình huống kiểm thử đã tồn tại sẵn',
        'Kiểm tra bảng đối chiếu kết quả ngày 01/12/2026 ngay bên dưới.'
      );
    } catch {
      notify('error', 'Không thể nạp dữ liệu kiểm thử');
    } finally {
      setSeeding(false);
    }
  };

  const verificationRows = [
    { label: 'Doanh thu dịch vụ hoàn thành', expected: 9500000, actual: testDayFinance.completedServiceRevenueVnd },
    { label: 'Tiền thực thu', expected: 8000000, actual: testDayFinance.totalActualCollectedVnd },
    { label: 'Tổng chi', expected: 1200000, actual: testDayFinance.totalExpensesVnd },
    { label: 'Công nợ khách hàng', expected: 1500000, actual: testDayFinance.customerDebtVnd },
    { label: 'Chênh lệch thu chi tiền thực tế', expected: 6800000, actual: testDayFinance.cashflowDiffVnd },
    { label: 'Lợi nhuận ước tính', expected: 8300000, actual: testDayFinance.estimatedProfitVnd },
  ];

  return (
    <div className="space-y-5">
      {/* Settings Sub-tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
        {(
          [
            ['rates', 'Tỷ giá & Ngoại tệ'],
            ['methods', 'Phương thức thanh toán'],
            ['clinic', 'Thông tin phòng khám'],
            ['backup', 'Sao lưu & Kiểm thử'],
            ['guide', 'Hướng dẫn sử dụng'],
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

      {/* TAB 1: Currencies & Exchange Rates */}
      {tab === 'rates' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Bảng tỷ giá ngoại tệ hiện hành (quy đổi sang VND)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Khi Chủ phòng khám cập nhật tỷ giá mới, toàn bộ giao dịch lịch sử trước đó giữ nguyên tỷ giá đã lưu.
                </p>
              </div>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setAddCurrOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm loại tiền tệ
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs text-slate-600">
                    <th className="py-2.5 px-4">Mã tiền tệ</th>
                    <th className="py-2.5 px-4">Tên tiền tệ</th>
                    <th className="py-2.5 px-4">Ký hiệu</th>
                    <th className="py-2.5 px-4 text-right">Tỷ giá hiện hành (VND)</th>
                    {isOwner && <th className="py-2.5 px-4 text-right">Cập nhật</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {currencies.map((c) => (
                    <tr key={c.code}>
                      <td className="py-3 px-4 font-mono-num font-bold text-slate-900">{c.code}</td>
                      <td className="py-3 px-4 text-slate-700">{c.name}</td>
                      <td className="py-3 px-4 font-mono-num text-slate-600">{c.symbol}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-teal-900">
                        {(currentRatesMap[c.code] ?? 1).toLocaleString('vi-VN')} ₫
                      </td>
                      {isOwner && (
                        <td className="py-3 px-4 text-right">
                          {c.isBase ? (
                            <span className="text-xs text-slate-400">Tiền tệ gốc</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setRateModalCurrency(c.code);
                                setNewRateValue(String(currentRatesMap[c.code] ?? ''));
                                setNewRateNotes('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Đổi tỷ giá
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Lịch sử cập nhật tỷ giá</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-3">Ngày hiệu lực</th>
                    <th className="py-2 px-3">Tiền tệ</th>
                    <th className="py-2 px-3 text-right">Tỷ giá (VND)</th>
                    <th className="py-2 px-3">Người cập nhật</th>
                    <th className="py-2 px-3">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedRateHistory.slice(0, 20).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-3 font-mono-num">{formatDateVn(r.effectiveDate)}</td>
                      <td className="py-2 px-3 font-mono-num font-semibold">{r.currencyCode}</td>
                      <td className="py-2 px-3 text-right font-mono-num font-semibold">
                        {r.rateToVnd.toLocaleString('vi-VN')}
                      </td>
                      <td className="py-2 px-3">{r.updatedByName}</td>
                      <td className="py-2 px-3 text-slate-500">{r.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Payment Methods */}
      {tab === 'methods' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">Danh mục phương thức thanh toán</h3>
            {isOwner && (
              <button
                type="button"
                onClick={() => setPmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Thêm phương thức
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {paymentMethods.map((m) => (
              <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{m.name}</p>
                  <p className="text-xs font-mono-num text-slate-400">{m.code}</p>
                </div>
                {isOwner && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!profile) return;
                      await savePaymentMethod({
                        id: m.id,
                        code: m.code,
                        name: m.name,
                        isActive: !m.isActive,
                        sortOrder: m.sortOrder,
                        actorUid: profile.uid,
                        actorName: profile.displayName,
                      });
                      notify('success', m.isActive ? 'Đã ẩn phương thức' : 'Đã kích hoạt phương thức', m.name);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                      m.isActive
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-slate-500 bg-slate-50 border-slate-200'
                    }`}
                  >
                    {m.isActive ? 'Đang bật' : 'Đang ẩn'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Clinic Profile & Lists */}
      {tab === 'clinic' && (
        <form onSubmit={handleSaveClinicInfo} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 max-w-3xl">
          <h3 className="text-sm font-semibold text-slate-900">Thông tin phòng khám & danh mục vận hành</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tên phòng khám</label>
              <input
                type="text"
                disabled={!isOwner}
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Số điện thoại liên hệ</label>
              <input
                type="text"
                disabled={!isOwner}
                value={clinicPhone}
                onChange={(e) => setClinicPhone(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono-num border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email phòng khám</label>
              <input
                type="email"
                disabled={!isOwner}
                value={clinicEmail}
                onChange={(e) => setClinicEmail(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nhắc lịch hẹn trước (phút)</label>
              <input
                type="number"
                min={5}
                max={1440}
                disabled={!isOwner}
                value={reminderMinutes}
                onChange={(e) => setReminderMinutes(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono-num border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Địa chỉ</label>
            <input
              type="text"
              disabled={!isOwner}
              value={clinicAddress}
              onChange={(e) => setClinicAddress(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Danh sách Bác sĩ / Kỹ thuật viên (mỗi dòng 1 người)
              </label>
              <textarea
                rows={5}
                disabled={!isOwner}
                value={providersText}
                onChange={(e) => setProvidersText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Danh mục khoản chi (mỗi dòng 1 danh mục)
              </label>
              <textarea
                rows={5}
                disabled={!isOwner}
                value={expenseCatsText}
                onChange={(e) => setExpenseCatsText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>

          {isOwner && (
            <div className="pt-2">
              <button
                type="submit"
                disabled={savingClinic}
                className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {savingClinic ? 'Đang lưu...' : 'Lưu cài đặt phòng khám'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* TAB 4: Data Backup & 5-Scenario Financial Verification */}
      {tab === 'backup' && (
        <div className="space-y-6">
          {/* Manual Export / Backup */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Sao lưu & xuất dữ liệu về máy tính</h3>
              <p className="text-xs text-slate-500 mt-1">
                Toàn bộ dữ liệu được lưu trực tuyến an toàn trên Cloud Firestore (dự án <span className="font-mono-num">{FIREBASE_PROJECT_ID}</span>). Chủ phòng khám có thể xuất từng phân hệ hoặc tải trọn bộ dữ liệu bất cứ lúc nào.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleExportSingleExcel('customers')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                Xuất Khách hàng (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleExportSingleExcel('appointments')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                Xuất Lịch hẹn (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleExportSingleExcel('invoices')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                Xuất Hóa đơn & Thanh toán (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleExportSingleExcel('cashbook')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                Xuất Sổ Thu chi (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleExportSingleExcel('all')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Toàn bộ Excel (.xlsx)
              </button>
              {isOwner && (
                <button
                  type="button"
                  disabled={backingUp}
                  onClick={handleFullJsonBackup}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  {backingUp ? 'Đang đóng gói...' : 'Sao lưu toàn bộ (.JSON)'}
                </button>
              )}
            </div>

            <div className="p-4 bg-[#F8FAFA] border border-slate-200 rounded-lg text-xs text-slate-600 space-y-2 leading-relaxed">
              <p className="font-semibold text-slate-900">
                Hướng dẫn cấu hình sao lưu định kỳ tự động & khôi phục dữ liệu (Google Cloud Firestore):
              </p>
              <p>
                Ứng dụng không giả lập sao lưu tự động. Để bật lịch sao lưu định kỳ hàng ngày/hàng tuần tự động lên Google Cloud Storage:
              </p>
              <ol className="list-decimal list-inside space-y-1">
                <li>Truy cập Google Cloud Console dự án <span className="font-mono-num font-semibold">{FIREBASE_PROJECT_ID}</span> → mục <strong>Firestore → Backups</strong>.</li>
                <li>Chọn cơ sở dữ liệu <span className="font-mono-num font-semibold">{FIRESTORE_DATABASE_ID}</span> và nhấn <strong>Create backup schedule</strong> (chọn hằng ngày hoặc hằng tuần, thời gian lưu giữ 14 tuần).</li>
                <li>Khi cần khôi phục: vào <strong>Firestore → Backups</strong>, chọn mốc thời gian muốn khôi phục và nhấn <strong>Restore</strong> sang cơ sở dữ liệu mục tiêu; hoặc đối chiếu dữ liệu từ file JSON/Excel đã tải về máy tính.</li>
              </ol>
            </div>
          </div>

          {/* 5-Scenario Verification Section */}
          {isOwner && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Kiểm thử 5 tình huống chuẩn (Ngày 01/12/2026)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Nạp 5 tình huống mẫu (Anna Smith, Kim Minji, Maria Rossi, John Lee, Tiền điện) và kiểm tra đối chiếu tự động 6 chỉ tiêu tài chính.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleSeedScenarios}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <FlaskConical className="w-4 h-4" />
                  {seeding ? 'Đang nạp...' : 'Nạp 5 tình huống kiểm thử'}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F8FAFA] text-slate-600">
                      <th className="py-2.5 px-3">Chỉ tiêu ngày 01/12/2026</th>
                      <th className="py-2.5 px-3 text-right">Kết quả kỳ vọng</th>
                      <th className="py-2.5 px-3 text-right">Kết quả thực tế từ DB</th>
                      <th className="py-2.5 px-3 text-right">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {verificationRows.map((row) => {
                      const ok = row.actual === row.expected;
                      return (
                        <tr key={row.label}>
                          <td className="py-2.5 px-3 font-medium text-slate-900">{row.label}</td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">{formatVnd(row.expected)}</td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">{formatVnd(row.actual)}</td>
                          <td className="py-2.5 px-3 text-right">
                            {ok ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Chính xác
                              </span>
                            ) : (
                              <span className="text-slate-400">Chưa nạp hoặc khác dữ liệu</span>
                            )}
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

      {/* TAB 5: Vietnamese User Guide */}
      {tab === 'guide' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-4xl text-sm text-slate-700 leading-relaxed">
          <div>
            <h3 className="text-base font-bold text-slate-900">Hướng dẫn sử dụng CLEARMD MANAGEMENT</h3>
            <p className="text-xs text-slate-500 mt-1">
              Quy trình thao tác hàng ngày dành cho Chủ phòng khám và Nhân viên lễ tân (không yêu cầu kiến thức kỹ thuật).
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <h4 className="font-semibold text-teal-900">1. Quy trình tiếp đón & đặt lịch hẹn</h4>
              <p className="mt-1">
                Vào mục <strong>Khách hàng</strong> → nhấn <strong>Thêm khách hàng</strong> để lưu họ tên quốc tế, quốc tịch, số điện thoại và WhatsApp (hệ thống tự động cảnh báo nếu số điện thoại/email đã tồn tại). Tiếp theo vào mục <strong>Lịch hẹn</strong> → nhấn <strong>Đặt lịch hẹn mới</strong>. Khi mới đặt lịch, lễ tân <em>không cần nhập thanh toán</em>. Hệ thống tự động kiểm tra trùng giờ khách hàng và bác sĩ phụ trách.
              </p>
            </div>

            <div>
              <h4 className="font-semibold text-teal-900">2. Hoàn thành dịch vụ, lập hóa đơn & thanh toán đa tiền tệ</h4>
              <p className="mt-1">
                Khi khách hoàn thành liệu trình, tại dòng lịch hẹn nhấn <strong>Hoàn thành & Lập HĐ</strong>. Bạn có thể điều chỉnh giá thực tế hoặc giảm giá cho riêng khách đó mà không ảnh hưởng bảng giá chung. Khi khách trả tiền (tiền mặt, thẻ, chuyển khoản hoặc kết hợp nhiều loại tiền tệ VND, USD, EUR, KRW), nhấn <strong>+ Thêm dòng thanh toán</strong>. Mỗi dòng sẽ tự động nhân với tỷ giá hiện hành và khóa vĩnh viễn tỷ giá đó trên giao dịch.
              </p>
            </div>

            <div>
              <h4 className="font-semibold text-teal-900">3. Theo dõi công nợ & thu tiền đợt sau</h4>
              <p className="mt-1">
                Nếu khách mới thanh toán một phần, hóa đơn tự động chuyển sang trạng thái <strong>Thanh toán một phần</strong> và xuất hiện tại mục <strong>Công nợ</strong>. Khi khách quay lại trả thêm, vào mục <strong>Công nợ</strong> → nhấn <strong>Thu tiếp</strong>; công nợ và trạng thái hóa đơn sẽ tự động cập nhật ngay lập tức.
              </p>
            </div>

            <div>
              <h4 className="font-semibold text-teal-900">4. Quản lý thu chi & đọc báo cáo tài chính</h4>
              <p className="mt-1">
                Vào mục <strong>Thu chi</strong> để nhập các phiếu chi hàng ngày (tiền điện, thuê mặt bằng, lương, mua mỹ phẩm...). Không nhập lại tiền thu dịch vụ hóa đơn vào mục thu khác để tránh cộng trùng. Hệ thống luôn tách bạch rõ: <strong>Doanh thu dịch vụ hoàn thành</strong>, <strong>Tiền thực thu</strong>, <strong>Tổng chi</strong>, <strong>Công nợ</strong>, <strong>Chênh lệch thu chi thực tế</strong> và <strong>Lợi nhuận ước tính</strong>. Tại mục <strong>Báo cáo</strong>, bạn có thể xuất file Excel (.xlsx), CSV hoặc in trực tiếp.
              </p>
            </div>

            <div>
              <h4 className="font-semibold text-teal-900">5. Hướng dẫn bật đăng nhập Email & Mật khẩu cho nhân viên trên Firebase</h4>
              <ol className="list-decimal list-inside mt-1 space-y-1 text-xs text-slate-600">
                <li>Mở Firebase Console của dự án: <span className="font-mono-num font-semibold text-slate-900">https://console.firebase.google.com/project/{FIREBASE_PROJECT_ID}/authentication/providers</span></li>
                <li>Nhấn <strong>Add new provider</strong> → chọn <strong>Email/Password</strong> → gạt nút <strong>Enable</strong> và nhấn <strong>Save</strong>.</li>
                <li>Quay lại phần mềm → vào mục <strong>Quản lý tài khoản</strong> → nhấn <strong>Tạo tài khoản nhân viên</strong>, nhập email, mật khẩu riêng và tích chọn từng quyền được phép cấp cho lễ tân.</li>
              </ol>
            </div>

            <div>
              <h4 className="font-semibold text-teal-900">6. Hướng dẫn bật đăng nhập bằng Số điện thoại (SMS OTP) trên Firebase</h4>
              <ol className="list-decimal list-inside mt-1 space-y-1 text-xs text-slate-600">
                <li>Mở Firebase Console của dự án: <span className="font-mono-num font-semibold text-slate-900">https://console.firebase.google.com/project/{FIREBASE_PROJECT_ID}/authentication/providers</span></li>
                <li>Nhấn <strong>Add new provider</strong> → chọn <strong>Phone</strong> → gạt nút <strong>Enable</strong> và nhấn <strong>Save</strong>.</li>
                <li><em>Kiểm thử miễn phí không cần gửi SMS thật:</em> Ngay trong màn hình cài đặt <strong>Phone</strong>, mở mục <strong>Phone numbers for testing</strong>, thêm số điện thoại mẫu (VD: <span className="font-mono-num">+84901234567</span>) và mã OTP 6 số cố định (VD: <span className="font-mono-num">123456</span>) rồi nhấn <strong>Save</strong>. (Để gửi SMS thật tới mọi số điện thoại, Firebase yêu cầu liên kết gói thanh toán Blaze.)</li>
                <li>Sau khi nhân viên đăng nhập bằng SĐT lần đầu, tài khoản sẽ xuất hiện ở mục <strong>Quản lý tài khoản</strong> với trạng thái <strong>Chờ duyệt</strong> → Chủ phòng khám nhấn <strong>Phân quyền</strong> để cấp quyền sử dụng.</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* Update Exchange Rate Modal */}
      <Modal
        open={Boolean(rateModalCurrency)}
        onClose={() => setRateModalCurrency(null)}
        title={`Cập nhật tỷ giá ${rateModalCurrency ?? ''} → VND`}
        subtitle="Tỷ giá mới chỉ áp dụng cho các giao dịch phát sinh từ thời điểm này trở về sau."
        size="sm"
      >
        <form onSubmit={handleUpdateRate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tỷ giá mới (1 {rateModalCurrency} = ? VND) *
            </label>
            <input
              type="number"
              step="any"
              min="0"
              required
              value={newRateValue}
              onChange={(e) => setNewRateValue(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
            <input
              type="text"
              value={newRateNotes}
              onChange={(e) => setNewRateNotes(e.target.value)}
              placeholder="VD: Theo tỷ giá Vietcombank hôm nay"
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRateModalCurrency(null)}
              className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={savingRate}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {savingRate ? 'Đang lưu...' : 'Lưu tỷ giá'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Currency Modal */}
      <Modal
        open={addCurrOpen}
        onClose={() => setAddCurrOpen(false)}
        title="Thêm loại ngoại tệ mới"
        size="sm"
      >
        <form onSubmit={handleAddCurrency} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mã tiền tệ (3 ký tự) *</label>
              <input
                type="text"
                required
                placeholder="VD: JPY, AUD, GBP"
                value={currCode}
                onChange={(e) => setCurrCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ký hiệu *</label>
              <input
                type="text"
                required
                placeholder="VD: ¥, A$, £"
                value={currSymbol}
                onChange={(e) => setCurrSymbol(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tên tiền tệ *</label>
            <input
              type="text"
              required
              placeholder="VD: Yên Nhật, Đô la Úc..."
              value={currName}
              onChange={(e) => setCurrName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tỷ giá ban đầu (VND) *</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={currInitialRate}
                onChange={(e) => setCurrInitialRate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Số thập phân</label>
              <input
                type="number"
                min={0}
                max={4}
                value={currDecimals}
                onChange={(e) => setCurrDecimals(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddCurrOpen(false)}
              className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              Thêm ngoại tệ
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Payment Method Modal */}
      <Modal
        open={pmOpen}
        onClose={() => setPmOpen(false)}
        title="Thêm phương thức thanh toán"
        size="sm"
      >
        <form onSubmit={handleAddPaymentMethod} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tên phương thức *</label>
            <input
              type="text"
              required
              placeholder="VD: Apple Pay, PayPal, Alipay..."
              value={pmName}
              onChange={(e) => setPmName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mã định danh (không dấu)</label>
            <input
              type="text"
              placeholder="VD: apple_pay"
              value={pmCode}
              onChange={(e) => setPmCode(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPmOpen(false)}
              className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              Lưu phương thức
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
