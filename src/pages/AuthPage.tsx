import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { CakeSlice, Gift, HeartHandshake } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { dataStore } from '@/services';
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

  if (session) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a valid email address.');
    if (mode === 'signup' && password.length < 8) return setError('Use at least 8 characters for your password.');
    setBusy(true);
    try {
      if (mode === 'signup') await signUp(email, password, name.trim());
      else await signIn(email, password);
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
          Supabase Auth replaces this in Phase 2.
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await requestPasswordReset(email);
    setSent(true);
    setBusy(false);
  }

  return (
    <AuthShell>
      <h2 className="text-3xl font-medium">Reset your password</h2>
      {sent ? (
        <div className="mt-6 space-y-4">
          <p className="text-ink-700">If an account exists for <strong>{email}</strong>, a reset link is on its way.</p>
          {dataStore.mode === 'local' && <p className="text-sm text-ink-500">Demo mode does not send email. Real reset emails arrive with Supabase Auth in Phase 2.</p>}
          <Link to="/login" className="inline-block font-medium text-lavender-600 hover:underline">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4">
          <p className="text-ink-500">Enter your email and we will send you a link to choose a new password.</p>
          <TextInput label="Email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" className="w-full" disabled={busy || !email}>Send reset link</Button>
          <p className="text-center text-sm"><Link to="/login" className="text-lavender-600 hover:underline">Back to sign in</Link></p>
        </form>
      )}
    </AuthShell>
  );
}
