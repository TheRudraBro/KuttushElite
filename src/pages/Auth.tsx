import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuthStore } from '@/store/auth';
import {
  buildTotpUri,
  evaluatePassword,
  generateBackupCodes,
  generateTotpSecret,
  getLockoutRemainingSeconds,
  validateUsername,
} from '@/lib/security';
import { validateEmailAddress } from '@/lib/validation';
import { errMessage } from '@/lib/utils';

const safeRedirect = (r: string | null) => (r && r.startsWith('/') && !r.startsWith('//') ? r : '/account');

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or username'),
  password: z.string().min(1, 'Enter your password'),
});

const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your full name'),
    username: z
      .string()
      .trim()
      .refine((v) => validateUsername(v) === null, {
        message: 'Use 3-20 lowercase letters, numbers, or underscores',
      }),
    email: z
      .string()
      .trim()
      .email('Enter a valid email')
      .refine((v) => validateEmailAddress(v) === null, {
        message: 'Disposable or unauthorized email domains are not allowed',
      }),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .refine((v) => evaluatePassword(v).isValid, {
        message: 'Include uppercase, lowercase, number, and special character',
      }),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'Passwords do not match',
  });

function PasswordInput({
  id,
  autoComplete,
  invalid,
  placeholder,
  registerProps,
}: {
  id?: string;
  autoComplete?: string;
  invalid?: boolean;
  placeholder?: string;
  registerProps: Record<string, unknown>;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? 'text' : 'password'}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={invalid}
        className="pr-10"
        {...registerProps}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function GoogleButton({ onDone }: { onDone?: () => void }) {
  const google = useAuthStore((s) => s.google);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      size="lg"
      className="w-full"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await google();
          if (!res.requires2FA) onDone?.();
        } catch (e) {
          const m = errMessage(e);
          if (m !== 'Sign-in was cancelled.') toast.error(m);
        } finally {
          setBusy(false);
        }
      }}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
        <path
          fill="#4285F4"
          d="M22.5 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.300v2.700h3.600c2.100-1.900 3.200-4.800 3.200-8z"
        />
        <path
          fill="#34A853"
          d="M12 23c3 0 5.500-1 7.300-2.700l-3.600-2.700c-1 .7-2.300 1.100-3.700 1.100-2.800 0-5.300-1.900-6.100-4.500H2.200v2.800A11 11 0 0 0 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.900 14.200a6.600 6.600 0 0 1 0-4.200V7.200H2.200a11 11 0 0 0 0 9.800l3.700-2.800z"
        />
        <path
          fill="#EA4335"
          d="M12 5.400c1.600 0 3 .6 4.200 1.600l3.100-3.100A11 11 0 0 0 2.200 7.200L5.900 10c.8-2.600 3.300-4.600 6.100-4.600z"
        />
      </svg>
      Continue with Google
    </Button>
  );
}

function TwoFactorChallenge({ redirect }: { redirect: string }) {
  const { verifyTwoFactor, cancelTwoFactor, profile } = useAuthStore();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const onVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      toast.error('Enter your 6-digit authenticator code or backup code.');
      return;
    }
    setBusy(true);
    try {
      await verifyTwoFactor(code);
      toast.success('Two-factor authentication verified!');
      nav(redirect, { replace: true });
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onVerify} className="space-y-5">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-secondary p-4">
        <Smartphone className="h-6 w-6 shrink-0" />
        <div>
          <p className="text-sm font-bold">Two-factor authentication required</p>
          <p className="text-xs text-muted-foreground">
            Open your authenticator app for {profile?.email || 'your account'} and enter the 6-digit code (or an 8-digit backup code).
          </p>
        </div>
      </div>

      <Field label="Verification code">
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          maxLength={9}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="text-center text-lg font-bold tracking-[0.25em]"
        />
      </Field>

      <Button type="submit" size="lg" className="w-full" loading={busy}>
        Verify &amp; sign in
      </Button>

      <div className="text-center">
        <button
          type="button"
          onClick={() => cancelTwoFactor()}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Cancel and use a different account
        </button>
      </div>
    </form>
  );
}

