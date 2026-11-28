import type { AssistantConnectionSummary, Preferences } from '@synclab/shared';
import {
  AVATAR_COLOR_COUNT,
  ChangePasswordRequestSchema,
  PASSWORD_MIN_LENGTH,
} from '@synclab/shared';
import { Bot, Check, Trash2 } from 'lucide-react';
import { RadioGroup } from 'radix-ui';
import { lazy, Suspense, useState, type SubmitEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../api/auth-store';
import { api, ApiError } from '../api/client';
import {
  useChangePassword,
  useDeleteAccount,
  usePreferences,
  useUpdatePreferences,
  useUpdateProfile,
} from '../api/queries';
import { ShortcutList } from '../app/ShortcutSheet';
import { AccentPicker, ThemeSegmented } from '../components/theme/AppearanceControls';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/Dialog';
import { Field, Input, PasswordInput } from '../components/ui/Field';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Select } from '../components/ui/Select';
import { Banner, Skeleton } from '../components/ui/Status';
import { Switch } from '../components/ui/Switch';
import { Tabs } from '../components/ui/Tabs';
import { PRESENCE_NAMES } from '../design/tokens';
import { presenceVar } from '../lib/presence';
import { clerkEnabled } from '../lib/clerk-env';
import { useDocumentTitle } from '../lib/title';
import { toast } from '../lib/toast';

const ClerkSecuritySection = lazy(() => import('./settings/ClerkSecuritySection'));

type Tab = 'appearance' | 'editor' | 'account' | 'assistant' | 'shortcuts';
const TABS: Tab[] = ['appearance', 'editor', 'account', 'assistant', 'shortcuts'];

