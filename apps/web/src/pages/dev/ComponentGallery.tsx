import type { Language } from '@synclab/shared';
import { LANGUAGE_LABELS } from '@synclab/shared';
import {
  ArrowUpRight,
  Copy,
  Download,
  FolderOpen,
  LogOut,
  MousePointer2,
  Pencil,
  Play,
  Plus,
  Search,
  Settings,
  Share2,
  Square,
  Trash2,
  Type,
  UserPlus,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Logo, LogoMark } from '../../components/brand/Logo';
import { AccentPicker, ThemeSegmented } from '../../components/theme/AppearanceControls';
import { ThemeToggleButton } from '../../components/theme/ThemeToggleButton';
import { Avatar, AvatarStack } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Field, Input, PasswordInput, Textarea } from '../../components/ui/Field';
import { IconButton } from '../../components/ui/IconButton';
import { Kbd } from '../../components/ui/Kbd';
import { Menu, MenuItem, MenuLabel, MenuSeparator, Popover } from '../../components/ui/Menu';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { Select } from '../../components/ui/Select';
import {
  Banner,
  ConnectionPill,
  EmptyState,
  Skeleton,
  StatusChip,
} from '../../components/ui/Status';
import { Switch } from '../../components/ui/Switch';
import { Tabs } from '../../components/ui/Tabs';
import { useDocumentTitle } from '../../lib/title';
import { toast } from '../../lib/toast';
import { Tooltip } from '../../components/ui/Tooltip';
import { presence, PRESENCE_NAMES, typeScale } from '../../design/tokens';

const I = { size: 16, strokeWidth: 1.5 } as const;

/** Literal class names so Tailwind can see them. */
const TYPE_CLASS = {
  '3xl': 'text-3xl font-semibold',
  '2xl': 'text-2xl font-semibold',
  xl: 'text-xl font-semibold',
  lg: 'text-lg font-semibold',
  base: 'text-base',
  sm: 'text-sm',
  xs: 'text-xs',
  '2xs': 'text-2xs',
} as const;

