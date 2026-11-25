import { LoginRequestSchema } from '@synclab/shared';
import { lazy, Suspense, useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { login } from '../../api/session';
import { Button } from '../../components/ui/Button';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import { Banner } from '../../components/ui/Status';
import { safeNext } from '../../lib/redirect';
import { useDocumentTitle } from '../../lib/title';
import { clerkEnabled } from '../../lib/clerk-env';
import { AuthLayout } from './AuthLayout';
const ClerkSignInPanel = lazy(() =>
  import('./ClerkPanels').then((m) => ({ default: m.ClerkSignInPanel })),
);

const REASONS: Record<string, string> = {
  expired: 'Your session ended. Sign in again to pick up where you left off.',
  deleted: 'That account no longer exists.',
};

export default function Login() {
  useDocumentTitle('Sign in');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  // With Clerk enabled, ?local=1 shows SyncLab's own form (used by the seeded demo accounts).
  const useLocal = params.get('local') === '1';
  const modeParams = new URLSearchParams(params);
  if (useLocal) modeParams.delete('local');
  else modeParams.set('local', '1');
  const modeLink = `?${modeParams.toString()}`;
  const reason = REASONS[params.get('reason') ?? ''];
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setFormError(undefined);
    const parsed = LoginRequestSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setFieldErrors(errs);
      return;
    }
    setBusy(true);
    try {
      await login(parsed.data);
      void navigate(next, { replace: true });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not sign in. Try again.');
      setBusy(false);
    }
  };

  const signupLink = `/register${next === '/rooms' ? '' : `?next=${encodeURIComponent(next)}`}`;

  return (
    <AuthLayout
      title="Sign in to SyncLab"
      subtitle="Open your rooms and pick up where your team left off."
      footer={
        <>
          New here?{' '}
          <Link to={signupLink} className="font-medium text-accent-text hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {clerkEnabled && !useLocal ? (
        <Suspense fallback={<Spinner size={18} label="Loading sign-in" />}>
          <ClerkSignInPanel next={next} />
        </Suspense>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
          {reason && !formError && <Banner tone="info" title={reason} />}
          {formError && <Banner tone="danger" title={formError} />}
          <Field label="Username or email" error={fieldErrors.identifier}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                inputSize="lg"
                autoFocus
                aria-describedby={describedBy}
                invalid={invalid}
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setFieldErrors((f) => ({ ...f, identifier: '' }));
                }}
              />
            )}
          </Field>
          <Field label="Password" error={fieldErrors.password}>
            {({ id, describedBy, invalid }) => (
              <PasswordInput
                id={id}
                name="password"
                autoComplete="current-password"
                inputSize="lg"
                aria-describedby={describedBy}
                invalid={invalid}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldErrors((f) => ({ ...f, password: '' }));
                }}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-2 w-full">
            Sign in
          </Button>
        </form>
      )}
      {clerkEnabled && (
        <p className="text-center text-xs text-fg-secondary">
          <Link to={modeLink} className="font-medium text-accent-text hover:underline">
            {useLocal ? 'Sign in with Clerk instead' : 'Use a SyncLab account (demo accounts)'}
          </Link>
        </p>
      )}
    </AuthLayout>
  );
}
