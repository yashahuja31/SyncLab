import { LoginRequestSchema } from '@synclab/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { login } from '../../api/session';
import { Button } from '../../components/ui/Button';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { Banner } from '../../components/ui/Status';
import { safeNext } from '../../lib/redirect';
import { AuthLayout } from './AuthLayout';

const REASONS: Record<string, string> = {
  expired: 'Your session ended. Sign in again to pick up where you left off.',
  deleted: 'That account no longer exists.',
};

export default function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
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
    </AuthLayout>
  );
}
