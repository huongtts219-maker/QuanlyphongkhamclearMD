import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  Appointment,
  AuditLogItem,
  CLINIC_ID,
  ClinicSettings,
  CurrencyItem,
  Customer,
  DEFAULT_OWNER_PERMISSIONS,
  EMPTY_PERMISSIONS,
  ExchangeRateItem,
  ExpenseRecord,
  Invoice,
  OWNER_BOOTSTRAP_EMAIL,
  PaymentMethodItem,
  PaymentRecord,
  ServiceItem,
  StaffInvite,
  StaffPermissions,
  UserProfile,
} from '../types';
import { ensureClinicMasterData } from '../services/clinicDb';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ClinicContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  dataLoading: boolean;
  isOwner: boolean;
  hasPermission: (key: keyof StaffPermissions) => boolean;
  logout: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;

  // Live synced Firestore data
  customers: Customer[];
  services: ServiceItem[];
  appointments: Appointment[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  currencies: CurrencyItem[];
  exchangeRates: ExchangeRateItem[];
  currentRatesMap: Record<string, number>;
  paymentMethods: PaymentMethodItem[];
  users: UserProfile[];
  staffInvites: StaffInvite[];
  auditLogs: AuditLogItem[];
  settings: ClinicSettings | null;

  // Notifications & Confirmations
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;
  confirmState: (ConfirmOptions & { resolve: (val: boolean) => void }) | null;
  confirmAction: (options: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (accepted: boolean) => void;
}

const ClinicContext = createContext<ClinicContextValue | null>(null);

export const ClinicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRateItem[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [staffInvites, setStaffInvites] = useState<StaffInvite[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [settings, setSettings] = useState<ClinicSettings | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (val: boolean) => void }) | null>(null);

  const notify = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, title, description }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const confirmAction = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setConfirmState({ ...options, resolve });
    });
  }, []);

  const resolveConfirm = useCallback(
    (accepted: boolean) => {
      if (confirmState) {
        confirmState.resolve(accepted);
        setConfirmState(null);
      }
    },
    [confirmState]
  );

  const logout = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (uid) {
      try {
        window.localStorage.removeItem(`clearmd_profile_${uid}`);
      } catch {
        // Ignore storage errors
      }
    }
    await signOut(auth);
    setProfile(null);
  }, []);

  const refreshAuthUser = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      setFirebaseUser({ ...auth.currentUser });
    }
  }, []);

  // Auth listener & UserProfile bootstrapping
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      setFirebaseUser(user);

      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      // Instantly hydrate cached profile for returning sessions so user never gets bumped to login on reload
      const cacheKey = `clearmd_profile_${user.uid}`;
      try {
        const cachedRaw = window.localStorage.getItem(cacheKey);
        if (cachedRaw) {
          const cachedProfile = JSON.parse(cachedRaw) as UserProfile;
          if (cachedProfile?.uid === user.uid && cachedProfile?.isActive) {
            setProfile(cachedProfile);
            setAuthReady(true);
          }
        }
      } catch {
        // Ignore corrupted cache
      }

      const userRef = doc(db, 'users', user.uid);
      const emailLower = (user.email ?? '').toLowerCase();
      const isBootstrapOwner =
        user.emailVerified && emailLower === OWNER_BOOTSTRAP_EMAIL.toLowerCase();

      if (!user.emailVerified) {
        setProfile({
          id: user.uid,
          uid: user.uid,
          clinicId: CLINIC_ID,
          email: emailLower,
          displayName: user.displayName || emailLower,
          role: 'pending',
          isActive: false,
          permissions: EMPTY_PERMISSIONS,
        });
        setAuthReady(true);
        return;
      }

      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            clinicId: CLINIC_ID,
            email: emailLower,
            displayName: (user.displayName || emailLower.split('@')[0] || 'Người dùng').slice(0, 120),
            role: isBootstrapOwner ? 'owner' : 'pending',
            isActive: isBootstrapOwner,
            permissions: isBootstrapOwner ? DEFAULT_OWNER_PERMISSIONS : EMPTY_PERMISSIONS,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        console.error('Lỗi kiểm tra khởi tạo hồ sơ người dùng:', error);
      }

      // Always attach authoritative live snapshot (auto-recovers after transient offline periods)
      unsubProfile = onSnapshot(
        userRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as Omit<UserProfile, 'id'>;
            const liveProfile: UserProfile = { id: docSnap.id, ...data };
            setProfile(liveProfile);
            try {
              window.localStorage.setItem(cacheKey, JSON.stringify(liveProfile));
            } catch {
              // Ignore storage quota errors
            }
            if (data.role === 'owner' && data.isActive && user.emailVerified) {
              void ensureClinicMasterData(user.uid, data.displayName || 'Chủ phòng khám');
            }
          }
          setAuthReady(true);
        },
        (err) => {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  const isOwner = useMemo(() => {
    if (!firebaseUser?.emailVerified || !profile) return false;
    return profile.role === 'owner' && profile.isActive;
  }, [firebaseUser, profile]);

  const isActiveStaff = useMemo(() => {
    if (!firebaseUser?.emailVerified || !profile) return false;
    return profile.isActive && (profile.role === 'owner' || profile.role === 'receptionist');
  }, [firebaseUser, profile]);

  const hasPermission = useCallback(
    (key: keyof StaffPermissions): boolean => {
      if (isOwner) return true;
      if (!isActiveStaff || !profile) return false;
      return Boolean(profile.permissions?.[key]);
    },
    [isOwner, isActiveStaff, profile]
  );

  // Attach real-time Firestore listeners ONLY when authenticated, verified, and active
  useEffect(() => {
    if (!isActiveStaff) {
      setCustomers([]);
      setServices([]);
      setAppointments([]);
      setInvoices([]);
      setPayments([]);
      setExpenses([]);
      setCurrencies([]);
      setExchangeRates([]);
      setPaymentMethods([]);
      setUsers([]);
      setStaffInvites([]);
      setAuditLogs([]);
      setSettings(null);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubs: (() => void)[] = [];
    const clinicFilter = where('clinicId', '==', CLINIC_ID);

    const watchCollection = <T extends { id: string }>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      onFirst?: () => void
    ) => {
      let loaded = false;
      const q = query(collection(db, colName), clinicFilter);
      const unsub = onSnapshot(
        q,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) })) as T[];
          setter(list);
          if (!loaded) {
            loaded = true;
            onFirst?.();
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, colName);
        }
      );
      unsubs.push(unsub);
    };

    let coreLoaded = 0;
    const markCoreLoaded = () => {
      coreLoaded += 1;
      if (coreLoaded >= 4) setDataLoading(false);
    };

    watchCollection<Customer>('customers', setCustomers, markCoreLoaded);
    watchCollection<ServiceItem>('services', setServices, markCoreLoaded);
    watchCollection<Appointment>('appointments', setAppointments, markCoreLoaded);
    watchCollection<Invoice>('invoices', setInvoices, markCoreLoaded);
    watchCollection<CurrencyItem>('currencies', setCurrencies);
    watchCollection<ExchangeRateItem>('exchange_rates', setExchangeRates);
    watchCollection<PaymentMethodItem>('payment_methods', setPaymentMethods);

    const settingsUnsub = onSnapshot(
      doc(db, 'settings', 'clinic'),
      (snap) => {
        if (snap.exists()) {
          setSettings({ id: snap.id, ...(snap.data() as Omit<ClinicSettings, 'id'>) });
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/clinic');
      }
    );
    unsubs.push(settingsUnsub);

    if (isOwner || hasPermission('canViewPayments') || hasPermission('canRecordPayment')) {
      watchCollection<PaymentRecord>('payments', setPayments);
    } else {
      setPayments([]);
    }

    if (isOwner || hasPermission('canManageExpenses') || hasPermission('canViewReports')) {
      watchCollection<ExpenseRecord>('expenses', setExpenses);
    } else {
      setExpenses([]);
    }

    if (isOwner) {
      watchCollection<UserProfile>('users', setUsers);
      watchCollection<StaffInvite>('staff_invites', setStaffInvites);
      watchCollection<AuditLogItem>('audit_logs', setAuditLogs);
    } else {
      setUsers([]);
      setStaffInvites([]);
      setAuditLogs([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isActiveStaff, isOwner, hasPermission]);

  const currentRatesMap = useMemo(() => {
    const map: Record<string, number> = { VND: 1 };
    const sorted = [...exchangeRates].sort((a, b) =>
      (b.effectiveDate || '').localeCompare(a.effectiveDate || '')
    );
    for (const r of sorted) {
      if (r.isCurrent && map[r.currencyCode] === undefined) {
        map[r.currencyCode] = r.rateToVnd;
      }
    }
    for (const r of sorted) {
      if (map[r.currencyCode] === undefined) {
        map[r.currencyCode] = r.rateToVnd;
      }
    }
    return map;
  }, [exchangeRates]);

  const value: ClinicContextValue = {
    firebaseUser,
    profile,
    authReady,
    dataLoading,
    isOwner,
    hasPermission,
    logout,
    refreshAuthUser,
    customers: useMemo(() => customers.filter((c) => !c.isDeleted), [customers]),
    services,
    appointments: useMemo(() => appointments.filter((a) => !a.isDeleted), [appointments]),
    invoices: useMemo(() => invoices.filter((i) => !i.isDeleted), [invoices]),
    payments,
    expenses: useMemo(() => expenses.filter((e) => !e.isDeleted), [expenses]),
    currencies,
    exchangeRates,
    currentRatesMap,
    paymentMethods: useMemo(
      () => [...paymentMethods].sort((a, b) => a.sortOrder - b.sortOrder),
      [paymentMethods]
    ),
    users,
    staffInvites,
    auditLogs,
    settings,
    toasts,
    notify,
    dismissToast,
    confirmState,
    confirmAction,
    resolveConfirm,
  };

  return <ClinicContext.Provider value={value}>{children}</ClinicContext.Provider>;
};

export function useClinic(): ClinicContextValue {
  const ctx = useContext(ClinicContext);
  if (!ctx) throw new Error('useClinic must be used within ClinicProvider');
  return ctx;
}