export function TwoFactorSetupCard({ onDone }: { onDone?: () => void }) {
  const { user, profile, enableTwoFactor, disableTwoFactor } = useAuthStore();
  const [secret] = useState(() => generateTotpSecret());
  const [backupCodes] = useState(() => generateBackupCodes(6));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const isEnabled = Boolean(profile?.twoFactorEnabled);
  const accountLabel = profile?.username || user?.email || 'user';
  const otpUri = useMemo(() => buildTotpUri(secret, accountLabel), [secret, accountLabel]);
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(otpUri)}`;

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt);
    toast.success(`${label} copied`);
  };

  if (isEnabled) {
    return (
      <div className="space-y-4 rounded-panel border border-border p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <div>
              <h3 className="font-bold">Two-Factor Authentication (Enabled)</h3>
              <p className="text-xs text-muted-foreground">
                Your account is protected with an authenticator app.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            loading={busy}
            onClick={async () => {
              if (!confirm('Disable two-factor authentication?')) return;
              setBusy(true);
              try {
                await disableTwoFactor();
                toast.success('Two-factor authentication disabled.');
              } catch (e) {
                toast.error(errMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Disable 2FA
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-panel border border-border bg-secondary/40 p-5">
      <div className="flex items-center gap-2.5">
        <ShieldCheck className="h-5 w-5" />
        <div>
          <h3 className="font-bold">Set up Two-Factor Authentication (2FA)</h3>
          <p className="text-xs text-muted-foreground">
            Scan this QR code with Google Authenticator, Authy, or Microsoft Authenticator.
          </p>
        </div>
      </div>

      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <img
          src={qrUrl}
          alt="2FA QR Code"
          className="h-40 w-40 rounded-lg border border-border bg-white p-2"
        />
        <div className="flex-1 space-y-2 text-xs">
          <p className="font-semibold text-foreground">Or enter this setup key manually:</p>
          <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 font-mono">
            <span className="truncate">{secret}</span>
            <button
              type="button"
              onClick={() => copyText(secret, 'Setup key')}
              aria-label="Copy setup key"
              className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
          <p className="font-semibold text-foreground pt-1">Save your one-time backup codes:</p>
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-background p-2.5 font-mono text-[11px]">
            {backupCodes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => copyText(backupCodes.join('\n'), 'Backup codes')}
            className="inline-flex items-center gap-1 font-semibold underline"
          >
            <Copy className="h-3 w-3" /> Copy backup codes
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Enter 6-digit code from app" className="flex-1">
          <Input
            inputMode="numeric"
            placeholder="123456"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await enableTwoFactor(secret, code, backupCodes);
              toast.success('Two-factor authentication enabled!');
              onDone?.();
            } catch (e) {
              toast.error(errMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Enable 2FA
        </Button>
      </div>
    </div>
  );
}

function LoginForm({ redirect }: { redirect: string }) {
  const { signIn, resendVerification } = useAuthStore();
  const nav = useNavigate();
  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });
  const e = form.formState.errors;
  const identifierVal = form.watch('identifier');
  const [lockSeconds, setLockSeconds] = useState(0);
  const [needsEmailVerify, setNeedsEmailVerify] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const update = () => setLockSeconds(getLockoutRemainingSeconds(identifierVal));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [identifierVal]);

  const submit = form.handleSubmit(async (v) => {
    setNeedsEmailVerify(false);
    const rem = getLockoutRemainingSeconds(v.identifier);
    if (rem > 0) {
      setLockSeconds(rem);
      return;
    }
    try {
      const res = await signIn(v.identifier, v.password);
      if (!res.requires2FA) {
        nav(redirect, { replace: true });
      }
    } catch (err) {
      if ((err as Error).message === 'EMAIL_NOT_VERIFIED') {
        setNeedsEmailVerify(true);
        toast.error('Please verify your email address before signing in.');
        return;
      }
      setLockSeconds(getLockoutRemainingSeconds(v.identifier));
      toast.error(errMessage(err));
    }
  });

  const handleResend = async () => {
    const { identifier, password } = form.getValues();
    if (!identifier.trim() || !password) {
      toast.error('Enter your email/username and password first.');
      return;
    }
    setResending(true);
    try {
      const sentTo = await resendVerification(identifier, password);
      toast.success(`Verification link sent to ${sentTo}. Check your inbox and spam folder.`);
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setResending(false);
    }
  };

  const mins = Math.floor(lockSeconds / 60);
  const secs = String(lockSeconds % 60).padStart(2, '0');

  return (
    <div className="space-y-4">
      <GoogleButton onDone={() => nav(redirect, { replace: true })} />
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or use username / email
        <span className="h-px flex-1 bg-border" />
      </div>

      {needsEmailVerify && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-2">
            <p className="font-bold text-foreground">Email verification required</p>
            <p className="text-muted-foreground">
              Your email is not verified yet. Open the verification link sent to your inbox (check Spam/Junk too), then sign in again.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={resending}
              onClick={handleResend}
            >
              Resend verification email
            </Button>
          </div>
        </div>
      )}

      {lockSeconds > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-bold">Too many failed attempts</p>
            <p>
              Sign-in is temporarily locked for security. Try again in{' '}
              <span className="font-mono font-bold">
                {mins}:{secs}
              </span>
              .
            </p>
          </div>
        </div>
      )}

      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email or username" error={e.identifier?.message}>
          <Input
            type="text"
            autoComplete="username"
            placeholder="you@example.com or rahim_99"
            aria-invalid={!!e.identifier}
            {...form.register('identifier')}
          />
        </Field>
        <Field label="Password" error={e.password?.message}>
          <PasswordInput
            autoComplete="current-password"
            invalid={!!e.password}
            registerProps={form.register('password')}
          />
        </Field>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3.5 w-3.5" /> Scrypt encrypted
          </span>
          <Link to="/forgot-password" className="text-sm font-medium text-foreground underline underline-offset-4">
            Forgot password?
          </Link>
        </div>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={lockSeconds > 0}
          loading={form.formState.isSubmitting}
        >
          {lockSeconds > 0 ? `Locked (${mins}:${secs})` : 'Sign in'}
        </Button>
      </form>
    </div>
  );
}

function RegisterForm({
  onVerificationSent,
}: {
  onVerificationSent: (email: string) => void;
}) {
  const { signUp } = useAuthStore();
  const form = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', username: '', email: '', password: '', confirm: '' },
  });
  const e = form.formState.errors;
  const pwd = form.watch('password') || '';
  const check = useMemo(() => evaluatePassword(pwd), [pwd]);

  const submit = form.handleSubmit(async (v) => {
    try {
      const verifiedEmail = await signUp(v.name, v.username, v.email, v.password);
      toast.success('Verification email sent! Check your inbox to activate your account.');
      onVerificationSent(verifiedEmail);
    } catch (err) {
      toast.error(errMessage(err));
    }
  });

  const rules = [
    [check.minLength, 'At least 8 characters'],
    [check.hasUpper, 'One uppercase letter (A-Z)'],
    [check.hasLower, 'One lowercase letter (a-z)'],
    [check.hasNumber, 'One number (0-9)'],
    [check.hasSpecial, 'One special character (@#$!%)'],
  ] as const;

  return (
    <div className="space-y-4">
      <GoogleButton />
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or create with username &amp; email
        <span className="h-px flex-1 bg-border" />
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" error={e.name?.message}>
            <Input autoComplete="name" placeholder="Rahim Ahmed" aria-invalid={!!e.name} {...form.register('name')} />
          </Field>
          <Field label="Username" error={e.username?.message}>
            <Input
              autoComplete="username"
              placeholder="rahim_99"
              aria-invalid={!!e.username}
              {...form.register('username')}
            />
          </Field>
        </div>
        <Field label="Email" error={e.email?.message}>
          <Input type="email" autoComplete="email" placeholder="you@gmail.com" aria-invalid={!!e.email} {...form.register('email')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Password" error={e.password?.message}>
            <PasswordInput
              autoComplete="new-password"
              invalid={!!e.password}
              registerProps={form.register('password')}
            />
          </Field>
          <Field label="Confirm password" error={e.confirm?.message}>
            <PasswordInput
              autoComplete="new-password"
              invalid={!!e.confirm}
              registerProps={form.register('confirm')}
            />
          </Field>
        </div>

        {/* Live password strength indicator */}
        <div className="rounded-lg border border-border bg-secondary/40 p-3 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium text-muted-foreground">Password strength</span>
            <span className="font-bold">{pwd ? check.label : 'Enter password'}</span>
          </div>
          <div className="mb-2.5 flex gap-1">
            {[1, 2, 3, 4, 5].map((step) => (
              <span
                key={step}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  check.score >= step
                    ? check.score <= 2
                      ? 'bg-danger'
                      : check.score <= 4
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    : 'bg-border'
                }`}
              />
            ))}
          </div>
          <ul className="grid gap-1 sm:grid-cols-2">
            {rules.map(([ok, label]) => (
              <li
                key={label}
                className={`flex items-center gap-1.5 ${ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}`}
              >
                {ok ? <Check className="h-3.5 w-3.5 shrink-0" /> : <X className="h-3.5 w-3.5 shrink-0" />}
                {label}
              </li>
            ))}
          </ul>
        </div>

        <Button type="submit" size="lg" className="w-full" loading={form.formState.isSubmitting}>
          Create account
        </Button>
      </form>
      <p className="text-center text-[11px] text-muted-foreground">
        Email verification required. Protected with scrypt password hashing &amp; new-device login alerts.
      </p>
    </div>
  );
}

