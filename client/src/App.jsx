import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { FullScreenLoader, GuestOnly, RequireAuth, RequireFullAccess, RequirePermission, RequireRole } from '@/components/auth/guards';
import { AdminLayout, AuthLayout, CompanyLayout, EmployeeLayout } from '@/layouts';
import { loadPublicSettings, refreshSession } from '@/lib/api';
import { homePathFor, useAuthStore } from '@/stores/auth';
import { ForbiddenPage, NotFoundPage } from '@/pages/ErrorPages';

const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/pages/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const TokenPasswordPage = lazy(() => import('@/features/auth/pages/TokenPasswordPage'));
const VerifyEmailPage = lazy(() => import('@/features/auth/pages/VerifyEmailPage'));
const AdminDashboardPage = lazy(() => import('@/features/admin/dashboard/AdminDashboardPage'));
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage'));
const EmployeesPage = lazy(() => import('@/features/users/EmployeesPage'));
const EmployeePage = lazy(() => import('@/features/users/EmployeePage'));
const RolesPage = lazy(() => import('@/features/roles/RolesPage'));
const FirmSettingsPage = lazy(() => import('@/features/firm/FirmSettingsPage'));
const AttendancePage = lazy(() => import('@/features/attendance/AttendancePage'));
const LeavePage = lazy(() => import('@/features/leave/LeavePage'));
const ClientsPage = lazy(() => import('@/features/clients/ClientsPage'));
const ClientPage = lazy(() => import('@/features/clients/ClientPage').then((m) => ({ default: m.ClientPage })));
const NewClientPage = lazy(() => import('@/features/clients/ClientPage').then((m) => ({ default: m.NewClientPage })));
const TasksPage = lazy(() => import('@/features/tasks/TasksPage'));
const CalendarPage = lazy(() => import('@/features/tasks/CalendarPage'));
const TimesheetPage = lazy(() => import('@/features/timesheet/TimesheetPage'));
const BillingPage = lazy(() => import('@/features/billing/BillingPage'));
const InvoicePage = lazy(() => import('@/features/billing/InvoicePage').then((m) => ({ default: m.InvoicePage })));
const NewInvoicePage = lazy(() => import('@/features/billing/InvoicePage').then((m) => ({ default: m.NewInvoicePage })));
const PayrollPage = lazy(() => import('@/features/payroll/PayrollPage'));
const PayRunPage = lazy(() => import('@/features/payroll/PayRunPage'));
const DrivePage = lazy(() => import('@/features/drive/DrivePage'));
const LettersPage = lazy(() => import('@/features/letters/LettersPage'));
const LetterPage = lazy(() => import('@/features/letters/LetterPage'));
const NewLetterPage = lazy(() => import('@/features/letters/NewLetterPage'));
const PlanPage = lazy(() => import('@/features/plan/PlanPage'));
const PlansPage = lazy(() => import('@/features/admin/plans/PlansPage'));
const PlanFormPage = lazy(() => import('@/features/admin/plans/PlanFormPage'));
const CouponsPage = lazy(() => import('@/features/admin/plans/CouponsPage'));
const CompaniesPage = lazy(() => import('@/features/admin/companies/CompaniesPage'));
const CompanyDetailPage = lazy(() => import('@/features/admin/companies/CompanyDetailPage'));
const PaymentsPage = lazy(() => import('@/features/admin/payments/PaymentsPage'));
const SettingsPage = lazy(() => import('@/features/admin/settings/SettingsPage'));
const AuditLogPage = lazy(() => import('@/features/admin/audit/AuditLogPage'));
const ReportsPage = lazy(() => import('@/features/admin/reports/ReportsPage'));
const UsersPage = lazy(() => import('@/features/admin/users/UsersPage'));

const AuthShell = () => (
  <AuthLayout>
    <Outlet />
  </AuthLayout>
);

