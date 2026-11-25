import { PASSWORD_MIN_LENGTH, RegisterRequestSchema } from '@synclab/shared';
import { lazy, Suspense, useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { register } from '../../api/session';
import { Button } from '../../components/ui/Button';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import { Banner } from '../../components/ui/Status';
import { safeNext } from '../../lib/redirect';
import { useDocumentTitle } from '../../lib/title';
import { clerkEnabled } from '../../lib/clerk-env';
import { AuthLayout } from './AuthLayout';
const ClerkSignUpPanel = lazy(() =>
  import('./ClerkPanels').then((m) => ({ default: m.ClerkSignUpPanel })),
);

type Form = { displayName: string; username: string; email: string; password: string };
const EMPTY: Form = { displayName: '', username: '', email: '', password: '' };

/** Server error codes that belong to a specific field. */
const CODE_FIELD: Record<string, keyof Form> = { username_taken: 'username', email_taken: 'email' };

export default function Register() {
  useDocumentTitle('Create account');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  // With Clerk enabled, ?local=1 shows SyncLab's own form (used by the seeded demo accounts).
  const useLocal = params.get('local') === '1';
  const modeParams = new URLSearchParams(params);
  if (useLocal) modeParams.delete('local');
  else modeParams.set('local', '1');
  const modeLink = `?${modeParams.toString()}`;
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setFormError(undefined);
    const parsed = RegisterRequestSchema.safeParse({
      ...form,
      displayName: form.displayName.trim() || undefined,
    });
    if (!parsed.success) {
      const errs: Partial<Record<keyof Form, string>> = {};
      for (const i of parsed.error.issues) {
        const key = i.path[0] as keyof Form;
        errs[key] ??= i.message;
      }
      setErrors(errs);
      return;
    }
    setBusy(true);
    try {
      await register(parsed.data);
      void navigate(next, { replace: true });
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError) {
        const field = CODE_FIELD[err.code];
        if (field) setErrors({ [field]: err.message });
        else if (err.details.length > 0) setErrors(err.fieldErrors());
        else setFormError(err.message);
      } else {
        setFormError('Could not create your account. Try again.');
      }
    }
  };

  const signinLink = `/login${next === '/rooms' ? '' : `?next=${encodeURIComponent(next)}`}`;

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Takes a minute. You can join or create rooms straight away."
      footer={
        <>
          Already have an account?{' '}
          <Link to={signinLink} className="font-medium text-accent-text hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {clerkEnabled && !useLocal ? (
        <Suspense fallback={<Spinner size={18} label="Loading sign-in" />}>
          <ClerkSignUpPanel next={next} />
        </Suspense>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
          {formError && <Banner tone="danger" title={formError} />}
          <Field
            label="Your name"
            hint="Shown next to your cursor. Optional."
            error={errors.displayName}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                name="name"
                autoComplete="name"
                inputSize="lg"
                autoFocus
                aria-describedby={describedBy}
                invalid={invalid}
                value={form.displayName}
                onChange={set('displayName')}
              />
            )}
          </Field>
          <Field
            label="Username"
            hint="Lowercase letters, numbers, - and _."
            error={errors.username}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                inputSize="lg"
                aria-describedby={describedBy}
                invalid={invalid}
                value={form.username}
                onChange={set('username')}
              />
            )}
          </Field>
          <Field label="Email" error={errors.email}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                name="email"
                type="email"
                autoComplete="email"
                inputSize="lg"
                aria-describedby={describedBy}
                invalid={invalid}
                value={form.email}
                onChange={set('email')}
              />
            )}
          </Field>
          <Field
            label="Password"
            hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters. A short phrase works well.`}
            error={errors.password}
          >
            {({ id, describedBy, invalid }) => (
              <PasswordInput
                id={id}
                name="new-password"
                autoComplete="new-password"
                inputSize="lg"
                aria-describedby={describedBy}
                invalid={invalid}
                value={form.password}
                onChange={set('password')}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-2 w-full">
            Create account
          </Button>
        </form>
      )}
      {clerkEnabled && (
        <p className="text-center text-xs text-fg-secondary">
          <Link to={modeLink} className="font-medium text-accent-text hover:underline">
            {useLocal ? 'Sign up with Clerk instead' : 'Create a SyncLab account without Clerk'}
          </Link>
        </p>
      )}
    </AuthLayout>
  );
}