export default function AuthPage({ initial = 'login' }: { initial?: 'login' | 'register' }) {
  const [sp] = useSearchParams();
  const redirect = safeRedirect(sp.get('redirect'));
  const { user, ready, pending2FA } = useAuthStore();
  const [tab, setTab] = useState(initial);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const nav = useNavigate();

  if (ready && user && !pending2FA) {
    return <Navigate to={redirect} replace />;
  }

  return (
    <div className="container-x py-8 lg:py-14">
      <div className="grid overflow-hidden rounded-panel border border-border lg:grid-cols-[1fr_1.15fr]">
        <div className="relative hidden bg-foreground p-12 text-background lg:flex lg:flex-col lg:justify-between">
          <h1 className="display-wide text-6xl uppercase">
            Your
            <br />
            matchday
            <br />
            starts
            <br />
            here.
          </h1>
          <p className="max-w-xs text-background/70">
            Save jerseys to your wishlist, build custom prints and track every order in one place.
          </p>
          <img
            src="/brand/hero.svg"
            alt=""
            aria-hidden
            className="pointer-events-none absolute -bottom-10 -right-16 w-[26rem] opacity-90"
          />
        </div>
        <div className="p-6 sm:p-10 lg:p-14">
          {pending2FA ? (
            <div>
              <h2 className="display mb-1 text-3xl">Security check</h2>
              <p className="mb-6 text-sm text-muted-foreground">
                Verify your identity to finish signing in.
              </p>
              <TwoFactorChallenge redirect={redirect} />
            </div>
          ) : verificationEmail ? (
            <div className="space-y-5 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent text-white">
                <MailCheck className="h-7 w-7" />
              </div>
              <div className="space-y-2">
                <h2 className="display text-3xl">Verify your email</h2>
                <p className="text-sm text-muted-foreground">
                  We sent a verification link to{' '}
                  <span className="font-semibold text-foreground">{verificationEmail}</span>.
                </p>
                <p className="text-xs text-muted-foreground">
                  Click the link in your inbox (or Spam/Junk folder) to activate your account, then sign in below.
                </p>
              </div>
              <Button
                size="lg"
                className="w-full"
                onClick={() => {
                  setVerificationEmail(null);
                  setTab('login');
                  nav('/login', { replace: true });
                }}
              >
                Continue to Sign in
              </Button>
            </div>
          ) : (
            <Tabs
              value={tab}
              onValueChange={(v) => {
                setTab(v as 'login' | 'register');
                nav(`/${v}${sp.toString() ? `?${sp}` : ''}`, { replace: true });
              }}
            >
              <TabsList className="w-full">
                <TabsTrigger value="login" className="flex-1">
                  Sign in
                </TabsTrigger>
                <TabsTrigger value="register" className="flex-1">
                  Sign up
                </TabsTrigger>
              </TabsList>
              <TabsContent value="login">
                <h2 className="display mb-1 text-3xl">Welcome back</h2>
                <p className="mb-6 text-sm text-muted-foreground">
                  Sign in with your username or email to continue.
                </p>
                <LoginForm redirect={redirect} />
              </TabsContent>
              <TabsContent value="register">
                <h2 className="display mb-1 text-3xl">Create your account</h2>
                <p className="mb-6 text-sm text-muted-foreground">
                  Choose a unique username, valid email, and strong password.
                </p>
                <RegisterForm
                  onVerificationSent={(email) => setVerificationEmail(email)}
                />
              </TabsContent>
            </Tabs>
          )}
        </div>
      </div>
    </div>
  );
}

