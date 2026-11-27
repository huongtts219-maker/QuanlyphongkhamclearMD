import React, { useState } from 'react';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, Lock, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  auth,
  ensurePersistentAuthSession,
  FIREBASE_PROJECT_ID,
  googleProvider,
} from '../firebase';
import { useClinic } from '../context/ClinicContext';

const HERO_IMG = '/src/assets/images/clinic_login_hero_1795770138121.jpg';
const LAST_EMAIL_KEY = 'clearmd_last_email';

export const LoginScreen: React.FC = () => {
  const { firebaseUser, profile, logout, refreshAuthUser, notify } = useClinic();
  const [email, setEmail] = useState(() => {
    try {
      return window.localStorage.getItem(LAST_EMAIL_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [showReset, setShowReset] = useState(false);

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      await ensurePersistentAuthSession();
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMsg('Không thể đăng nhập bằng Google. Vui lòng thử lại hoặc kiểm tra trình duyệt chặn cửa sổ bật lên.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    setLoading(true);
    try {
      await ensurePersistentAuthSession();
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
      try {
        window.localStorage.setItem(LAST_EMAIL_KEY, trimmedEmail);
      } catch {
        // Ignore storage quota errors
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMsg('Email hoặc mật khẩu không chính xác.');
      } else if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setErrorMsg(
          `Đăng nhập Email/Mật khẩu chưa được bật trong Firebase Console của dự án (${FIREBASE_PROJECT_ID}). Vui lòng dùng nút "Đăng nhập bằng tài khoản Google" cho Chủ phòng khám, sau đó xem hướng dẫn bật Email/Mật khẩu trong mục Cài đặt.`
        );
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Bạn đã thử đăng nhập sai quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.');
      } else {
        setErrorMsg('Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!email.trim()) {
      setErrorMsg('Vui lòng nhập email tài khoản trước khi yêu cầu đặt lại mật khẩu.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      notify('success', 'Đã gửi email đặt lại mật khẩu', `Vui lòng kiểm tra hộp thư ${email.trim()}.`);
      setShowReset(false);
    } catch {
      setErrorMsg('Không thể gửi email đặt lại mật khẩu. Vui lòng kiểm tra lại địa chỉ email.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    try {
      await sendEmailVerification(auth.currentUser);
      notify('success', 'Đã gửi email xác minh', 'Vui lòng mở hộp thư và nhấn liên kết xác nhận.');
    } catch {
      notify('error', 'Không thể gửi email xác minh', 'Vui lòng thử lại sau ít phút.');
    } finally {
      setLoading(false);
    }
  };

  // Screen 1: Logged in via Email/Password but email not verified yet
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen bg-[#F8FAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-5">
            <Mail className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Xác minh địa chỉ email</h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Để bảo vệ dữ liệu bệnh nhân và tài chính phòng khám, tài khoản{' '}
            <span className="font-semibold text-slate-900">{firebaseUser.email}</span> cần xác minh email trước khi truy cập.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                await refreshAuthUser();
                setLoading(false);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Tôi đã xác minh, kiểm tra lại
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleResendVerification}
              className="w-full px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              Gửi lại email xác minh
            </button>
            <button
              type="button"
              onClick={logout}
              className="w-full px-4 py-2 text-sm text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Screen 2: Verified user but account is pending approval or locked
  if (firebaseUser && profile && (!profile.isActive || profile.role === 'pending')) {
    const isLocked = profile.role !== 'pending' && !profile.isActive;
    return (
      <div className="min-h-screen bg-[#F8FAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center mb-5 ${
              isLocked ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'
            }`}
          >
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">
            {isLocked ? 'Tài khoản đã bị khóa' : 'Tài khoản đang chờ cấp quyền'}
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            {isLocked
              ? `Tài khoản ${profile.email} hiện đang bị tạm khóa bởi Chủ phòng khám. Vui lòng liên hệ quản trị viên để được mở lại.`
              : `Tài khoản ${profile.email} đã đăng ký thành công nhưng chưa được Chủ phòng khám cấp quyền nhân viên. Hệ thống không tự động cấp quyền quản trị để đảm bảo an toàn dữ liệu.`}
          </p>
          <div className="mt-6 flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex-1 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              Kiểm tra lại
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white grid grid-cols-1 lg:grid-cols-12">
      {/* Left visual panel */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-teal-950 overflow-hidden">
        {!imgFailed ? (
          <img
            src={HERO_IMG}
            alt="Không gian phòng khám da liễu CLEARMD"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent flex flex-col justify-end p-12 text-white">
          <p className="text-xs font-medium tracking-widest uppercase text-teal-200 mb-3">
            Hệ thống quản trị nội bộ
          </p>
          <h1 className="text-3xl font-bold tracking-tight leading-tight max-w-lg">
            CLEARMD MANAGEMENT
          </h1>
          <p className="text-sm text-slate-200 mt-3 max-w-md leading-relaxed">
            Phần mềm quản lý phòng khám da liễu chuyên biệt cho khách hàng quốc tế: lịch hẹn chuẩn xác, thanh toán đa tiền tệ, thu chi minh bạch và bảo mật theo vai trò.
          </p>
          <div className="mt-8 pt-6 border-t border-white/15 flex items-center gap-6 text-xs text-teal-100">
            <span>Đồng bộ Cloud Firestore</span>
            <span aria-hidden="true">·</span>
            <span>Múi giờ Việt Nam (GMT+7)</span>
            <span aria-hidden="true">·</span>
            <span>Phân quyền bảo mật</span>
          </div>
        </div>
      </div>

      {/* Right login form */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12 bg-white">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <div className="inline-flex items-center gap-2.5 text-teal-800 font-bold text-lg tracking-tight">
              <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center font-bold text-sm">
                CM
              </div>
              <span>CLEARMD MANAGEMENT</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mt-6">Đăng nhập hệ thống</h2>
            <p className="text-sm text-slate-500 mt-1.5">
              Đăng nhập bằng Email của Chủ phòng khám hoặc tài khoản nhân viên đã được cấp quyền.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Primary Google Sign-in */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-medium text-sm rounded-lg transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Đăng nhập bằng tài khoản Google</span>
          </button>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-400">Hoặc đăng nhập bằng Email & Mật khẩu</span>
            </div>
          </div>

          <form onSubmit={handleEmailLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nhanvien@clearmdclinic.vn"
                autoComplete="email"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            {!showReset && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-medium text-slate-700">Mật khẩu</label>
                  <button
                    type="button"
                    onClick={() => setShowReset(true)}
                    className="text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                  >
                    Quên mật khẩu?
                  </button>
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                />
              </div>
            )}

            {showReset ? (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResetPassword}
                  className="flex-1 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
                >
                  Gửi liên kết đặt lại mật khẩu
                </button>
                <button
                  type="button"
                  onClick={() => setShowReset(false)}
                  className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Quay lại
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={loading}
                className="w-full px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-900 font-medium text-sm rounded-lg transition-colors cursor-pointer"
              >
                {loading ? 'Đang xác thực...' : 'Đăng nhập bằng Email'}
              </button>
            )}
          </form>

          <div className="mt-8 p-4 bg-[#F8FAFA] border border-slate-200 rounded-lg text-xs text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
              Tự động duy trì đăng nhập
            </p>
            <p>
              Phiên làm việc được ghi nhớ an toàn trên thiết bị này — bạn chỉ cần đăng nhập 1 lần đầu tiên và sẽ vào thẳng phần mềm ở các lần mở sau cho tới khi nhấn <strong>Đăng xuất</strong>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
