import type { Language, Me, RoomDetail } from '@synclab/shared';
import {
  DEFAULT_PREFERENCES,
  LANGUAGE_FILENAMES,
  LANGUAGE_LABELS,
  LANGUAGES,
} from '@synclab/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Play, UserPlus, Users } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  type PanelImperativeHandle,
} from 'react-resizable-panels';
import { Link, useParams } from 'react-router';
import { useAuth } from '../api/auth-store';
import { ApiError } from '../api/client';
import { keys, usePreferences, useRenameRoom, useRoom } from '../api/queries';
import { ThemeToggleButton } from '../components/theme/AppearanceControls';
import { AvatarStack } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { buttonClass } from '../components/ui/button-class';
import { IconButton } from '../components/ui/IconButton';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Select } from '../components/ui/Select';
import { Spinner } from '../components/ui/Spinner';
import { Banner, ConnectionPill, StatusChip } from '../components/ui/Status';
import { useUi } from '../app/ui-store';
import { MOD, useHotkeys } from '../lib/hotkeys';
import { DESKTOP_QUERY, useMediaQuery } from '../lib/media';
import { toast } from '../lib/toast';
import { ConsolePane } from '../room/console/ConsolePane';
import { isFinal, useExecutionEvents, useExecutions, useRunCode } from '../room/executions';
import {
  useConnectionState,
  usePresence,
  useRoomConnection,
  useSharedLanguage,
} from '../room/hooks';
import type { RoomConnection } from '../room/room-connection';
import { InviteDialog, MembersDialog } from '../room/RoomDialogs';
import { ForbiddenRoom, RemovedFromRoom, RoomGone } from './system/SystemPages';

const CodeEditor = lazy(() => import('../room/editor/CodeEditor'));
const WhiteboardPane = lazy(() => import('../room/whiteboard/WhiteboardPane'));

type View = 'editor' | 'split' | 'board';
const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

function PaneSpinner({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center text-fg-secondary">
      <Spinner size={18} label={label} />
    </div>
  );
}

function RoomTitle({ room }: { room: RoomDetail }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.name);
  const rename = useRenameRoom();
  const save = () => {
    setEditing(false);
    const next = name.trim();
    if (!next || next === room.name) {
      setName(room.name);
      return;
    }
    rename.mutate(
      { id: room.id, name: next },
      {
        onError: (err) => {
          setName(room.name);
          toast('Could not rename the room', {
            tone: 'danger',
            description: err instanceof ApiError ? err.message : undefined,
          });
        },
      },
    );
  };
  if (room.role === 'owner' && editing) {
    return (
      <input
        autoFocus
        aria-label="Room name"
        value={name}
        maxLength={80}
        onChange={(e) => {
          setName(e.target.value);
        }}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') {
            setName(room.name);
            setEditing(false);
          }
        }}
        className="h-7 min-w-0 max-w-64 rounded-xs border border-accent-text bg-surface px-2 text-sm font-semibold text-fg outline-none"
      />
    );
  }
  return room.role === 'owner' ? (
    <button
      type="button"
      title="Rename room"
      onClick={() => {
        setName(room.name);
        setEditing(true);
      }}
      className="min-w-0 truncate rounded-xs px-1.5 py-0.5 text-sm font-semibold text-fg hover:bg-fill"
    >
      {room.name}
    </button>
  ) : (
    <h1 className="min-w-0 truncate px-1.5 text-sm font-semibold text-fg">{room.name}</h1>
  );
}

function download(text: string, language: Language): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = LANGUAGE_FILENAMES[language];
  a.click();
  URL.revokeObjectURL(url);
}