export function ForgotPassword() {
  const reset = useAuthStore((s) => s.reset);
  const [sent, setSent] = useState<string | null>(null);
  const form = useForm<{ identifier: string }>({
    resolver: zodResolver(
      z.object({ identifier: z.string().trim().min(1, 'Enter your email or username') })
    ),
  });

  const submit = form.handleSubmit(async ({ identifier }) => {
    try {
      const resolvedEmail = await reset(identifier);
      setSent(resolvedEmail);
    } catch (err) {
      const code = (err as { code?: string }).code;
      const msg = (err as Error).message;
      if (code === 'auth/user-not-found' || msg === 'Invalid username or password.') {
        setSent(identifier);
      } else {
        toast.error(errMessage(err));
      }
    }
  });

  return (
    <div className="container-x flex justify-center py-14">
      <div className="w-full max-w-md">
        {sent ? (
          <div className="text-center">
            <MailCheck className="mx-auto mb-4 h-10 w-10" />
            <h1 className="display text-3xl">Check your inbox</h1>
            <p className="mt-3 text-muted-foreground">
              If an account exists for <span className="font-semibold text-foreground">{sent}</span>, we sent a link to reset your password.
            </p>
            <Link
              to="/login"
              className="mt-6 inline-block font-semibold underline underline-offset-4"
            >
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="flex items-center gap-2">
              <KeyRound className="h-6 w-6" />
              <h1 className="display text-3xl">Reset your password</h1>
            </div>
            <p className="text-sm text-muted-foreground">
              Enter your registered email or username and we will send you a password recovery link.
            </p>
            <Field label="Email or username" error={form.formState.errors.identifier?.message}>
              <Input
                type="text"
                autoComplete="username"
                placeholder="you@example.com or rahim_99"
                {...form.register('identifier')}
              />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={form.formState.isSubmitting}>
              Send recovery link
            </Button>
            <p className="text-center text-sm">
              <Link to="/login" className="font-semibold underline underline-offset-4">
                Back to sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}