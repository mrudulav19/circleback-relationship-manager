import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { CakeSlice, Gift, HeartHandshake } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { configError, dataStore } from '@/services';
import { Button } from '@/components/ui/Button';
import { TextInput } from '@/components/ui/Field';
import { Logo } from '@/components/ui/Logo';

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-lavender-100/70 p-12 lg:flex lg:flex-col">
        <Logo />
        <div className="my-auto max-w-md">
          <h1 className="text-5xl leading-[1.1] font-medium">
            Remember people.<br />Celebrate moments.<br /><span className="text-sage-600">Stay connected.</span>
          </h1>
          <p className="mt-6 text-lg text-ink-500">A gentle companion for the relationships that matter, so nobody slips through the cracks.</p>
          <ul className="mt-10 space-y-4 text-ink-700">
            <li className="flex items-center gap-3"><span className="rounded-xl bg-white p-2 text-lavender-600 shadow-soft"><HeartHandshake size={18} /></span>Thoughtful check-in nudges</li>
            <li className="flex items-center gap-3"><span className="rounded-xl bg-white p-2 text-peach-700 shadow-soft"><CakeSlice size={18} /></span>Birthdays you will never miss</li>
            <li className="flex items-center gap-3"><span className="rounded-xl bg-white p-2 text-sage-600 shadow-soft"><Gift size={18} /></span>Gift ideas saved for the right moment</li>
          </ul>
        </div>
        <div className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-sage-200/50 blur-2xl" />
        <div className="pointer-events-none absolute top-24 -right-10 h-40 w-40 rounded-full bg-peach-100/80 blur-2xl" />
      </div>
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-10 lg:hidden"><Logo /></div>
          {configError && (
            <p role="alert" className="mb-6 rounded-2xl bg-rose-50 p-4 text-sm leading-relaxed text-rose-700">
              <strong>Configuration problem.</strong> {configError} Running in demo mode until it is fixed.
            </p>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Google's "G" mark, as Google's sign-in branding guidelines ask for on the button. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** Reads the error Supabase puts in the URL when the Google sign-in was cancelled or failed. */
function signInErrorFromUrl(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
  const desc = params.get('error_description') ?? params.get('error');
  return desc ? desc.replace(/\+/g, ' ') : null;
}

export function AuthPage() {
  const { session, signInWithGoogle, signInDemo } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(signInErrorFromUrl);
  const [busy, setBusy] = useState(false);

  if (session) return <Navigate to="/" replace />;

  async function google() {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      // The browser is now on its way to Google; keep the button busy until it leaves.
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach Google. Please try again.');
      setBusy(false);
    }
  }

  async function demo(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signInDemo(name);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h2 className="text-3xl font-medium">Welcome to CircleBack</h2>
      <p className="mt-2 text-ink-500">Sign in to see who could use a hello today.</p>
      {error && <p role="alert" className="mt-6 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {dataStore.mode === 'supabase' ? (
        <>
          <Button variant="secondary" className="mt-8 h-12 w-full" icon={<GoogleMark />} onClick={google} disabled={busy}>
            {busy ? 'Opening Google…' : 'Continue with Google'}
          </Button>
          <p className="mt-6 text-center text-xs leading-relaxed text-ink-500">
            New here? Your account is created the first time you continue with Google.
            CircleBack only receives your name and email address.
          </p>
        </>
      ) : (
        <>
          <form onSubmit={demo} className="mt-8 space-y-4" noValidate>
            <TextInput label="Your name" name="display_name" value={name} onChange={(e) => setName(e.target.value)}
              autoComplete="name" placeholder="Demo user" />
            <Button type="submit" className="w-full" disabled={busy}>{busy ? 'One moment…' : 'Explore the demo'}</Button>
          </form>
          <p className="mt-8 rounded-2xl bg-lavender-50 p-4 text-xs leading-relaxed text-lavender-700">
            <strong>Demo mode.</strong> Data lives only in this browser and a new demo account starts with fictional example people.
            Set <code>VITE_DATA_MODE=supabase</code> to sign in with Google and keep real data.
          </p>
        </>
      )}
    </AuthShell>
  );
}
