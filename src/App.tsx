import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppDataProvider, useAppData } from '@/hooks/useAppData';
import { useAuth } from '@/hooks/useAuth';
import { AppLayout } from '@/components/layout/AppLayout';
import { LogoMark } from '@/components/ui/Logo';
import { Button } from '@/components/ui/Button';
import { AuthPage, ForgotPasswordPage, ResetPasswordPage } from '@/pages/AuthPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { PeoplePage } from '@/pages/PeoplePage';
import { ContactFormPage } from '@/pages/ContactFormPage';
import { ContactProfilePage } from '@/pages/ContactProfilePage';
import { InteractionsPage } from '@/pages/InteractionsPage';
import { BirthdaysPage } from '@/pages/BirthdaysPage';
import { GiftsPage } from '@/pages/GiftsPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

function Splash({ message }: { message?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-ink-500">
      <div className="animate-pulse"><LogoMark size={48} /></div>
      {message && <p>{message}</p>}
    </div>
  );
}

function DataGate() {
  const { ready, error, reload } = useAppData();
  const { signOut } = useAuth();
  if (error) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center" role="alert">
        <LogoMark size={48} />
        <div>
          <h1 className="text-xl font-medium">We couldn't load your circle</h1>
          <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={reload}>Try again</Button>
          <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </div>
    );
  }
  if (!ready) return <Splash message="Loading your circle…" />;
  return <Outlet />;
}

function RequireAuth() {
  const { session, loading, recovering } = useAuth();
  if (loading) return <Splash />;
  if (!session) return <Navigate to="/login" replace />;
  // A reset-password link signs the user in; make them choose a new password first.
  if (recovering) return <Navigate to="/reset-password" replace />;
  return (
    <AppDataProvider>
      <DataGate />
    </AppDataProvider>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="people" element={<PeoplePage />} />
          <Route path="people/new" element={<ContactFormPage />} />
          <Route path="people/:id" element={<ContactProfilePage />} />
          <Route path="people/:id/edit" element={<ContactFormPage />} />
          <Route path="interactions" element={<InteractionsPage />} />
          <Route path="birthdays" element={<BirthdaysPage />} />
          <Route path="gifts" element={<GiftsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
