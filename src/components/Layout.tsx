import React, { useMemo, useState } from 'react';
import { updatePassword } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  CalendarDays,
  CreditCard,
  FileWarning,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import { useClinic } from '../context/ClinicContext';
import { APPOINTMENT_STATUS_META, NavTab } from '../types';
import { getVietnamDateIso, getVietnamTimeHm, timeToMinutes } from '../utils/finance';
import { Modal } from './ui/CommonUI';

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
}

export const Layout: React.FC<{
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  children: React.ReactNode;
}> = ({ activeTab, onSelectTab, children }) => {
  const { profile, isOwner, hasPermission, appointments, settings, logout, notify } = useClinic();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const navItems: NavItem[] = useMemo(
    () => [
      { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard, visible: true },
      { id: 'appointments', label: 'Lịch hẹn', icon: CalendarDays, visible: true },
      { id: 'customers', label: 'Khách hàng', icon: Users, visible: true },
      { id: 'services', label: 'Dịch vụ', icon: Sparkles, visible: true },
      {
        id: 'payments',
        label: 'Thanh toán',
        icon: CreditCard,
        visible: isOwner || hasPermission('canViewPayments') || hasPermission('canRecordPayment'),
      },
      {
        id: 'cashbook',
        label: 'Thu chi',
        icon: Wallet,
        visible: isOwner || hasPermission('canManageExpenses') || hasPermission('canViewReports'),
      },
      {
        id: 'debts',
        label: 'Công nợ',
        icon: FileWarning,
        visible: isOwner || hasPermission('canViewPayments') || hasPermission('canRecordPayment'),
      },
      {
        id: 'reports',
        label: 'Báo cáo',
        icon: BarChart3,
        visible: isOwner || hasPermission('canViewReports'),
      },
      { id: 'accounts', label: 'Quản lý tài khoản', icon: UserCog, visible: isOwner },
      { id: 'settings', label: 'Cài đặt', icon: Settings, visible: true },
    ],
    [isOwner, hasPermission]
  );

  // Upcoming appointments reminder (today, booked/confirmed/arrived, upcoming or within reminder window)
  const upcomingReminders = useMemo(() => {
    const today = getVietnamDateIso();
    const nowMins = timeToMinutes(getVietnamTimeHm());
    const windowMins = settings?.reminderMinutesBefore ?? 60;

    return appointments
      .filter((a) => {
        if (a.appointmentDate !== today) return false;
        if (!['booked', 'confirmed', 'arrived'].includes(a.status)) return false;
        const startMins = timeToMinutes(a.startTime);
        return startMins >= nowMins - 15 && startMins <= nowMins + Math.max(windowMins, 240);
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [appointments, settings]);

  const currentNav = navItems.find((item) => item.id === activeTab);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      notify('error', 'Mật khẩu quá ngắn', 'Mật khẩu mới cần tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      notify('error', 'Mật khẩu không khớp', 'Vui lòng nhập lại mật khẩu xác nhận giống nhau.');
      return;
    }
    if (!auth.currentUser) return;
    setChangingPass(true);
    try {
      await updatePassword(auth.currentUser, newPassword);
      notify('success', 'Đã đổi mật khẩu thành công');
      setPasswordModalOpen(false);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/requires-recent-login') {
        notify('warning', 'Cần đăng nhập lại', 'Vì lý do bảo mật, vui lòng đăng xuất rồi đăng nhập lại trước khi đổi mật khẩu.');
      } else {
        notify('error', 'Không thể đổi mật khẩu', 'Tài khoản đăng nhập bằng Google hoặc Số điện thoại (OTP) không sử dụng mật khẩu riêng.');
      }
    } finally {
      setChangingPass(false);
    }
  };

  const renderNavList = (closeMobile?: boolean) => (
    <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
      {navItems
        .filter((item) => item.visible)
        .map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                if (closeMobile) setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-700 hover:bg-teal-50/80 hover:text-teal-900'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFA] flex">
      {/* Desktop fixed left sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30 no-print">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-100 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center font-bold text-xs shrink-0">
            CM
          </div>
          <span className="font-bold text-slate-900 tracking-tight text-sm whitespace-nowrap">
            CLEARMD MANAGEMENT
          </span>
        </div>

        {renderNavList()}

        <div className="p-4 border-t border-slate-100 shrink-0">
          <div className="mb-3">
            <p className="text-sm font-semibold text-slate-900 truncate">{profile?.displayName}</p>
            <p className="text-xs text-slate-500 truncate">
              {profile?.role === 'owner' ? 'Chủ phòng khám' : 'Nhân viên lễ tân'} · {profile?.email || profile?.phone}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPasswordModalOpen(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Đổi mật khẩu
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              title="Đăng xuất"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col shadow-xl z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center font-bold text-xs">
                  CM
                </div>
                <span className="font-bold text-slate-900 text-sm">CLEARMD</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Đóng menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavList(true)}
            <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{profile?.displayName}</p>
                <p className="text-xs text-slate-500 truncate">
                  {profile?.role === 'owner' ? 'Chủ phòng khám' : 'Nhân viên lễ tân'}
                  {(profile?.email || profile?.phone) ? ` · ${profile?.email || profile?.phone}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="px-3 py-2 text-xs font-medium text-red-700 bg-red-50 rounded-lg cursor-pointer shrink-0"
              >
                Đăng xuất
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Mở menu điều hướng"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {currentNav?.label ?? 'CLEARMD MANAGEMENT'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Appointment reminder popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setReminderOpen((prev) => !prev)}
                className="relative inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-[#F8FAFA] hover:bg-teal-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Bell className="w-4 h-4 text-teal-700" />
                <span className="hidden sm:inline">Nhắc lịch hẹn</span>
                {upcomingReminders.length > 0 && (
                  <span className="font-mono-num text-xs font-semibold text-teal-800">
                    ({upcomingReminders.length})
                  </span>
                )}
              </button>

              {reminderOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setReminderOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-20 p-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <p className="text-sm font-semibold text-slate-900">Lịch hẹn sắp đến hôm nay</p>
                      <button
                        type="button"
                        onClick={() => {
                          setReminderOpen(false);
                          onSelectTab('appointments');
                        }}
                        className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                      >
                        Xem tất cả
                      </button>
                    </div>
                    {upcomingReminders.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6 text-center">
                        Không có lịch hẹn nào sắp đến trong khung giờ tiếp theo hôm nay.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto mt-1">
                        {upcomingReminders.map((appt) => {
                          const meta = APPOINTMENT_STATUS_META[appt.status];
                          return (
                            <button
                              key={appt.id}
                              type="button"
                              onClick={() => {
                                setReminderOpen(false);
                                onSelectTab('appointments');
                              }}
                              className="w-full text-left py-2.5 hover:bg-slate-50 rounded-md px-2 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-slate-900 truncate">
                                  {appt.customerName}
                                </span>
                                <span className="font-mono-num text-xs font-semibold text-teal-800 shrink-0">
                                  {appt.startTime} - {appt.endTime}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5 truncate">
                                {appt.serviceName} · {appt.providerName} · <span className={meta.textClass}>{meta.label}</span>
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto print-full">
          {children}
        </main>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Đổi mật khẩu tài khoản"
        subtitle="Áp dụng cho tài khoản đăng nhập bằng Email & Mật khẩu"
        size="sm"
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Mật khẩu mới</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 6 ký tự"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Xác nhận mật khẩu mới</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              required
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPasswordModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={changingPass}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {changingPass ? 'Đang lưu...' : 'Lưu mật khẩu mới'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
