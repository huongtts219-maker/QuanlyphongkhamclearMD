import React, { useEffect, useRef, useState } from 'react';
import {
  ConfirmationResult,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth, FIREBASE_PROJECT_ID, googleProvider } from '../firebase';
import { useClinic } from '../context/ClinicContext';

const HERO_IMG = '/src/assets/images/clinic_login_hero_1795770138121.jpg';
const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;

const COUNTRY_CODES = [
  { code: '+84', label: '+84 (VN)' },
  { code: '+1', label: '+1 (US/CA)' },
  { code: '+82', label: '+82 (KR)' },
  { code: '+81', label: '+81 (JP)' },
  { code: '+44', label: '+44 (UK)' },
  { code: '+61', label: '+61 (AU)' },
  { code: '+65', label: '+65 (SG)' },
  { code: '+33', label: '+33 (FR)' },
  { code: '+49', label: '+49 (DE)' },
  { code: '+39', label: '+39 (IT)' },
];

function normalizePhoneToE164(rawInput: string, countryCode: string): string {
  const cleaned = rawInput.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return '+' + cleaned.slice(1).replace(/\D/g, '');
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  const localDigits = digits.startsWith('0') ? digits.slice(1) : digits;
  return `${countryCode}${localDigits}`;
}

export const LoginScreen: React.FC = () => {
  const { firebaseUser, profile, logout, refreshAuthUser, notify } = useClinic();
  const [authMethod, setAuthMethod] = useState<'phone' | 'email'>('phone');

  // Email/Password state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showReset, setShowReset] = useState(false);

  // Phone OTP state
  const [countryCode, setCountryCode] = useState('+84');
  const [phoneInput, setPhoneInput] = useState('');
  const [formattedPhone, setFormattedPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  // Shared UI state
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const clearRecaptcha = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore cleanup errors if container already removed
      }
      recaptchaVerifierRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearRecaptcha();
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const getOrCreateRecaptcha = (): RecaptchaVerifier => {
    clearRecaptcha();
    const verifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
      size: 'invisible',
      'expired-callback': () => {
        clearRecaptcha();
      },
    });
    recaptchaVerifierRef.current = verifier;
    return verifier;
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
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

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg('');
    const e164 = normalizePhoneToE164(phoneInput, countryCode);
    if (!e164 || e164.length < 10 || e164.length > 16) {
      setErrorMsg('Số điện thoại không hợp lệ. Vui lòng nhập đúng số điện thoại (VD: 0901 234 567 hoặc +84901234567).');
      return;
    }

    setLoading(true);
    try {
      auth.languageCode = 'vi';
      const verifier = getOrCreateRecaptcha();
      const result = await signInWithPhoneNumber(auth, e164, verifier);
      setConfirmationResult(result);
      setFormattedPhone(e164);
      setOtpCode('');
      setResendCooldown(60);
      notify('success', 'Đã gửi mã xác thực OTP', `Vui lòng kiểm tra tin nhắn SMS gửi tới ${e164}.`);
    } catch (err: unknown) {
      clearRecaptcha();
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setErrorMsg(
          `Đăng nhập bằng Số điện thoại (SMS OTP) chưa được bật trên Firebase Console (${FIREBASE_PROJECT_ID}). Vào ${FIREBASE_AUTH_PROVIDERS_URL} → bật nhà cung cấp "Phone", sau đó thử lại.`
        );
      } else if (code === 'auth/billing-not-enabled') {
        setErrorMsg(
          'Firebase yêu cầu nâng cấp gói Blaze để gửi SMS thật, hoặc bạn có thể thêm số điện thoại thử nghiệm miễn phí (kèm mã OTP cố định) tại Firebase Console → Authentication → Sign-in method → Phone → Phone numbers for testing.'
        );
      } else if (code === 'auth/invalid-phone-number') {
        setErrorMsg('Định dạng số điện thoại không hợp lệ. Vui lòng kiểm tra lại mã quốc gia và số điện thoại.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Số điện thoại này đã gửi quá nhiều yêu cầu OTP. Vui lòng thử lại sau ít phút.');
      } else if (code === 'auth/captcha-check-failed' || code === 'auth/unauthorized-domain') {
        setErrorMsg(
          'Tên miền hiện tại chưa được cấp phép reCAPTCHA/OTP hoặc xác minh bảo mật thất bại. Vui lòng kiểm tra Authorized domains trong Firebase Console hoặc thử tải lại trang.'
        );
      } else {
        setErrorMsg('Không thể gửi mã OTP. Vui lòng kiểm tra số điện thoại và cài đặt Phone Authentication trên Firebase.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanOtp = otpCode.trim().replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setErrorMsg('Vui lòng nhập đủ 6 chữ số của mã OTP.');
      return;
    }
    if (!confirmationResult) {
      setErrorMsg('Phiên xác thực đã hết hạn. Vui lòng gửi lại mã OTP.');
      return;
    }

    setLoading(true);
    try {
      await confirmationResult.confirm(cleanOtp);
      clearRecaptcha();
      notify('success', 'Xác thực số điện thoại thành công');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/invalid-verification-code') {
        setErrorMsg('Mã OTP không chính xác. Vui lòng kiểm tra lại tin nhắn SMS.');
      } else if (code === 'auth/code-expired') {
        setErrorMsg('Mã OTP đã hết hạn. Vui lòng nhấn "Gửi lại mã OTP".');
      } else {
        setErrorMsg('Xác thực OTP thất bại. Vui lòng thử lại.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMsg('Email hoặc mật khẩu không chính xác.');
      } else if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setErrorMsg(
          `Đăng nhập Email/Mật khẩu chưa được bật trong Firebase Console của dự án (${FIREBASE_PROJECT_ID}). Vui lòng dùng nút "Đăng nhập bằng tài khoản Google" cho Chủ phòng khám, sau đó xem hướng dẫn bật trong mục Cài đặt.`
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

  // Screen 1: Logged in via Email/Password without verified email (Phone OTP users are already verified via SMS)
  if (firebaseUser && !firebaseUser.emailVerified && !firebaseUser.phoneNumber) {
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

  // Screen 2: Verified user (Google, Email, or Phone OTP) but account is pending approval or locked
  if (firebaseUser && profile && (!profile.isActive || profile.role === 'pending')) {
    const isLocked = profile.role !== 'pending' && !profile.isActive;
    const accountIdentifier = profile.email || profile.phone || firebaseUser.phoneNumber || profile.displayName;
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
              ? `Tài khoản ${accountIdentifier} hiện đang bị tạm khóa bởi Chủ phòng khám. Vui lòng liên hệ quản trị viên để được mở lại.`
              : `Tài khoản ${accountIdentifier} đã xác thực thành công nhưng chưa được Chủ phòng khám cấp quyền nhân viên. Vui lòng báo Chủ phòng khám vào mục "Quản lý tài khoản" để phê duyệt và phân quyền.`}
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
          <div className="mb-7">
            <div className="inline-flex items-center gap-2.5 text-teal-800 font-bold text-lg tracking-tight">
              <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center font-bold text-sm">
                CM
              </div>
              <span>CLEARMD MANAGEMENT</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mt-5">Đăng nhập hệ thống</h2>
            <p className="text-sm text-slate-500 mt-1.5">
              Sử dụng Số điện thoại (OTP), tài khoản Google hoặc Email đã được cấp quyền.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs sm:text-sm text-red-800 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {/* Method Switcher Tabs */}
          <div className="grid grid-cols-2 p-1 bg-[#F8FAFA] border border-slate-200 rounded-lg mb-5">
            <button
              type="button"
              onClick={() => {
                setAuthMethod('phone');
                setErrorMsg('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                authMethod === 'phone'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              Số điện thoại (OTP)
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMethod('email');
                setErrorMsg('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                authMethod === 'email'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              Email & Mật khẩu
            </button>
          </div>

          {/* Invisible reCAPTCHA mount container for Firebase Phone Auth */}
          <div id="recaptcha-container" />

          {/* TAB 1: Phone Number + SMS OTP */}
          {authMethod === 'phone' && (
            <div>
              {!confirmationResult ? (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Số điện thoại đăng nhập
                    </label>
                    <div className="flex gap-2">
                      <select
                        aria-label="Mã quốc gia"
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value)}
                        className="w-28 shrink-0 px-2.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="0901 234 567"
                        autoComplete="tel"
                        className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-1.5">
                      Nhập số điện thoại Việt Nam (bắt đầu bằng 0) hoặc số quốc tế; hệ thống tự động chuẩn hóa mã vùng.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-medium text-sm rounded-lg transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span>{loading ? 'Đang gửi mã OTP...' : 'Gửi mã xác thực OTP'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="p-3.5 bg-teal-50/70 border border-teal-200 rounded-lg text-xs text-teal-900">
                    Mã OTP gồm 6 chữ số đã được gửi tới số{' '}
                    <strong className="font-mono-num">{formattedPhone}</strong>.
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Nhập mã OTP (6 chữ số)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      autoComplete="one-time-code"
                      autoFocus
                      className="w-full px-4 py-3 text-center text-lg tracking-[0.4em] font-mono-num font-bold border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || otpCode.length < 6}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-medium text-sm rounded-lg transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{loading ? 'Đang xác nhận...' : 'Xác nhận mã OTP & Đăng nhập'}</span>
                  </button>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmationResult(null);
                        setOtpCode('');
                        setErrorMsg('');
                        clearRecaptcha();
                      }}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Đổi số điện thoại
                    </button>

                    <button
                      type="button"
                      disabled={loading || resendCooldown > 0}
                      onClick={() => handleSendOtp()}
                      className="text-teal-700 hover:text-teal-800 disabled:text-slate-400 font-medium cursor-pointer"
                    >
                      {resendCooldown > 0 ? `Gửi lại sau ${resendCooldown}s` : 'Gửi lại mã OTP'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: Email & Password */}
          {authMethod === 'email' && (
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
                  className="w-full px-4 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-medium text-sm rounded-lg transition-colors cursor-pointer"
                >
                  {loading ? 'Đang xác thực...' : 'Đăng nhập bằng Email'}
                </button>
              )}
            </form>
          )}

          {/* Divider + Google Sign-in */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-400">Hoặc tiếp tục với</span>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-white hover:bg-slate-50 disabled:opacity-60 border border-slate-300 text-slate-900 font-medium text-sm rounded-lg transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-teal-700" />
            <span>Đăng nhập bằng tài khoản Google</span>
          </button>

          <div className="mt-7 p-4 bg-[#F8FAFA] border border-slate-200 rounded-lg text-xs text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
              Chính sách bảo mật phòng khám
            </p>
            <p>
              Nhân viên đăng nhập lần đầu bằng Số điện thoại hoặc Google sẽ ở trạng thái <strong>Chờ duyệt</strong> cho tới khi Chủ phòng khám cấp quyền trong mục Quản lý tài khoản.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