function AssistantConnectionsSection() {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const connections = useQuery({
    queryKey: ['me', 'assistant-connections'],
    queryFn: () => api<AssistantConnectionSummary[]>('/api/me/assistant-connections'),
  });

  const remove = async (connection: AssistantConnectionSummary) => {
    if (
      !window.confirm(
        `Delete “${connection.name}”? This also revokes every room share for this connection.`,
      )
    ) {
      return;
    }
    setError('');
    try {
      await api(`/api/me/assistant-connections/${connection.id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['me', 'assistant-connections'] });
      toast('Assistant connection deleted', { tone: 'success' });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not delete this connection.');
    }
  };

  return (
    <Section
      title="AI provider connections"
      description="Your API keys are encrypted on this server and never shown again after saving. Add a connection from the Assistant dock in any room."
    >
      {error && <Banner tone="danger" title={error} />}
      {connections.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : connections.isError ? (
        <Banner tone="danger" title="Could not load assistant connections" />
      ) : connections.data.length === 0 ? (
        <p className="text-sm text-fg-secondary">You have not saved an AI provider connection.</p>
      ) : (
        <ul className="space-y-2">
          {connections.data.map((connection) => (
            <li
              key={connection.id}
              className="flex items-center gap-3 rounded-md border border-separator bg-surface p-3"
            >
              <Bot size={16} className="shrink-0 text-accent-text" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-fg">{connection.name}</p>
                <p className="truncate text-xs text-fg-secondary">
                  {connection.provider} · {connection.model}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${connection.name}`}
                onClick={() => {
                  void remove(connection);
                }}
              >
                <Trash2 size={14} /> Delete
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs leading-relaxed text-fg-secondary">
        Deleting a connection immediately revokes all room access that used it. To change who can
        use a connection without deleting it, open that room’s Assistant dock.
      </p>
    </Section>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 border-b border-separator py-6 last:border-b-0">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-fg">{title}</h2>
        {description && <p className="text-sm text-fg-secondary">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm text-fg">{label}</span>
        {description && <span className="text-xs text-fg-secondary">{description}</span>}
      </div>
      {children}
    </div>
  );
}

function AppearanceTab() {
  return (
    <Section
      title="Appearance"
      description="Applies to this browser now and to every device you sign in on."
    >
      <Row label="Theme" description="System follows your operating system.">
        <ThemeSegmented />
      </Row>
      <Row label="Accent color" description="Buttons, selection and focus rings.">
        <AccentPicker />
      </Row>
    </Section>
  );
}

function EditorTab() {
  const prefs = usePreferences(true);
  const update = useUpdatePreferences();
  const save = (patch: Partial<Preferences>) => {
    update.mutate(patch, {
      onError: (err) => {
        toast('Could not save that setting', {
          tone: 'danger',
          description: err instanceof ApiError ? err.message : undefined,
        });
      },
    });
  };
  if (!prefs.data) {
    return (
      <Section title="Editor">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </Section>
    );
  }
  const p = { ...prefs.data, ...(update.variables ?? {}) };
  return (
    <Section
      title="Editor"
      description="Personal settings. They never change what other people see."
    >
      <Row label="Font size">
        <Select<string>
          label="Font size"
          value={String(p.editorFontSize)}
          onChange={(v) => {
            save({ editorFontSize: Number(v) });
          }}
          options={[12, 13, 14, 15, 16, 18, 20].map((n) => ({
            value: String(n),
            label: `${String(n)} px`,
          }))}
        />
      </Row>
      <Row label="Tab size" description="Spaces inserted for the Tab key.">
        <SegmentedControl<'2' | '4' | '8'>
          label="Tab size"
          value={String(p.editorTabSize) as '2' | '4' | '8'}
          onChange={(v) => {
            save({ editorTabSize: Number(v) as 2 | 4 | 8 });
          }}
          segments={[
            { value: '2', label: '2' },
            { value: '4', label: '4' },
            { value: '8', label: '8' },
          ]}
        />
      </Row>
      <Switch
        label="Word wrap"
        description="Wrap long lines instead of scrolling sideways."
        checked={p.editorWordWrap}
        onCheckedChange={(v) => {
          save({ editorWordWrap: v });
        }}
      />
      <Switch
        label="Minimap"
        description="A zoomed-out outline of the file beside the editor."
        checked={p.editorMinimap}
        onCheckedChange={(v) => {
          save({ editorMinimap: v });
        }}
      />
    </Section>
  );
}

function ProfileSection() {
  const user = useAuth((s) => s.user);
  const [name, setName] = useState(user?.displayName ?? '');
  const [color, setColor] = useState(user?.avatarColor ?? 0);
  const [error, setError] = useState<string>();
  const update = useUpdateProfile();
  if (!user) return null;
  const dirty = name.trim() !== user.displayName || color !== user.avatarColor;
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a display name.');
      return;
    }
    update.mutate(
      { displayName: name.trim(), avatarColor: color },
      {
        onSuccess: () => {
          toast('Profile saved', { tone: 'success' });
        },
        onError: (err) => {
          setError(err instanceof ApiError ? err.message : 'Could not save your profile.');
        },
      },
    );
  };
  return (
    <Section title="Profile" description={`Signed in as @${user.username} (${user.email}).`}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="flex items-center gap-4">
          <Avatar user={{ displayName: name || user.displayName, avatarColor: color }} size={44} />
          <div className="flex-1">
            <Field
              label="Display name"
              hint="Shown on your cursor and in member lists."
              error={error}
            >
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={name}
                  maxLength={64}
                  autoComplete="name"
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(undefined);
                  }}
                />
              )}
            </Field>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-fg">Cursor color</span>
          <RadioGroup.Root
            value={String(color)}
            onValueChange={(v: string) => {
              setColor(Number(v));
            }}
            aria-label="Cursor color"
            className="flex flex-wrap gap-2"
          >
            {Array.from({ length: AVATAR_COLOR_COUNT }, (_, i) => (
              <RadioGroup.Item
                key={i}
                value={String(i)}
                aria-label={PRESENCE_NAMES[i]}
                title={PRESENCE_NAMES[i]}
                className="flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-surface data-[state=checked]:ring-2 data-[state=checked]:ring-border-strong"
                style={{ background: presenceVar(i) }}
              >
                <RadioGroup.Indicator>
                  <Check size={14} strokeWidth={2.5} className="text-white" />
                </RadioGroup.Indicator>
              </RadioGroup.Item>
            ))}
          </RadioGroup.Root>
        </div>
        <div>
          <Button type="submit" variant="primary" disabled={!dirty} loading={update.isPending}>
            Save profile
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = useChangePassword();
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const parsed = ChangePasswordRequestSchema.safeParse({
      currentPassword: current,
      newPassword: next,
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      return;
    }
    change.mutate(parsed.data, {
      onSuccess: () => {
        setCurrent('');
        setNext('');
        toast('Password changed', {
          tone: 'success',
          description: 'Other devices were signed out.',
        });
      },
      onError: (err) => {
        if (err instanceof ApiError && err.details.length > 0) setErrors(err.fieldErrors());
        else
          setErrors({
            currentPassword:
              err instanceof ApiError ? err.message : 'Could not change your password.',
          });
      },
    });
  };
  return (
    <Section title="Password" description="Changing it signs you out on your other devices.">
      <form onSubmit={submit} className="flex max-w-sm flex-col gap-4" noValidate>
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={useAuth.getState().user?.username ?? ''}
          readOnly
          hidden
        />
        <Field label="Current password" error={errors.currentPassword}>
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              autoComplete="current-password"
              aria-describedby={describedBy}
              invalid={invalid}
              value={current}
              onChange={(e) => {
                setCurrent(e.target.value);
                setErrors({});
              }}
            />
          )}
        </Field>
        <Field
          label="New password"
          hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters.`}
          error={errors.newPassword}
        >
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              aria-describedby={describedBy}
              invalid={invalid}
              value={next}
              onChange={(e) => {
                setNext(e.target.value);
                setErrors({});
              }}
            />
          )}
        </Field>
        <div>
          <Button type="submit" loading={change.isPending}>
            Change password
          </Button>
        </div>
      </form>
    </Section>
  );
}

function DeleteAccountSection() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [owned, setOwned] = useState<'transfer' | 'delete'>('transfer');
  const [error, setError] = useState<string>();
  const del = useDeleteAccount();
  const navigate = useNavigate();
  // Follows the session, not the account: a linked account signed in with its SyncLab password must
  // still confirm it (the server requires it unless the request comes with a Clerk session).
  const needsPassword = useAuth((st) => st.provider !== 'clerk');
  return (
    <Section
      title="Delete account"
      description="Removes your account, your memberships and your sessions."
    >
      <div>
        <Button
          variant="danger"
          onClick={() => {
            setOpen(true);
          }}
        >
          Delete account…
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setPassword('');
            setError(undefined);
          }
        }}
        title="Delete your account?"
        description="This cannot be undone. Choose what happens to rooms you own."
        confirmLabel="Delete account"
        onConfirm={async () => {
          if (needsPassword && !password) {
            setError('Enter your password to confirm.');
            return;
          }
          try {
            const res = await del.mutateAsync(
              needsPassword ? { password, ownedRooms: owned } : { ownedRooms: owned },
            );
            useAuth.getState().clear();
            void navigate('/', { replace: true });
            toast('Your account was deleted', {
              description: `${String(res.transferred)} rooms handed over, ${String(res.deleted)} deleted.`,
            });
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Could not delete your account.');
          }
        }}
      >
        <div className="flex flex-col gap-4">
          <RadioGroup.Root
            value={owned}
            onValueChange={(v: string) => {
              setOwned(v === 'delete' ? 'delete' : 'transfer');
            }}
            aria-label="Rooms you own"
            className="flex flex-col gap-2"
          >
            {[
              {
                value: 'transfer',
                label: 'Hand them over',
                text: 'The longest-standing editor becomes the owner. Empty rooms are deleted.',
              },
              {
                value: 'delete',
                label: 'Delete them',
                text: 'Remove the rooms, their code and drawings for everyone.',
              },
            ].map((o) => (
              <label
                key={o.value}
                className="flex cursor-pointer gap-3 rounded-sm border border-separator p-3 has-[[data-state=checked]]:border-accent-text has-[[data-state=checked]]:bg-accent-soft"
              >
                <RadioGroup.Item
                  value={o.value}
                  className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-border-strong data-[state=checked]:border-accent data-[state=checked]:bg-accent"
                >
                  <RadioGroup.Indicator className="size-1.5 rounded-full bg-white" />
                </RadioGroup.Item>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-fg">{o.label}</span>
                  <span className="text-xs text-fg-secondary">{o.text}</span>
                </span>
              </label>
            ))}
          </RadioGroup.Root>
          {needsPassword ? (
            <Field label="Password" error={error}>
              {({ id, describedBy, invalid }) => (
                <PasswordInput
                  id={id}
                  autoComplete="current-password"
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(undefined);
                  }}
                />
              )}
            </Field>
          ) : (
            error && <Banner tone="danger" title={error} />
          )}
        </div>
      </ConfirmDialog>
    </Section>
  );
}

export default function Settings() {
  useDocumentTitle('Settings');
  const [params, setParams] = useSearchParams();
  const user = useAuth((s) => s.user);
  const tab = TABS.find((t) => t === params.get('tab')) ?? 'appearance';
  return (
    <main className="flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-6 md:px-8 md:py-8">
      <h1 className="text-xl font-semibold text-fg">Settings</h1>
      <Tabs<Tab>
        label="Settings sections"
        value={tab}
        onChange={(t) => {
          setParams(t === 'appearance' ? {} : { tab: t }, { replace: true });
        }}
        items={[
          { value: 'appearance', label: 'Appearance', content: <AppearanceTab /> },
          { value: 'editor', label: 'Editor', content: <EditorTab /> },
          {
            value: 'account',
            label: 'Account',
            content: (
              <>
                <ProfileSection />
                {user?.authProvider === 'clerk' && clerkEnabled ? (
                  <Suspense fallback={null}>
                    <ClerkSecuritySection />
                  </Suspense>
                ) : (
                  <PasswordSection />
                )}
                <DeleteAccountSection />
              </>
            ),
          },
          { value: 'assistant', label: 'AI connections', content: <AssistantConnectionsSection /> },
          {
            value: 'shortcuts',
            label: 'Shortcuts',
            content: (
              <Section title="Keyboard shortcuts">
                <ShortcutList />
              </Section>
            ),
          },
        ]}
      />
    </main>
  );
}
