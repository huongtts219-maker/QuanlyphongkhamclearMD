import React, { useMemo, useState } from 'react';
import { Lock, Shield, Unlock, UserPlus } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import {
  DEFAULT_RECEPTIONIST_PERMISSIONS,
  PERMISSION_LABELS,
  StaffPermissions,
  UserProfile,
} from '../types';
import {
  createStaffAccountWithPassword,
  updateStaffProfileAndPermissions,
} from '../services/clinicDb';
import { FIREBASE_PROJECT_ID } from '../firebase';
import { formatDateTimeVn } from '../utils/finance';
import { Modal, StatusLabel } from '../components/ui/CommonUI';

export const AccountsPage: React.FC = () => {
  const { profile, isOwner, users, auditLogs, notify, confirmAction } = useClinic();
  const [subTab, setSubTab] = useState<'users' | 'audit'>('users');

  // Create Staff Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<'owner' | 'receptionist'>('receptionist');
  const [newPerms, setNewPerms] = useState<StaffPermissions>({ ...DEFAULT_RECEPTIONIST_PERMISSIONS });
  const [creating, setCreating] = useState(false);
  const [providerHelpError, setProviderHelpError] = useState('');

  // Edit Permissions Modal
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'owner' | 'receptionist' | 'pending'>('receptionist');
  const [editActive, setEditActive] = useState(true);
  const [editPerms, setEditPerms] = useState<StaffPermissions>({ ...DEFAULT_RECEPTIONIST_PERMISSIONS });
  const [savingEdit, setSavingEdit] = useState(false);

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) => {
        if (a.role === 'owner' && b.role !== 'owner') return -1;
        if (b.role === 'owner' && a.role !== 'owner') return 1;
        return (a.email || a.phone || '').localeCompare(b.email || b.phone || '');
      }),
    [users]
  );

  const sortedLogs = useMemo(
    () =>
      [...auditLogs].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      }),
    [auditLogs]
  );

  if (!isOwner) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <p className="text-base font-semibold text-slate-900">Chỉ Chủ phòng khám mới có quyền truy cập mục này</p>
        <p className="text-sm text-slate-500 mt-1">
          Vui lòng liên hệ Chủ phòng khám để tạo tài khoản hoặc thay đổi phân quyền.
        </p>
      </div>
    );
  }

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setProviderHelpError('');
    if (!newEmail.trim() || newPassword.length < 6 || !newName.trim()) {
      notify('error', 'Thiếu thông tin', 'Nhập đầy đủ họ tên, email và mật khẩu tối thiểu 6 ký tự.');
      return;
    }

    setCreating(true);
    try {
      const res = await createStaffAccountWithPassword({
        email: newEmail,
        password: newPassword,
        displayName: newName,
        phone: newPhone,
        role: newRole,
        permissions: newPerms,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      notify(
        'success',
        `Đã tạo tài khoản ${newName}`,
        res.verificationSent
          ? 'Email xác minh đã được gửi tới hộp thư nhân viên. Sau khi xác minh email, nhân viên có thể đăng nhập ngay.'
          : 'Tài khoản đã được khởi tạo thành công.'
      );
      setCreateOpen(false);
      setNewEmail('');
      setNewPassword('');
      setNewName('');
      setNewPhone('');
      setNewPerms({ ...DEFAULT_RECEPTIONIST_PERMISSIONS });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setProviderHelpError(
          `Tính năng đăng nhập Email/Mật khẩu chưa được bật trong Firebase Console (${FIREBASE_PROJECT_ID}). Vào Firebase Console -> Authentication -> Sign-in method -> Bật "Email/Password", sau đó thử tạo lại. Ngoài ra, nhân viên có thể đăng nhập bằng Google trước, tài khoản sẽ xuất hiện ở trạng thái "Chờ duyệt" để bạn cấp quyền ngay tại đây.`
        );
      } else if (code === 'auth/email-already-in-use') {
        notify('error', 'Email này đã tồn tại trên hệ thống', 'Nếu nhân viên đã đăng nhập bằng Google, hãy cấp quyền trực tiếp trong danh sách tài khoản.');
      } else {
        notify('error', 'Không thể tạo tài khoản nhân viên', err instanceof Error ? err.message : 'Vui lòng thử lại.');
      }
    } finally {
      setCreating(false);
    }
  };

  const openEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setEditName(u.displayName);
    setEditPhone(u.phone ?? '');
    setEditRole(u.role === 'pending' ? 'receptionist' : u.role);
    setEditActive(u.role === 'pending' ? true : u.isActive);
    setEditPerms({
      ...DEFAULT_RECEPTIONIST_PERMISSIONS,
      ...(u.permissions ?? {}),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editingUser) return;
    if (editingUser.uid === profile.uid && (!editActive || editRole !== 'owner')) {
      notify('error', 'Không thể tự khóa hoặc hạ quyền tài khoản Chủ phòng khám đang đăng nhập');
      return;
    }

    setSavingEdit(true);
    try {
      await updateStaffProfileAndPermissions(
        editingUser,
        {
          displayName: editName,
          phone: editPhone,
          role: editRole,
          isActive: editActive,
          permissions: editPerms,
        },
        profile.uid,
        profile.displayName
      );
      notify('success', 'Đã cập nhật tài khoản và phân quyền', editingUser.email || editingUser.phone || editingUser.displayName);
      setEditingUser(null);
    } catch {
      notify('error', 'Không thể cập nhật tài khoản');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickToggleLock = async (u: UserProfile) => {
    if (!profile) return;
    if (u.uid === profile.uid) {
      notify('error', 'Không thể tự khóa tài khoản của chính bạn');
      return;
    }
    const ok = await confirmAction({
      title: u.isActive ? `Khóa tài khoản ${u.displayName}?` : `Mở khóa tài khoản ${u.displayName}?`,
      message: u.isActive
        ? 'Tài khoản bị khóa sẽ lập tức mất quyền truy cập toàn bộ dữ liệu phòng khám.'
        : 'Tài khoản sẽ được khôi phục quyền truy cập theo cấu hình phân quyền hiện tại.',
      confirmLabel: u.isActive ? 'Khóa tài khoản' : 'Mở khóa',
      danger: u.isActive,
    });
    if (!ok) return;
    try {
      await updateStaffProfileAndPermissions(
        u,
        {
          displayName: u.displayName,
          phone: u.phone ?? '',
          role: u.role === 'pending' ? 'receptionist' : u.role,
          isActive: !u.isActive,
          permissions: u.permissions ?? DEFAULT_RECEPTIONIST_PERMISSIONS,
        },
        profile.uid,
        profile.displayName
      );
      notify('success', u.isActive ? 'Đã khóa tài khoản' : 'Đã mở khóa tài khoản', u.email || u.phone || u.displayName);
    } catch {
      notify('error', 'Không thể thay đổi trạng thái tài khoản');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'users' ? 'bg-teal-700 text-white' : 'text-slate-600'
            }`}
          >
            Danh sách tài khoản ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'audit' ? 'bg-teal-700 text-white' : 'text-slate-600'
            }`}
          >
            Nhật ký kiểm toán ({auditLogs.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setProviderHelpError('');
            setCreateOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg whitespace-nowrap cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          Tạo tài khoản nhân viên
        </button>
      </div>

      {subTab === 'users' && (
        <div className="space-y-3">
          <div className="p-3.5 bg-teal-50/70 border border-teal-200/80 rounded-xl text-xs text-teal-950 leading-relaxed">
            <strong>Cấp quyền cho nhân viên đăng nhập bằng SĐT (OTP) hoặc Google:</strong> Nhân viên chỉ cần đăng nhập bằng Số điện thoại (OTP) ở màn hình ngoài; tài khoản sẽ tự động xuất hiện bên dưới với trạng thái <strong>Chờ duyệt</strong> để Chủ phòng khám nhấn <strong>Phân quyền</strong> và mở khóa sử dụng.
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Họ tên</th>
                  <th className="py-3 px-4">Email / Số điện thoại</th>
                  <th className="py-3 px-4">Vai trò</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Số quyền được cấp</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedUsers.map((u) => {
                  const grantedCount =
                    u.role === 'owner'
                      ? Object.keys(PERMISSION_LABELS).length
                      : Object.values(u.permissions ?? {}).filter(Boolean).length;
                  return (
                    <tr key={u.id} className="hover:bg-teal-50/30">
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        {u.displayName}
                        {u.uid === profile?.uid && (
                          <span className="ml-1.5 text-xs font-normal text-teal-700">(Bạn)</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 space-y-0.5">
                        {u.email && <div>{u.email}</div>}
                        {u.phone && <div className="font-mono-num text-slate-700">{u.phone}</div>}
                        {!u.email && !u.phone && <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold">
                        {u.role === 'owner'
                          ? 'Chủ phòng khám'
                          : u.role === 'receptionist'
                          ? 'Nhân viên lễ tân'
                          : 'Chờ cấp quyền'}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel
                          label={u.role === 'pending' ? 'Chờ duyệt' : u.isActive ? 'Đang hoạt động' : 'Đã khóa'}
                          dotClass={u.role === 'pending' ? 'bg-amber-500' : u.isActive ? 'bg-emerald-600' : 'bg-red-600'}
                          textClass={u.role === 'pending' ? 'text-amber-700' : u.isActive ? 'text-emerald-700' : 'text-red-700'}
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600">
                        {grantedCount} / {Object.keys(PERMISSION_LABELS).length} quyền
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5" />
                            Phân quyền
                          </button>
                          {u.uid !== profile?.uid && (
                            <button
                              type="button"
                              onClick={() => handleQuickToggleLock(u)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                                u.isActive
                                  ? 'text-red-700 bg-red-50 hover:bg-red-100'
                                  : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                              }`}
                            >
                              {u.isActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                              {u.isActive ? 'Khóa' : 'Mở khóa'}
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
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Người thực hiện</th>
                  <th className="py-3 px-4">Hành động</th>
                  <th className="py-3 px-4">Chi tiết</th>
                  <th className="py-3 px-4">Lý do</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedLogs.slice(0, 100).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                      {formatDateTimeVn(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {log.performedByName}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-teal-800 whitespace-nowrap">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-700">{log.summary}</td>
                    <td className="py-2.5 px-4 text-slate-500 italic">{log.reason || '—'}</td>
                  </tr>
                ))}
                {sortedLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Chưa có bản ghi kiểm toán nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Staff Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo tài khoản nhân viên mới"
        subtitle="Thiết lập email, mật khẩu riêng và phân quyền chi tiết cho nhân viên lễ tân"
        size="lg"
      >
        <form onSubmit={handleCreateStaff} className="space-y-4">
          {providerHelpError && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 leading-relaxed">
              {providerHelpError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Họ và tên nhân viên *</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="VD: Nguyễn Thị Lan"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Số điện thoại</label>
              <input
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email đăng nhập *</label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="letan1@clearmdclinic.vn"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mật khẩu ban đầu (≥ 6 ký tự) *</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vai trò</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'owner' | 'receptionist')}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
            >
              <option value="receptionist">Nhân viên lễ tân (Phân quyền tùy chọn)</option>
              <option value="owner">Chủ phòng khám (Toàn quyền quản trị)</option>
            </select>
          </div>

          {newRole === 'receptionist' && (
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <p className="text-xs font-semibold text-slate-900">Phân quyền chi tiết cho nhân viên lễ tân</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(Object.keys(PERMISSION_LABELS) as (keyof StaffPermissions)[]).map((key) => (
                  <label key={key} className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newPerms[key]}
                      onChange={(e) => setNewPerms({ ...newPerms, [key]: e.target.checked })}
                      className="mt-0.5 rounded border-slate-300 text-teal-700"
                    />
                    <span className="text-xs">
                      <strong className="block text-slate-800">{PERMISSION_LABELS[key].label}</strong>
                      <span className="text-slate-500">{PERMISSION_LABELS[key].description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {creating ? 'Đang tạo...' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Staff Permissions Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? `Phân quyền tài khoản – ${editingUser.email || editingUser.phone || editingUser.displayName}` : ''}
        size="lg"
      >
        {editingUser && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Họ tên hiển thị</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số điện thoại</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono-num border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vai trò</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as 'owner' | 'receptionist' | 'pending')}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="receptionist">Nhân viên lễ tân</option>
                  <option value="owner">Chủ phòng khám</option>
                  <option value="pending">Chờ duyệt (chưa cấp quyền)</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Cho phép tài khoản hoạt động
                </label>
              </div>
            </div>

            {editRole === 'receptionist' && (
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                <p className="text-xs font-semibold text-slate-900">Quyền truy cập được phép</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(Object.keys(PERMISSION_LABELS) as (keyof StaffPermissions)[]).map((key) => (
                    <label key={key} className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editPerms[key])}
                        onChange={(e) => setEditPerms({ ...editPerms, [key]: e.target.checked })}
                        className="mt-0.5 rounded border-slate-300 text-teal-700"
                      />
                      <span className="text-xs">
                        <strong className="block text-slate-800">{PERMISSION_LABELS[key].label}</strong>
                        <span className="text-slate-500">{PERMISSION_LABELS[key].description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                {savingEdit ? 'Đang lưu...' : 'Lưu phân quyền'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
