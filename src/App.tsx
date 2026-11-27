import React, { useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { LoginScreen } from './components/LoginScreen';
import { Layout } from './components/Layout';
import { ConfirmDialog, ToastContainer } from './components/ui/CommonUI';
import { NavTab } from './types';
import { DashboardPage } from './pages/DashboardPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { CustomersPage } from './pages/CustomersPage';
import { ServicesPage } from './pages/ServicesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { CashbookPage } from './pages/CashbookPage';
import { DebtsPage } from './pages/DebtsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AccountsPage } from './pages/AccountsPage';
import { SettingsPage } from './pages/SettingsPage';

const AppShell: React.FC = () => {
  const { firebaseUser, profile, authReady, dataLoading, isOwner, hasPermission } = useClinic();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFA] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-lg bg-teal-700 text-white font-bold text-sm flex items-center justify-center mx-auto">
            CM
          </div>
          <p className="text-sm text-slate-600">Đang kết nối hệ thống CLEARMD MANAGEMENT...</p>
        </div>
      </div>
    );
  }

  const isAuthorized =
    Boolean(firebaseUser?.emailVerified || (firebaseUser?.phoneNumber && firebaseUser.phoneNumber.length >= 8)) &&
    Boolean(profile?.isActive) &&
    (profile?.role === 'owner' || profile?.role === 'receptionist');

  if (!isAuthorized) {
    return (
      <>
        <LoginScreen />
        <ToastContainer />
      </>
    );
  }

  const renderPage = () => {
    if (dataLoading) {
      return (
        <div className="space-y-4">
          <div className="h-14 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      );
    }

    switch (activeTab) {
      case 'dashboard':
        return <DashboardPage onNavigate={setActiveTab} />;
      case 'appointments':
        return <AppointmentsPage />;
      case 'customers':
        return <CustomersPage />;
      case 'services':
        return <ServicesPage />;
      case 'payments':
        return isOwner || hasPermission('canViewPayments') || hasPermission('canRecordPayment') ? (
          <PaymentsPage />
        ) : (
          <DashboardPage onNavigate={setActiveTab} />
        );
      case 'cashbook':
        return isOwner || hasPermission('canManageExpenses') || hasPermission('canViewReports') ? (
          <CashbookPage />
        ) : (
          <DashboardPage onNavigate={setActiveTab} />
        );
      case 'debts':
        return isOwner || hasPermission('canViewPayments') || hasPermission('canRecordPayment') ? (
          <DebtsPage />
        ) : (
          <DashboardPage onNavigate={setActiveTab} />
        );
      case 'reports':
        return isOwner || hasPermission('canViewReports') ? (
          <ReportsPage />
        ) : (
          <DashboardPage onNavigate={setActiveTab} />
        );
      case 'accounts':
        return isOwner ? <AccountsPage /> : <DashboardPage onNavigate={setActiveTab} />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage onNavigate={setActiveTab} />;
    }
  };

  return (
    <>
      <Layout activeTab={activeTab} onSelectTab={setActiveTab}>
        {renderPage()}
      </Layout>
      <ConfirmDialog />
      <ToastContainer />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ClinicProvider>
        <AppShell />
      </ClinicProvider>
    </ErrorBoundary>
  );
}
