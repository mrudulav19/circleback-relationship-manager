import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { CakeSlice, Gift, HeartHandshake, MailCheck } from 'lucide-react';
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

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { session, signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmSent, setConfirmSent] = useState(false);

  if (session) return <Navigate to="/" replace />;

  if (confirmSent) {
    return (
      <AuthShell>
        <span className="inline-flex rounded-2xl bg-sage-100 p-3 text-sage-700"><MailCheck size={24} /></span>
        <h2 className="mt-4 text-3xl font-medium">Check your inbox</h2>
        <p className="mt-3 text-ink-700">
          We sent a confirmation link to <strong>{email}</strong>. Open it to activate your account, then sign in.
        </p>
        <p className="mt-2 text-sm text-ink-500">No email after a few minutes? Check spam, or sign up again to resend.</p>
        <Link to="/login" className="mt-6 inline-block font-medium text-lavender-600 hover:underline">Back to sign in</Link>
      </AuthShell>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a valid email address.');
    if (mode === 'signup' && password.length < 8) return setError('Use at least 8 characters for your password.');
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { signedIn } = await signUp(email, password, name.trim());
        if (!signedIn) {
          setConfirmSent(true);
          setBusy(false);
          return;
        }
      } else {
        await signIn(email, password);
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h2 className="text-3xl font-medium">{mode === 'login' ? 'Welcome back' : 'Create your circle'}</h2>
      <p className="mt-2 text-ink-500">
        {mode === 'login' ? 'Sign in to see who could use a hello today.' : 'Start keeping track of the people you care about.'}
      </p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        {mode === 'signup' && <TextInput label="Your name" name="display_name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
        <TextInput label="Email" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <TextInput
          label="Password"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          hint={mode === 'login' ? <Link to="/forgot-password" className="text-lavender-600 hover:underline">Forgot password?</Link> : 'min. 8 characters'}
        />
        {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'One moment…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-500">
        {mode === 'login' ? (
          <>New to CircleBack? <Link to="/signup" className="font-medium text-lavender-600 hover:underline">Create an account</Link></>
        ) : (
          <>Already have an account? <Link to="/login" className="font-medium text-lavender-600 hover:underline">Sign in</Link></>
        )}
      </p>
      {dataStore.mode === 'local' && (
        <p className="mt-8 rounded-2xl bg-lavender-50 p-4 text-xs leading-relaxed text-lavender-700">
          <strong>Demo mode.</strong> Accounts and data live only in this browser and new accounts start with fictional example people.
          Set <code>VITE_DATA_MODE=supabase</code> to use real accounts.
        </p>
      )}
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the reset email');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h2 className="text-3xl font-medium">Reset your password</h2>
      {sent ? (
        <div className="mt-6 space-y-4">
          <p className="text-ink-700">If an account exists for <strong>{email}</strong>, a reset link is on its way.</p>
          {dataStore.mode === 'local' && <p className="text-sm text-ink-500">Demo mode does not send email. Real reset emails need VITE_DATA_MODE=supabase.</p>}
          <Link to="/login" className="inline-block font-medium text-lavender-600 hover:underline">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4">
          <p className="text-ink-500">Enter your email and we will send you a link to choose a new password.</p>
          <TextInput label="Email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy || !email}>{busy ? 'Sending…' : 'Send reset link'}</Button>
          <p className="text-center text-sm"><Link to="/login" className="text-lavender-600 hover:underline">Back to sign in</Link></p>
        </form>
      )}
    </AuthShell>
  );
}

/** Reads an auth error that Supabase puts in the URL when a link is invalid or expired. */
function linkErrorFromUrl(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
  const desc = params.get('error_description');
  return desc ? desc.replace(/\+/g, ' ') : null;
}

/** Landing page for the password-reset email link (and "change password" when signed in). */
export function ResetPasswordPage() {
  const { session, loading, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => setLinkError(linkErrorFromUrl()), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Use at least 8 characters for your password.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      await updatePassword(password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your password');
      setBusy(false);
    }
  }

  if (loading) return <AuthShell><p className="text-ink-500">One moment…</p></AuthShell>;

  if (!session) {
    return (
      <AuthShell>
        <h2 className="text-3xl font-medium">Link expired</h2>
        <p className="mt-3 text-ink-700">{linkError ?? 'This password reset link is invalid or has already been used.'}</p>
        <Link to="/forgot-password" className="mt-6 inline-block font-medium text-lavender-600 hover:underline">Request a new link</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h2 className="text-3xl font-medium">Choose a new password</h2>
      <p className="mt-2 text-ink-500">For {session.email}</p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        <TextInput label="New password" name="new_password" type="password" autoComplete="new-password" hint="min. 8 characters"
          value={password} onChange={(e) => setPassword(e.target.value)} />
        <TextInput label="Repeat new password" name="confirm_password" type="password" autoComplete="new-password"
          value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</Button>
      </form>
    </AuthShell>
  );
}
