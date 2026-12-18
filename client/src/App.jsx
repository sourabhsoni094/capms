import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { FullScreenLoader, GuestOnly, RequireAuth, RequireFullAccess, RequirePermission, RequireRole } from '@/components/auth/guards';
import { NAV } from '@/config/navigation';
import { AdminLayout, AuthLayout, CompanyLayout, EmployeeLayout } from '@/layouts';
import { loadPublicSettings, refreshSession } from '@/lib/api';
import { homePathFor, useAuthStore } from '@/stores/auth';
import { ForbiddenPage, NotFoundPage } from '@/pages/ErrorPages';

const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/pages/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const TokenPasswordPage = lazy(() => import('@/features/auth/pages/TokenPasswordPage'));
const VerifyEmailPage = lazy(() => import('@/features/auth/pages/VerifyEmailPage'));
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage'));
const EmployeesPage = lazy(() => import('@/features/users/EmployeesPage'));
const PlanPage = lazy(() => import('@/pages/PlanPage'));
const ComingSoonPage = lazy(() => import('@/pages/ComingSoonPage'));
const PlansPage = lazy(() => import('@/features/admin/plans/PlansPage'));
const PlanFormPage = lazy(() => import('@/features/admin/plans/PlanFormPage'));
const CouponsPage = lazy(() => import('@/features/admin/plans/CouponsPage'));
const CompaniesPage = lazy(() => import('@/features/admin/companies/CompaniesPage'));
const CompanyDetailPage = lazy(() => import('@/features/admin/companies/CompanyDetailPage'));
const PaymentsPage = lazy(() => import('@/features/admin/payments/PaymentsPage'));
const SettingsPage = lazy(() => import('@/features/admin/settings/SettingsPage'));
const UsersPage = lazy(() => import('@/features/admin/users/UsersPage'));

const AuthShell = () => (
  <AuthLayout>
    <Outlet />
  </AuthLayout>
);

/** Placeholder routes for sidebar items whose phase hasn't shipped, still permission-gated. */
function placeholderRoutes(role, base) {
  return NAV[role]
    .filter((i) => i.to && !i.ready)
    .map((i) => (
      <Route key={i.to} element={<RequirePermission permission={i.permission} module={i.module} />}>
        <Route path={i.to.replace(`${base}/`, '')} element={<ComingSoonPage />} />
      </Route>
    ));
}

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
              <Route index element={<DashboardPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route element={<RequirePermission permission="companies.view" />}>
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
              <Route element={<RequirePermission permission="platform_users.view" />}>
                <Route path="users" element={<UsersPage />} />
              </Route>
              <Route element={<RequirePermission permission="payments.view" />}>
                <Route path="payments" element={<PaymentsPage />} />
              </Route>
              {placeholderRoutes('admin', '/admin')}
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
                </Route>
                {placeholderRoutes('company', '/company')}
              </Route>
            </Route>
          </Route>

          <Route element={<RequireRole roles={['employee']} />}>
            <Route path="/employee" element={<EmployeeLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route element={<RequirePermission module="users" permission="users.view" />}>
                <Route path="team" element={<EmployeesPage />} />
              </Route>
              {placeholderRoutes('employee', '/employee')}
            </Route>
          </Route>

          <Route path="/forbidden" element={<ForbiddenPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
