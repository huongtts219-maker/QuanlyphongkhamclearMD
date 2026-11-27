import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, Pencil, Plus } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { ServiceItem } from '../types';
import { createService, updateService } from '../services/clinicDb';
import { formatVnd, generateNextCode } from '../utils/finance';
import { EmptyState, Modal, SearchInput, StatusLabel } from '../components/ui/CommonUI';

interface ServiceFormState {
  name: string;
  description: string;
  defaultPriceVnd: string;
  durationMinutes: string;
  isActive: boolean;
}

const EMPTY_SERVICE: ServiceFormState = {
  name: '',
  description: '',
  defaultPriceVnd: '2000000',
  durationMinutes: '60',
  isActive: true,
};

export const ServicesPage: React.FC = () => {
  const { profile, isOwner, services, notify, confirmAction } = useClinic();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'hidden'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [form, setForm] = useState<ServiceFormState>(EMPTY_SERVICE);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services
      .filter((s) => {
        if (statusFilter === 'active' && !s.isActive) return false;
        if (statusFilter === 'hidden' && s.isActive) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          (s.description ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [services, search, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_SERVICE);
    setModalOpen(true);
  };

  const openEdit = (svc: ServiceItem) => {
    setEditing(svc);
    setForm({
      name: svc.name,
      description: svc.description ?? '',
      defaultPriceVnd: String(svc.defaultPriceVnd),
      durationMinutes: String(svc.durationMinutes),
      isActive: svc.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner) return;
    const price = Math.round(Number(form.defaultPriceVnd));
    const duration = Math.round(Number(form.durationMinutes));
    if (!form.name.trim()) {
      notify('error', 'Thiếu tên dịch vụ');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      notify('error', 'Giá mặc định không hợp lệ');
      return;
    }
    if (!Number.isFinite(duration) || duration < 5) {
      notify('error', 'Thời lượng phải từ 5 phút trở lên');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateService(
          editing.id,
          editing.code,
          {
            name: form.name,
            description: form.description,
            defaultPriceVnd: price,
            durationMinutes: duration,
            isActive: form.isActive,
          },
          profile.uid,
          profile.displayName
        );
        notify('success', 'Đã cập nhật dịch vụ', `${form.name} (không làm thay đổi hóa đơn cũ)`);
      } else {
        const nextCode = generateNextCode(
          'DV',
          services.map((s) => s.code),
          3
        );
        await createService(
          {
            code: nextCode,
            name: form.name,
            description: form.description,
            defaultPriceVnd: price,
            durationMinutes: duration,
            isActive: form.isActive,
          },
          profile.uid,
          profile.displayName
        );
        notify('success', 'Đã thêm dịch vụ mới', `${form.name} (${nextCode})`);
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Không thể lưu dịch vụ');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (svc: ServiceItem) => {
    if (!profile || !isOwner) return;
    const ok = await confirmAction({
      title: svc.isActive ? `Ẩn dịch vụ "${svc.name}"?` : `Kích hoạt lại dịch vụ "${svc.name}"?`,
      message: svc.isActive
        ? 'Dịch vụ bị ẩn sẽ không hiển thị khi đặt lịch mới nhưng toàn bộ lịch hẹn và hóa đơn cũ vẫn được giữ nguyên.'
        : 'Dịch vụ sẽ hiển thị trở lại trong danh sách đặt lịch hẹn.',
      confirmLabel: svc.isActive ? 'Ẩn dịch vụ' : 'Kích hoạt lại',
    });
    if (!ok) return;
    try {
      await updateService(
        svc.id,
        svc.code,
        {
          name: svc.name,
          description: svc.description ?? '',
          defaultPriceVnd: svc.defaultPriceVnd,
          durationMinutes: svc.durationMinutes,
          isActive: !svc.isActive,
        },
        profile.uid,
        profile.displayName
      );
      notify('success', svc.isActive ? 'Đã ẩn dịch vụ' : 'Đã kích hoạt dịch vụ', svc.name);
    } catch {
      notify('error', 'Không thể cập nhật trạng thái dịch vụ');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 max-w-2xl">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo mã hoặc tên dịch vụ..."
            className="flex-1"
          />
          <div className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-lg self-start">
            {(
              [
                ['all', 'Tất cả'],
                ['active', 'Đang hoạt động'],
                ['hidden', 'Đã ẩn'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === k ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {isOwner && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm dịch vụ
          </button>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Giá dịch vụ tại đây là giá niêm yết mặc định và có thể điều chỉnh linh hoạt cho từng khách khi lập hóa đơn. Thay đổi bảng giá không làm thay đổi các hóa đơn đã phát sinh trước đó.
      </p>

      {filtered.length === 0 ? (
        <EmptyState
          title="Chưa có dịch vụ nào phù hợp"
          description="Thêm các dịch vụ da liễu (Laser, Điều trị mụn, Chăm sóc da, Điều trị nám, Peel da...) để sử dụng khi đặt lịch."
          actionLabel={isOwner ? 'Thêm dịch vụ mới' : undefined}
          onAction={isOwner ? openCreate : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFA] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Mã DV</th>
                  <th className="py-3 px-4">Tên dịch vụ</th>
                  <th className="py-3 px-4">Mô tả</th>
                  <th className="py-3 px-4 text-right">Thời lượng</th>
                  <th className="py-3 px-4 text-right">Giá mặc định (VND)</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  {isOwner && <th className="py-3 px-4 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((svc) => (
                  <tr key={svc.id} className="hover:bg-teal-50/35 transition-colors">
                    <td className="py-3.5 px-4 font-mono-num text-xs font-semibold text-teal-800 whitespace-nowrap">
                      {svc.code}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {svc.name}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-md">
                      {svc.description || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {svc.durationMinutes} phút
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                      {formatVnd(svc.defaultPriceVnd)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusLabel
                        label={svc.isActive ? 'Đang hoạt động' : 'Đã ẩn'}
                        dotClass={svc.isActive ? 'bg-emerald-600' : 'bg-slate-400'}
                        textClass={svc.isActive ? 'text-emerald-700' : 'text-slate-500'}
                      />
                    </td>
                    {isOwner && (
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(svc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(svc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer"
                          >
                            {svc.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            {svc.isActive ? 'Ẩn' : 'Hiện'}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Chỉnh sửa dịch vụ (${editing.code})` : 'Thêm dịch vụ mới'}
        subtitle="Thiết lập giá niêm yết mặc định bằng VND"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Tên dịch vụ *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="VD: Laser Pico, Điều trị mụn, Chăm sóc da..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Giá mặc định (VND) *</label>
              <input
                type="number"
                min={0}
                step={50000}
                required
                value={form.defaultPriceVnd}
                onChange={(e) => setForm({ ...form, defaultPriceVnd: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Thời lượng dự kiến (phút) *</label>
              <input
                type="number"
                min={5}
                max={600}
                step={5}
                required
                value={form.durationMinutes}
                onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Mô tả chi tiết</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Mô tả quy trình, chỉ định và lưu ý của dịch vụ..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Đang hoạt động (cho phép chọn khi đặt lịch)
          </label>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {saving ? 'Đang lưu...' : 'Lưu dịch vụ'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