const PEOPLE = [
  { id: '1', displayName: 'Ada Lovelace', avatarColor: 0 },
  { id: '2', displayName: 'Grace Hopper', avatarColor: 3 },
  { id: '3', displayName: 'Alan Turing', avatarColor: 5 },
  { id: '4', displayName: 'Edsger Dijkstra', avatarColor: 1 },
  { id: '5', displayName: 'Barbara Liskov', avatarColor: 2 },
  { id: '6', displayName: 'Ken Thompson', avatarColor: 4 },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t border-separator py-8">
      <h2 id={id} className="text-lg font-semibold text-fg">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Swatch({ name, value, note }: { name: string; value: string; note?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className="size-8 shrink-0 rounded-xs border border-separator"
        style={{ background: value }}
      />
      <div className="flex flex-col">
        <span className="text-xs font-medium text-fg">{name}</span>
        <span className="font-mono text-2xs text-fg-secondary">{note ?? value}</span>
      </div>
    </div>
  );
}

export default function ComponentGallery() {
  useDocumentTitle('Components');
  const [lang, setLang] = useState<Language>('cpp');
  const [view, setView] = useState<'split' | 'editor' | 'board'>('split');
  const [tab, setTab] = useState<'output' | 'history'>('output');
  const [wrap, setWrap] = useState(true);
  const [minimap, setMinimap] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="glass sticky top-0 z-30 border-x-0 border-t-0">
        <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-4 px-4 md:px-8">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="text-sm text-fg-secondary">Components</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:block">
              <AccentPicker />
            </div>
            <ThemeSegmented size="sm" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-16 md:px-8">
        <div className="flex flex-col gap-2 py-10">
          <h1 className="text-xl font-semibold text-fg">Design system</h1>
          <p className="max-w-xl text-base text-fg-secondary">
            Every SyncLab screen is built from these parts. Values come from{' '}
            <code className="text-sm text-fg">src/design/tokens.ts</code>; see docs/DESIGN.md for
            the rules behind them.
          </p>
        </div>

        <Section id="brand" title="Brand">
          <div className="flex flex-wrap items-center gap-8">
            <Logo size={28} />
            <LogoMark size={48} tile />
            <LogoMark size={32} className="text-fg" />
            <LogoMark size={20} className="text-fg-secondary" />
          </div>
        </Section>

        <Section id="type" title="Typography">
          <div className="flex flex-col gap-3">
            {Object.entries(typeScale)
              .reverse()
              .map(([k, [size, lh]]) => (
                <div key={k} className="flex items-baseline gap-6">
                  <span className="w-20 shrink-0 font-mono text-2xs tabular-nums text-fg-secondary">
                    {size}/{lh}
                  </span>
                  <span
                    className={`${TYPE_CLASS[k as keyof typeof TYPE_CLASS]} text-fg sm:truncate`}
                  >
                    Write, sketch and run code together
                  </span>
                </div>
              ))}
            <div className="flex items-baseline gap-6">
              <span className="w-20 shrink-0 font-mono text-2xs text-fg-secondary">mono 13</span>
              <span className="font-mono text-sm text-fg">
                std::cout &lt;&lt; &quot;Hello, &quot; &lt;&lt; name;
              </span>
            </div>
          </div>
        </Section>

        <Section id="color" title="Color">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Swatch name="canvas" value="var(--canvas)" note="background" />
            <Swatch name="surface" value="var(--surface)" note="panels" />
            <Swatch name="surface-2" value="var(--surface-2)" note="inputs" />
            <Swatch name="surface-3" value="var(--surface-3)" note="selected" />
            <Swatch name="accent" value="var(--accent)" note="fill" />
            <Swatch name="accent-text" value="var(--accent-text)" note="links, focus" />
            <Swatch name="success" value="var(--success)" note="passed runs" />
            <Swatch name="danger" value="var(--danger)" note="errors" />
          </div>
          <div className="flex flex-col gap-2 pt-2">
            <span className="text-xs font-medium text-fg-secondary">Presence</span>
            <div className="flex flex-wrap gap-3">
              {presence.map((c, i) => (
                <span
                  key={c}
                  className="inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium text-white"
                  style={{ background: c }}
                >
                  {PRESENCE_NAMES[i]}
                </span>
              ))}
            </div>
          </div>
        </Section>

        <Section id="buttons" title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={<Play {...I} />}>
              Run
            </Button>
            <Button icon={<Share2 {...I} />}>Share</Button>
            <Button variant="ghost" icon={<Download {...I} />}>
              Download
            </Button>
            <Button variant="danger" icon={<Trash2 {...I} />}>
              Delete room
            </Button>
            <Button variant="primary" loading>
              Running
            </Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg">
              Create room
            </Button>
            <Button size="lg">Join with a code</Button>
            <Button size="sm" icon={<Plus size={14} strokeWidth={1.5} />}>
              New room
            </Button>
            <div className="flex items-center gap-1">
              <IconButton label="Copy code" shortcut={['Ctrl', 'C']}>
                <Copy {...I} />
              </IconButton>
              <IconButton label="Invite people">
                <UserPlus {...I} />
              </IconButton>
              <IconButton label="Settings">
                <Settings {...I} />
              </IconButton>
              <ThemeToggleButton />
            </div>
          </div>
        </Section>

        <Section id="inputs" title="Inputs">
          <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
            <Field label="Room name" hint="Shown to everyone in the room.">
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  defaultValue="Graph algorithms"
                />
              )}
            </Field>
            <Field label="Search rooms" hideLabel>
              {({ id }) => (
                <Input
                  id={id}
                  leading={<Search size={14} strokeWidth={1.5} />}
                  placeholder="Search rooms"
                />
              )}
            </Field>
            <Field label="Password" error="Use at least 10 characters.">
              {({ id, describedBy, invalid }) => (
                <PasswordInput
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  defaultValue="short"
                />
              )}
            </Field>
            <Field label="Invite code">
              {({ id }) => (
                <Input id={id} className="font-mono" defaultValue="Kx9_fQ2mPa7L" readOnly />
              )}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Program input (stdin)" hint="Sent to the program when you press Run.">
                {({ id, describedBy }) => (
                  <Textarea
                    id={id}
                    aria-describedby={describedBy}
                    className="font-mono"
                    defaultValue="Ada"
                  />
                )}
              </Field>
            </div>
          </div>
        </Section>

        <Section id="selection" title="Selection">
          <div className="flex flex-wrap items-center gap-4">
            <SegmentedControl
              label="Layout"
              value={view}
              onChange={setView}
              segments={[
                { value: 'editor', label: 'Editor' },
                { value: 'split', label: 'Split' },
                { value: 'board', label: 'Whiteboard' },
              ]}
            />
            <Select<Language>
              label="Language"
              value={lang}
              onChange={setLang}
              options={(['cpp', 'python', 'javascript'] as const).map((l) => ({
                value: l,
                label: LANGUAGE_LABELS[l],
              }))}
            />
            <AccentPicker />
          </div>
          <div className="flex max-w-sm flex-col gap-4 rounded-md border border-separator bg-surface p-4">
            <Switch label="Word wrap" checked={wrap} onCheckedChange={setWrap} />
            <Switch
              label="Minimap"
              description="A zoomed-out outline beside the editor."
              checked={minimap}
              onCheckedChange={setMinimap}
            />
          </div>
          <div className="max-w-xl rounded-md border border-separator bg-surface px-3">
            <Tabs
              label="Console"
              value={tab}
              onChange={setTab}
              items={[
                {
                  value: 'output',
                  label: 'Output',
                  content: <p className="py-3 font-mono text-sm text-fg">Hello, Ada!</p>,
                },
                {
                  value: 'history',
                  label: 'History',
                  content: (
                    <p className="py-3 text-sm text-fg-secondary">
                      Runs from the last hour appear here.
                    </p>
                  ),
                },
              ]}
            />
          </div>
        </Section>

        <Section id="overlays" title="Overlays">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => {
                setDialogOpen(true);
              }}
            >
              Open dialog
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmOpen(true);
              }}
            >
              Confirm delete
            </Button>
            <Menu trigger={<Button>Room menu</Button>} align="start">
              <MenuLabel>Algorithms lab</MenuLabel>
              <MenuItem icon={<Pencil size={14} strokeWidth={1.5} />} shortcut={['F2']}>
                Rename
              </MenuItem>
              <MenuItem icon={<UserPlus size={14} strokeWidth={1.5} />}>Invite people</MenuItem>
              <MenuItem icon={<Download size={14} strokeWidth={1.5} />}>Download code</MenuItem>
              <MenuSeparator />
              <MenuItem icon={<LogOut size={14} strokeWidth={1.5} />}>Leave room</MenuItem>
              <MenuItem icon={<Trash2 size={14} strokeWidth={1.5} />} tone="danger">
                Delete room
              </MenuItem>
            </Menu>
            <Popover trigger={<Button>Stroke color</Button>}>
              <div className="flex gap-2">
                {presence.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Use color ${c}`}
                    className="size-6 rounded-full border border-separator"
                    style={{ background: c }}
                  />
                ))}
              </div>
            </Popover>
            <Tooltip content="Run" shortcut={['Ctrl', 'Enter']}>
              <Button variant="ghost">Hover for tooltip</Button>
            </Tooltip>
            <Button
              variant="ghost"
              onClick={() => {
                toast('Invite link copied', {
                  tone: 'success',
                  description: 'Anyone with the link can ask to join.',
                });
              }}
            >
              Show toast
            </Button>
          </div>
          <Dialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            title="Invite people"
            description="Share this link. People who open it join as editors."
            footer={
              <>
                <Button
                  onClick={() => {
                    setDialogOpen(false);
                  }}
                >
                  Done
                </Button>
                <Button variant="primary" icon={<Copy {...I} />}>
                  Copy link
                </Button>
              </>
            }
          >
            <Input readOnly className="font-mono" value="https://synclab.local/join/Kx9_fQ2mPa7L" />
          </Dialog>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Delete “Algorithms lab”?"
            description="The code, drawing and run history are removed for all 4 members. This cannot be undone."
            confirmLabel="Delete room"
            onConfirm={() => {
              setConfirmOpen(false);
            }}
          />
        </Section>

        <Section id="people" title="People">
          <div className="flex flex-wrap items-center gap-6">
            <Avatar user={PEOPLE[0] ?? { displayName: 'Ada', avatarColor: 0 }} size={32} online />
            <Avatar
              user={PEOPLE[1] ?? { displayName: 'Grace', avatarColor: 3 }}
              size={32}
              online={false}
            />
            <AvatarStack users={PEOPLE} max={4} />
            <AvatarStack users={PEOPLE.slice(0, 3)} size={28} />
          </div>
        </Section>

        <Section id="status" title="Status">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip tone="success" dot>
              Success
            </StatusChip>
            <StatusChip tone="danger" dot>
              Compile error
            </StatusChip>
            <StatusChip tone="danger" dot>
              Runtime error
            </StatusChip>
            <StatusChip tone="warning" dot>
              Time limit exceeded
            </StatusChip>
            <StatusChip tone="warning" dot>
              Memory limit exceeded
            </StatusChip>
            <StatusChip tone="neutral" dot>
              Queued
            </StatusChip>
            <StatusChip tone="accent">Editor</StatusChip>
            <StatusChip>Viewer</StatusChip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionPill state="connected" />
            <ConnectionPill state="reconnecting" />
            <ConnectionPill state="offline" />
            <span className="flex items-center gap-1 text-xs text-fg-secondary">
              Shortcut <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </span>
          </div>
          <div className="flex max-w-xl flex-col gap-2">
            <Banner
              tone="warning"
              title="Reconnecting…"
              action={<Button size="sm">Retry now</Button>}
            >
              Your edits are kept locally and will sync when the connection returns.
            </Banner>
            <Banner tone="info" title="You are viewing this room">
              Ask the owner for edit access to change code or the drawing.
            </Banner>
            <Banner tone="danger" title="You were removed from this room">
              The owner removed your access. Your rooms are still on the dashboard.
            </Banner>
          </div>
        </Section>

        <Section id="feedback" title="Loading and empty states">
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <div
              className="flex flex-col gap-3 rounded-md border border-separator bg-surface p-4"
              aria-busy="true"
            >
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-3/4" />
              <div className="flex gap-1.5 pt-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="size-6 rounded-full" />
              </div>
            </div>
            <div className="rounded-md border border-separator bg-surface">
              <EmptyState
                icon={<FolderOpen size={20} strokeWidth={1.5} />}
                title="No rooms yet"
                action={
                  <Button variant="primary" icon={<Plus {...I} />}>
                    Create room
                  </Button>
                }
              >
                Create a room to start writing code with others, or join one with an invite link.
              </EmptyState>
            </div>
          </div>
        </Section>

        <Section id="surfaces" title="Surfaces">
          <div className="dot-grid relative h-56 overflow-hidden rounded-md border border-separator">
            <div className="absolute left-6 top-6 w-56 rounded-md border border-separator bg-surface p-4 shadow-2">
              <p className="text-sm font-medium text-fg">Popover</p>
              <p className="text-xs text-fg-secondary">Elevation 2, 14 px radius.</p>
            </div>
            <div className="glass absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full p-1 shadow-2">
              <IconButton label="Select" size="sm" active>
                <MousePointer2 {...I} />
              </IconButton>
              <IconButton label="Rectangle" size="sm">
                <Square {...I} />
              </IconButton>
              <IconButton label="Text" size="sm">
                <Type {...I} />
              </IconButton>
              <IconButton label="Pen" size="sm">
                <Pencil {...I} />
              </IconButton>
            </div>
            <a
              href="#brand"
              className="absolute right-4 top-4 inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline"
            >
              Back to top <ArrowUpRight size={14} strokeWidth={1.5} />
            </a>
          </div>
        </Section>
      </main>
    </div>
  );
}