function Workspace({ room, me, conn }: { room: RoomDetail; me: Me; conn: RoomConnection }) {
  const qc = useQueryClient();
  const status = useConnectionState(conn, (s) => s.status);
  const synced = useConnectionState(conn, (s) => s.synced);
  const role = useConnectionState(conn, (s) => s.role) ?? room.role;
  const lastEvent = useConnectionState(conn, (s) => s.lastEvent);
  const [language, setLanguage] = useSharedLanguage(conn.doc);
  const presence = usePresence(conn.provider.awareness, me.id);
  const prefs = usePreferences(true).data ?? DEFAULT_PREFERENCES;
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [view, setView] = useState<View>('split');
  const [mobileTab, setMobileTab] = useState<'editor' | 'board' | 'console'>('editor');
  const editorPanel = useRef<PanelImperativeHandle | null>(null);
  const consolePanel = useRef<PanelImperativeHandle | null>(null);
  const consoleLayout = useDefaultLayout({ id: 'synclab-room-console', storage: localStorage });
  const boardPanel = useRef<PanelImperativeHandle | null>(null);
  const layout = useDefaultLayout({ id: 'synclab-room-panes', storage: localStorage });
  const readOnly = role === 'viewer';
  const text = useMemo(() => conn.doc.getText('monaco'), [conn]);
  // Only one layout is mounted, so there is one editor and one whiteboard on the page.
  const desktop = useMediaQuery(DESKTOP_QUERY);

  // Code execution: history (kept live by pushed events), input and the Run action.
  const executions = useExecutions(room.id);
  useExecutionEvents(conn, room.id);
  const runCode = useRunCode(room.id);
  const [stdin, setStdin] = useState('');
  // null follows the newest run; picking one from the history pins it.
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const runs = useMemo(() => executions.data ?? [], [executions.data]);
  const myRunActive = runs.some((r) => r.ranBy.id === me.id && !isFinal(r));
  const { mutate: startRun, isPending: runPending } = runCode;
  const run = useCallback(() => {
    if (readOnly || runPending) return;
    setSelectedRun(null);
    setMobileTab('console');
    consolePanel.current?.expand();
    startRun(
      { language, source: text.toJSON(), stdin },
      {
        onError: (err) => {
          toast(err instanceof ApiError ? err.message : 'Could not start the run. Try again.', {
            tone: 'danger',
          });
        },
      },
    );
  }, [readOnly, runPending, startRun, language, text, stdin]);
  useHotkeys([{ key: 'enter', mod: true, whileTyping: true, handler: run }]);

  // Announce ourselves; the server replaces this with the verified identity.
  useEffect(() => {
    conn.provider.awareness.setLocalStateField('user', {
      id: me.id,
      name: me.displayName,
      color: me.avatarColor,
    });
  }, [conn, me.id, me.displayName, me.avatarColor]);

  // React to room events: keep caches fresh and tell the user about their own role changes.
  useEffect(() => {
    if (!lastEvent) return;
    switch (lastEvent.type) {
      case 'room-renamed':
        qc.setQueryData<RoomDetail>(keys.room(room.id), (r) =>
          r ? { ...r, name: lastEvent.name } : r,
        );
        void qc.invalidateQueries({ queryKey: keys.rooms });
        return;
      case 'member-joined':
      case 'member-removed':
        void qc.invalidateQueries({ queryKey: keys.members(room.id) });
        void qc.invalidateQueries({ queryKey: keys.room(room.id) });
        return;
      case 'member-updated':
        void qc.invalidateQueries({ queryKey: keys.members(room.id) });
        if (lastEvent.userId === me.id) {
          qc.setQueryData<RoomDetail>(keys.room(room.id), (r) =>
            r ? { ...r, role: lastEvent.role } : r,
          );
          if (lastEvent.role === 'viewer') {
            toast('You can now only view this room', {
              description: 'The owner changed your role. Others can still see your cursor.',
            });
          } else {
            toast(
              lastEvent.role === 'owner' ? 'You are now the owner' : 'You can now edit this room',
              {
                tone: 'success',
              },
            );
          }
        }
        return;
      default:
        return;
    }
  }, [lastEvent, qc, room.id, me.id]);

  useEffect(() => {
    document.title = `${room.name} · SyncLab`;
  }, [room.name]);

  // Offer this room's actions in the command palette while the room is open.
  const setContextActions = useUi((s) => s.setContextActions);
  useEffect(() => {
    const I = { size: 16, strokeWidth: 1.5 } as const;
    setContextActions([
      {
        id: 'download',
        label: 'Download code',
        icon: <Download {...I} />,
        run: () => {
          download(text.toJSON(), language);
        },
      },
      {
        id: 'members',
        label: 'Show members',
        icon: <Users {...I} />,
        run: () => {
          setMembersOpen(true);
        },
      },
      ...(room.role === 'owner'
        ? [
            {
              id: 'invite',
              label: 'Invite people',
              icon: <UserPlus {...I} />,
              run: () => {
                setInviteOpen(true);
              },
            },
          ]
        : []),
    ]);
    return () => {
      setContextActions([]);
    };
  }, [setContextActions, text, language, room.role]);

  const applyView = (v: View) => {
    setView(v);
    if (v === 'editor') {
      editorPanel.current?.expand();
      boardPanel.current?.collapse();
    } else if (v === 'board') {
      boardPanel.current?.expand();
      editorPanel.current?.collapse();
    } else {
      editorPanel.current?.expand();
      boardPanel.current?.expand();
    }
  };

  const onlineIds = useMemo(() => new Set(presence.map((p) => p.id)), [presence]);
  const presentUsers = presence.map((p) => ({
    id: p.id,
    displayName: p.self ? `${p.name} (you)` : p.name,
    avatarColor: p.color,
  }));
  const editor = (
    <Suspense fallback={<PaneSpinner label="Loading editor" />}>
      <CodeEditor
        text={text}
        awareness={conn.provider.awareness}
        language={language}
        readOnly={readOnly}
        prefs={prefs}
        onRun={run}
      />
    </Suspense>
  );
  const consolePane = (
    <ConsolePane
      runs={runs}
      selectedJobId={selectedRun}
      onSelect={setSelectedRun}
      stdin={stdin}
      onStdinChange={setStdin}
      readOnly={readOnly}
      selfId={me.id}
    />
  );
  const board = (
    <Suspense fallback={<PaneSpinner label="Loading whiteboard" />}>
      <WhiteboardPane
        doc={conn.doc}
        awareness={conn.provider.awareness}
        readOnly={readOnly}
        selfId={me.id}
      />
    </Suspense>
  );
  const disconnected = synced && (status === 'reconnecting' || status === 'offline');

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <header className="glass z-20 flex h-12 shrink-0 items-center gap-2 border-x-0 border-t-0 px-2 sm:px-3">
        <Link to="/rooms" className={buttonClass('ghost', 'sm')} aria-label="Back to rooms">
          <ArrowLeft size={16} strokeWidth={1.5} />
        </Link>
        <RoomTitle room={room} />
        {role !== 'owner' && (
          <StatusChip tone={role === 'viewer' ? 'neutral' : 'accent'}>
            {ROLE_LABEL[role]}
          </StatusChip>
        )}
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <div className="hidden sm:block">
            <AvatarStack users={presentUsers} size={24} max={4} />
          </div>
          <ConnectionPill state={status} />
          <div className="hidden lg:block">
            <SegmentedControl<View>
              label="Layout"
              size="sm"
              value={view}
              onChange={applyView}
              segments={[
                { value: 'editor', label: 'Code' },
                { value: 'split', label: 'Split' },
                { value: 'board', label: 'Board' },
              ]}
            />
          </div>
          {!readOnly && (
            <Button
              size="sm"
              variant="primary"
              icon={<Play size={14} strokeWidth={2} />}
              loading={runPending || myRunActive}
              onClick={run}
              title={`Run (${MOD}+Enter)`}
            >
              Run
            </Button>
          )}
          <Select<Language>
            label="Language"
            size="sm"
            value={language}
            disabled={readOnly}
            onChange={setLanguage}
            options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
          />
          {/* On phones the header keeps room for the title; Download is in the command palette. */}
          <span className="hidden sm:inline-flex">
            <IconButton
              label="Download code"
              onClick={() => {
                download(text.toJSON(), language);
              }}
            >
              <Download size={16} strokeWidth={1.5} />
            </IconButton>
          </span>
          <IconButton
            label="Members"
            onClick={() => {
              setMembersOpen(true);
            }}
          >
            <Users size={16} strokeWidth={1.5} />
          </IconButton>
          {room.role === 'owner' && (
            <Button
              size="sm"
              onClick={() => {
                setInviteOpen(true);
              }}
            >
              Share
            </Button>
          )}
          <span className="hidden sm:inline-flex">
            <ThemeToggleButton />
          </span>
        </div>
      </header>

      {(readOnly || disconnected) && (
        <div className="flex flex-col gap-2 border-b border-separator px-3 py-2">
          {readOnly && (
            <Banner tone="info" title="You are viewing this room">
              You can follow along and see everyone's cursors. Ask the owner for edit access to
              change code or the drawing.
            </Banner>
          )}
          {disconnected && (
            <Banner
              tone="warning"
              title={status === 'offline' ? 'You are offline' : 'Reconnecting…'}
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    conn.retryNow();
                  }}
                >
                  Retry now
                </Button>
              }
            >
              Keep working. Your edits are kept in this tab and sync as soon as the connection
              returns.
            </Banner>
          )}
        </div>
      )}

      <main className="min-h-0 flex-1">
        {!synced ? (
          <PaneSpinner label="Syncing room" />
        ) : desktop ? (
          <div className="h-full">
            <Group
              orientation="horizontal"
              defaultLayout={layout.defaultLayout}
              onLayoutChanged={layout.onLayoutChanged}
              className="h-full"
            >
              <Panel
                id="editor"
                panelRef={editorPanel}
                defaultSize="55%"
                minSize="20%"
                collapsible
                collapsedSize="0%"
              >
                <Group
                  orientation="vertical"
                  defaultLayout={consoleLayout.defaultLayout}
                  onLayoutChanged={consoleLayout.onLayoutChanged}
                  className="h-full"
                >
                  <Panel id="code" defaultSize="70%" minSize="25%">
                    <section aria-label="Code editor" className="h-full bg-surface">
                      {editor}
                    </section>
                  </Panel>
                  <Separator className="h-px bg-separator outline-none transition-colors hover:bg-accent-text" />
                  <Panel
                    id="console"
                    panelRef={consolePanel}
                    defaultSize="30%"
                    minSize="12%"
                    collapsible
                    collapsedSize="0%"
                  >
                    {consolePane}
                  </Panel>
                </Group>
              </Panel>
              <Separator className="w-px bg-separator outline-none transition-colors hover:bg-accent-text" />
              <Panel
                id="board"
                panelRef={boardPanel}
                defaultSize="45%"
                minSize="20%"
                collapsible
                collapsedSize="0%"
              >
                <section aria-label="Whiteboard" className="h-full">
                  {board}
                </section>
              </Panel>
            </Group>
          </div>
        ) : (
          <div className="flex h-full flex-col">
            <div className="flex justify-center border-b border-separator py-2">
              <SegmentedControl<'editor' | 'board' | 'console'>
                label="Show"
                size="sm"
                value={mobileTab}
                onChange={setMobileTab}
                segments={[
                  { value: 'editor', label: 'Code' },
                  { value: 'console', label: 'Console' },
                  { value: 'board', label: 'Whiteboard' },
                ]}
              />
            </div>
            <div className="min-h-0 flex-1 bg-surface">
              {mobileTab === 'editor' ? editor : mobileTab === 'board' ? board : consolePane}
            </div>
          </div>
        )}
      </main>

      <MembersDialog
        room={room}
        selfId={me.id}
        onlineIds={onlineIds}
        open={membersOpen}
        onOpenChange={setMembersOpen}
      />
      {room.role === 'owner' && (
        <InviteDialog room={room} open={inviteOpen} onOpenChange={setInviteOpen} />
      )}
    </div>
  );
}

/** /rooms/:id: membership check, then the collaborative workspace. */
export default function RoomPage() {
  const { id = '' } = useParams();
  const room = useRoom(id);
  const me = useAuth((s) => s.user);
  const conn = useRoomConnection(room.data ? id : '', room.data?.role ?? 'viewer', me?.id ?? '');
  const gone = useConnectionState(conn, (s) => s.gone);

  if (gone === 'removed') return <RemovedFromRoom />;
  if (gone === 'deleted') return <RoomGone />;
  if (gone === 'forbidden') return <ForbiddenRoom />;
  if (room.isError) {
    if (room.error instanceof ApiError && room.error.status === 403) return <ForbiddenRoom />;
    return <RoomGone />;
  }
  if (room.isPending || !me || !conn) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-fg-secondary">
        <Spinner size={20} label="Opening room" />
      </div>
    );
  }
  return <Workspace room={room.data} me={me} conn={conn} />;
}