/** Pages that work the same in the company and the employee panel: [module, permission, path, page]. */
const FIRM_PAGES = [
  ['roles', 'roles.view', 'roles', RolesPage],
  ['settings', 'settings.view', 'settings', FirmSettingsPage],
  ['attendance', 'attendance.view', 'attendance', AttendancePage],
  ['leave', 'leave.view', 'leave', LeavePage],
  ['clients', 'clients.view', 'clients', ClientsPage],
  ['clients', 'clients.create', 'clients/new', NewClientPage],
  ['clients', 'clients.view', 'clients/:id', ClientPage],
  ['tasks', 'tasks.view', 'tasks', TasksPage],
  ['tasks', 'tasks.view', 'calendar', CalendarPage],
  ['timesheet', 'timesheet.view', 'timesheet', TimesheetPage],
  ['payroll', 'payroll.view', 'payroll', PayrollPage],
  ['payroll', 'payroll.view', 'payroll/:id', PayRunPage],
  ['billing', 'billing.view', 'billing', BillingPage],
  ['billing', 'billing.create', 'billing/new', NewInvoicePage],
  ['billing', 'billing.view', 'billing/:id', InvoicePage],
  ['drive', 'drive.view', 'drive', DrivePage],
  ['letters', 'letters.view', 'letters', LettersPage],
  ['letters', 'letters.generate', 'letters/new', NewLetterPage],
  ['letters', 'letters.view', 'letters/:id', LetterPage],
];
const firmRoutes = () =>
  FIRM_PAGES.map(([module, permission, path, Page]) => (
    <Route key={path} element={<RequirePermission module={module} permission={permission} />}>
      <Route path={path} element={<Page />} />
    </Route>
  ));

function RootRedirect() {
  const { status, user } = useAuthStore();
  if (status === 'loading') return <FullScreenLoader />;
  return <Navigate to={status === 'authenticated' ? homePathFor(user.role) : '/login'} replace />;
}

export default function App() {
  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    // Settings first, so the first page already shows the right app name and date format.
    loadPublicSettings().finally(() => refreshSession().catch(() => {}));
  }, []);

  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Routes>
        <Route path="/" element={<RootRedirect />} />

        <Route element={<AuthShell />}>
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          </Route>
          <Route path="/reset-password" element={<TokenPasswordPage mode="reset" />} />
          <Route path="/accept-invite" element={<TokenPasswordPage mode="invite" />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<RequireRole roles={['admin']} />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route element={<RequirePermission permission="companies.view" />}>
                <Route path="reports" element={<ReportsPage />} />
                <Route path="companies" element={<CompaniesPage />} />
                <Route path="companies/:id" element={<CompanyDetailPage />} />
              </Route>
              <Route element={<RequirePermission permission="plans.view" />}>
                <Route path="plans" element={<PlansPage />} />
              </Route>
              <Route element={<RequirePermission permission="plans.create" />}>
                <Route path="plans/new" element={<PlanFormPage />} />
              </Route>
              <Route element={<RequirePermission permission="plans.edit" />}>
                <Route path="plans/:id" element={<PlanFormPage />} />
              </Route>
              <Route element={<RequirePermission permission="coupons.view" />}>
                <Route path="coupons" element={<CouponsPage />} />
              </Route>
              <Route element={<RequirePermission permission="system_settings.view" />}>
                <Route path="settings" element={<SettingsPage />} />
              </Route>
              <Route element={<RequirePermission permission="audit_log.view" />}>
                <Route path="audit-log" element={<AuditLogPage />} />
              </Route>
              <Route element={<RequirePermission permission="platform_users.view" />}>
                <Route path="users" element={<UsersPage />} />
              </Route>
              <Route element={<RequirePermission permission="payments.view" />}>
                <Route path="payments" element={<PaymentsPage />} />
              </Route>
            </Route>
          </Route>

          <Route element={<RequireRole roles={['company']} />}>
            <Route path="/company" element={<CompanyLayout />}>
              {/* Always reachable, even when the plan has expired */}
              <Route path="plan" element={<PlanPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route element={<RequireFullAccess />}>
                <Route index element={<DashboardPage />} />
                <Route element={<RequirePermission module="users" permission="users.view" />}>
                  <Route path="employees" element={<EmployeesPage />} />
                  <Route path="employees/:id" element={<EmployeePage />} />
                </Route>
                {firmRoutes()}
              </Route>
            </Route>
          </Route>

          <Route element={<RequireRole roles={['employee']} />}>
            <Route path="/employee" element={<EmployeeLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route element={<RequirePermission module="users" permission="users.view" />}>
                <Route path="team" element={<EmployeesPage />} />
                <Route path="team/:id" element={<EmployeePage />} />
              </Route>
              {firmRoutes()}
            </Route>
          </Route>

          <Route path="/forbidden" element={<ForbiddenPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
