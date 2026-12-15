import type { Language, Me, RoomDetail } from '@synclab/shared';
import {
  DEFAULT_PREFERENCES,
  LANGUAGE_LABELS,
  LANGUAGES,
  MAIN_FILE_ID,
  languageForPath,
  projectLayoutError,
  withLanguageExtension,
} from '@synclab/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bot,
  Download,
  Globe,
  RefreshCw,
  X,
  FolderDown,
  PanelLeft,
  Play,
  Terminal,
  UserPlus,
  Users,
} from 'lucide-react';
import type * as Y from 'yjs';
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
import { ThemeToggleButton } from '../components/theme/ThemeToggleButton';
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
import { useDocumentTitle } from '../lib/title';
import { toast } from '../lib/toast';
import { createZip } from '../lib/zip';
import { ConsolePane } from '../room/console/ConsolePane';
import { TerminalPane } from '../room/terminal/TerminalPane';
import { AssistantPane } from '../room/assistant/AssistantPane';
import { isFinal, useExecutionEvents, useExecutions, useRunCode } from '../room/executions';
import { FileExplorer } from '../room/files/FileExplorer';
import { monacoLanguageFor } from '../room/files/languages';
import {
  fileText,
  ProjectError,
  renameEntry,
  snapshotFiles,
  switchLanguage,
  useProject,
  type FileEntry,
  type Project,
} from '../room/files/project';
import { importFiles, uploadPath } from '../room/files/upload';
import { useConnectionState, useFileViewers, usePresence, useRoomConnection } from '../room/hooks';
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

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadFile(doc: Y.Doc, file: FileEntry): void {
  const text = fileText(doc, file.id)?.toJSON() ?? '';
  save(new Blob([text], { type: 'text/plain;charset=utf-8' }), file.name);
}

/** The whole project as `<room-name>.zip`, with the files inside a folder of the same name. */
function downloadProject(doc: Y.Doc, project: Project, roomName: string): void {
  const folder =
    roomName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project';
  const encoder = new TextEncoder();
  const zip = createZip(
    snapshotFiles(doc, project).map((f) => ({
      path: `${folder}/${f.path}`,
      data: encoder.encode(f.content),
    })),
  );
  save(new Blob([zip], { type: 'application/zip' }), `${folder}.zip`);
}

/** Per-browser memory of the open file and the file panel; storage may be unavailable. */
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked or full; the choice just is not remembered.
  }
}
const openFileKey = (roomId: string) => `synclab:open-file:${roomId}`;
const openTabsKey = (roomId: string) => `synclab:open-tabs:${roomId}`;
function readOpenTabs(roomId: string): string[] | null {
  try {
    const saved: unknown = JSON.parse(readStored(openTabsKey(roomId)) ?? 'null');
    return Array.isArray(saved) && saved.every((id: unknown) => typeof id === 'string')
      ? [...new Set<string>(saved)]
      : null;
  } catch {
    return null;
  }
}
const assistantPanelKey = (roomId: string) => `synclab:assistant-panel:${roomId}`;
const FILES_PANEL_KEY = 'synclab:files-panel';

function runnable(entry: FileEntry | null | undefined): FileEntry | null {
  return entry?.kind === 'file' && languageForPath(entry.name) ? entry : null;
}

function Workspace({ room, me, conn }: { room: RoomDetail; me: Me; conn: RoomConnection }) {
  const qc = useQueryClient();
  const status = useConnectionState(conn, (s) => s.status);
  const synced = useConnectionState(conn, (s) => s.synced);
  const role = useConnectionState(conn, (s) => s.role) ?? room.role;
  const lastEvent = useConnectionState(conn, (s) => s.lastEvent);
  const presence = usePresence(conn.provider.awareness, me.id);
  const viewers = useFileViewers(conn.provider.awareness, me.id);
  const prefs = usePreferences(true).data ?? DEFAULT_PREFERENCES;
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [siteUrl, setSiteUrl] = useState<string | null>(null);
  const [view, setView] = useState<View>('split');
  const [mobileTab, setMobileTab] = useState<'editor' | 'board' | 'console' | 'assistant'>(
    'editor',
  );
  const [assistantOpen, setAssistantOpen] = useState(
    () => readStored(assistantPanelKey(room.id)) === 'open',
  );
  const editorPanel = useRef<PanelImperativeHandle | null>(null);
  const consolePanel = useRef<PanelImperativeHandle | null>(null);
  const consoleLayout = useDefaultLayout({ id: 'synclab-room-console', storage: localStorage });
  const boardPanel = useRef<PanelImperativeHandle | null>(null);
  const layout = useDefaultLayout({ id: 'synclab-room-panes', storage: localStorage });
  const readOnly = role === 'viewer';
  // Only one layout is mounted, so there is one editor and one whiteboard on the page.
  const desktop = useMediaQuery(DESKTOP_QUERY);

  // Project files: the tree is shared; which file is open is each person's own choice.
  const project = useProject(conn.doc);
  const [openId, setOpenId] = useState<string | null>(() => readStored(openFileKey(room.id)));
  const [lastRunnableId, setLastRunnableId] = useState<string | null>(null);
  const [filesPanel, setFilesPanel] = useState(() => readStored(FILES_PANEL_KEY) !== 'closed');
  const [mobileFiles, setMobileFiles] = useState(false);
  const showFiles = desktop ? filesPanel : mobileFiles;
  const [openIds, setOpenIds] = useState(() => readOpenTabs(room.id));
  const [previewTab, setPreviewTab] = useState<string | null>(null);
  const [previewSelected, setPreviewSelected] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const hasPreview = !!siteUrl && previewTab === siteUrl && !readOnly;
  const showingPreview = hasPreview && previewSelected;
  const tabs = useMemo(() => {
    const legacyFile = project.byId.get(openId ?? MAIN_FILE_ID);
    const initialFile = legacyFile?.kind === 'file' ? legacyFile : project.files[0];
    return (openIds ?? (initialFile ? [initialFile.id] : []))
      .map((id) => project.byId.get(id))
      .filter((file): file is FileEntry => file?.kind === 'file');
  }, [openIds, openId, project]);
  const selectedFile = tabs.find((file) => file.id === openId) ?? tabs.at(-1);
  const active = showingPreview ? null : selectedFile;
  const activeId = active?.id ?? null;
  function saveTabs(ids: string[], selected: string | null) {
    setOpenIds(ids);
    setOpenId(selected);
    writeStored(openTabsKey(room.id), JSON.stringify(ids));
    writeStored(openFileKey(room.id), selected ?? '');
  }
  const text = activeId === null ? null : fileText(conn.doc, activeId);
  const activeLanguage = active ? languageForPath(active.name) : null;
  // Run uses the open file when it is a program, otherwise the last program that was open.
  const runTarget = useMemo(
    () =>
      runnable(active) ??
      runnable(lastRunnableId === null ? null : project.byId.get(lastRunnableId)) ??
      runnable(project.byId.get(MAIN_FILE_ID)) ??
      project.files.find((f) => runnable(f)) ??
      null,
    [active, lastRunnableId, project],
  );
  function openFile(id: string) {
    const ids = tabs.map((file) => file.id);
    saveTabs(ids.includes(id) ? ids : [...ids, id], id);
    setPreviewSelected(false);
    if (runnable(project.byId.get(id))) setLastRunnableId(id);
    setMobileFiles(false);
  }
  function closeFile(id: string) {
    const index = tabs.findIndex((file) => file.id === id);
    const remaining = tabs.filter((file) => file.id !== id);
    const next = remaining[Math.min(index, remaining.length - 1)];
    saveTabs(
      remaining.map((file) => file.id),
      selectedFile?.id === id ? (next?.id ?? null) : (selectedFile?.id ?? null),
    );
    if (!remaining.length && hasPreview) setPreviewSelected(true);
  }
  function openPreview() {
    if (!siteUrl) return;
    setPreviewTab(siteUrl);
    setPreviewSelected(true);
    setMobileTab('editor');
    setMobileFiles(false);
    if (desktop && view === 'board') applyView('split');
    if (desktop) editorPanel.current?.expand();
  }
  const toggleFiles = () => {
    if (desktop) {
      writeStored(FILES_PANEL_KEY, filesPanel ? 'closed' : 'open');
      setFilesPanel(!filesPanel);
    } else {
      setMobileFiles(!mobileFiles);
    }
  };
  // A one-file room switches code like a single-file coding site: each language keeps its own code
  // in the room (D39). In a project with several files, the open file only changes its extension.
  const changeLanguage = (next: Language) => {
    if (!active) return;
    try {
      if (project.files.length === 1) switchLanguage(conn.doc, active.id, next);
      else renameEntry(conn.doc, active.id, withLanguageExtension(active.name, next));
    } catch (err) {
      toast(err instanceof ProjectError ? err.message : 'Could not change the language.', {
        tone: 'danger',
      });
    }
  };
  const upload = useCallback(
    (parentId: string | null, files: File[]) => {
      void importFiles(
        conn.doc,
        parentId,
        files.map((f) => ({ path: uploadPath(f), size: f.size, text: () => f.text() })),
      ).then(({ added, replaced, skipped }) => {
        const count = added + replaced;
        const skippedNote =
          skipped.length > 0
            ? `Skipped ${String(skipped.length)}: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '…' : ''}`
            : undefined;
        if (count === 0) {
          toast('No files were added', { tone: 'danger', description: skippedNote });
          return;
        }
        toast(`Added ${String(count)} ${count === 1 ? 'file' : 'files'}`, {
          tone: 'success',
          description: skippedNote,
        });
      });
    },
    [conn],
  );

  // Others see which file each person has open (dots in the file tree).
  useEffect(() => {
    conn.provider.awareness.setLocalStateField('file', activeId);
  }, [conn, activeId]);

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
  function run() {
    if (readOnly || runPending) return;
    const language = runTarget ? languageForPath(runTarget.name) : null;
    if (!runTarget || !language) {
      toast('There is nothing to run', {
        description: 'Create a .py, .js or .cpp file, then run it.',
      });
      return;
    }
    // The whole project goes with the run, so imports and includes between files work.
    const files = snapshotFiles(conn.doc, project);
    const layout = projectLayoutError(files.map((f) => f.path));
    if (layout) {
      toast(layout, { tone: 'danger' });
      return;
    }
    setSelectedRun(null);
    setTerminalOpen(false);
    setMobileTab('console');
    consolePanel.current?.expand();
    startRun(
      {
        language,
        entry: runTarget.path,
        source: files.find((f) => f.path === runTarget.path)?.content ?? '',
        files: files.filter((f) => f.path !== runTarget.path),
        stdin,
      },
      {
        onError: (err) => {
          toast(err instanceof ApiError ? err.message : 'Could not start the run. Try again.', {
            tone: 'danger',
          });
        },
      },
    );
  }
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

  useDocumentTitle(room.name);

  // Offer this room's actions in the command palette while the room is open.
  const setContextActions = useUi((s) => s.setContextActions);
  useEffect(() => {
    const I = { size: 16, strokeWidth: 1.5 } as const;
    setContextActions([
      ...(active
        ? [
            {
              id: 'download',
              label: `Download ${active.name}`,
              icon: <Download {...I} />,
              run: () => {
                downloadFile(conn.doc, active);
              },
            },
          ]
        : []),
      {
        id: 'download-project',
        label: 'Download project (.zip)',
        icon: <FolderDown {...I} />,
        run: () => {
          downloadProject(conn.doc, project, room.name);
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
  }, [setContextActions, conn, active, project, room.name, room.role]);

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
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-separator pl-1.5 pr-3">
        <IconButton
          size="sm"
          label={showFiles ? 'Hide files' : 'Show files'}
          active={showFiles}
          onClick={toggleFiles}
        >
          <PanelLeft size={16} strokeWidth={1.5} />
        </IconButton>
        <div
          aria-label="Open editor tabs"
          className="flex h-full min-w-0 items-stretch overflow-x-auto"
        >
          {tabs.map((file) => (
            <div
              key={file.id}
              className={`flex shrink-0 items-center border-r border-separator px-1 ${activeId === file.id ? 'border-b-2 border-b-accent-text bg-surface' : 'bg-canvas text-fg-secondary'}`}
            >
              <button
                type="button"
                aria-pressed={activeId === file.id}
                title={file.path}
                onClick={() => {
                  openFile(file.id);
                }}
                className="px-2 font-mono text-xs"
              >
                {file.name}
              </button>
              <IconButton
                size="sm"
                label={`Close ${file.path}`}
                onClick={() => {
                  closeFile(file.id);
                }}
              >
                <X size={12} />
              </IconButton>
            </div>
          ))}
          {hasPreview && (
            <div
              className={`flex shrink-0 items-center border-r border-separator px-1 ${showingPreview ? 'border-b-2 border-b-accent-text' : 'bg-canvas text-fg-secondary'}`}
            >
              <button
                type="button"
                aria-pressed={showingPreview}
                onClick={openPreview}
                className="flex items-center gap-1 px-2 text-xs"
              >
                <Globe size={14} />
                Preview
              </button>
              <IconButton
                size="sm"
                label="Close preview"
                onClick={() => {
                  setPreviewTab(null);
                  setPreviewSelected(false);
                }}
              >
                <X size={12} />
              </IconButton>
            </div>
          )}
        </div>
        {showingPreview && (
          <IconButton
            size="sm"
            label="Refresh preview"
            onClick={() => {
              setPreviewVersion((v) => v + 1);
            }}
          >
            <RefreshCw size={14} />
          </IconButton>
        )}
        <span className="sr-only" data-testid="open-file-path">
          {active?.path ?? 'No file open'}
        </span>
        {runTarget && active && runTarget.id !== active.id && !readOnly && (
          <span className="ml-auto shrink-0 truncate text-2xs text-fg-secondary">
            Run uses {runTarget.path}
          </span>
        )}
      </div>
      <div className="relative flex min-h-0 flex-1">
        {showFiles && (
          <div
            className={
              desktop
                ? 'w-52 shrink-0 border-r border-separator'
                : 'absolute inset-0 z-10 border-r border-separator shadow-2'
            }
          >
            <FileExplorer
              doc={conn.doc}
              project={project}
              activeId={activeId}
              readOnly={readOnly}
              viewers={viewers}
              onOpen={openFile}
              onUpload={upload}
              onDownload={() => {
                downloadProject(conn.doc, project, room.name);
              }}
            />
          </div>
        )}
        <div className="min-w-0 flex-1">
          {hasPreview && (
            <iframe
              key={previewVersion}
              hidden={!showingPreview}
              title="Project preview"
              src={siteUrl}
              sandbox="allow-scripts allow-same-origin allow-forms"
              referrerPolicy="no-referrer"
              className="h-full w-full border-0"
            />
          )}
          {showingPreview ? null : text && active ? (
            <Suspense fallback={<PaneSpinner label="Loading editor" />}>
              <CodeEditor
                text={text}
                awareness={conn.provider.awareness}
                language={monacoLanguageFor(active.name)}
                readOnly={readOnly}
                prefs={prefs}
                onRun={run}
              />
            </Suspense>
          ) : (
            <p className="p-4 text-sm text-fg-secondary">
              {project.files.length === 0
                ? 'This project has no files. Create one in the file panel.'
                : 'Open a file from the file panel.'}
            </p>
          )}
        </div>
      </div>
    </div>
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
      terminal={
        readOnly
          ? undefined
          : {
              open: terminalOpen,
              onOpenChange: setTerminalOpen,
              content: (
                <TerminalPane
                  key={room.id}
                  roomId={room.id}
                  onImport={async (files) => {
                    const result = await importFiles(
                      conn.doc,
                      null,
                      files.map(({ path, content }) => ({
                        path,
                        size: new Blob([content]).size,
                        text: async () => content,
                      })),
                      false,
                    );
                    return result.added;
                  }}
                  onPreviewUrlChange={setSiteUrl}
                  onOpenPreview={openPreview}
                  files={() => snapshotFiles(conn.doc, project)}
                />
              ),
            }
      }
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
  const assistantPane = (
    <AssistantPane
      roomId={room.id}
      userId={me.id}
      doc={conn.doc}
      project={project}
      activeFilePath={active?.path ?? null}
      canEdit={!readOnly}
      onApply={(path, content) => {
        if (readOnly) return;
        const target = project.files.find((file) => file.path === path);
        const sharedText = target ? fileText(conn.doc, target.id) : null;
        if (!sharedText) {
          toast('That file is no longer in the project', { tone: 'danger' });
          return;
        }
        conn.doc.transact(() => {
          sharedText.delete(0, sharedText.length);
          if (content) sharedText.insert(0, content);
        });
        toast(`Applied assistant code to ${path}`, { tone: 'success' });
      }}
    />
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
          {synced && !readOnly && siteUrl && (
            <button
              type="button"
              onClick={openPreview}
              aria-label="Open project preview"
              className={buttonClass('secondary', 'sm')}
            >
              <Globe size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Open site</span>
            </button>
          )}
          {synced && !readOnly && (
            <IconButton
              label="Project terminal"
              active={terminalOpen && (desktop ? view !== 'board' : mobileTab === 'console')}
              onClick={() => {
                setTerminalOpen(true);
                if (desktop) {
                  if (view === 'board') applyView('split');
                  editorPanel.current?.expand();
                  consolePanel.current?.expand();
                } else {
                  setMobileTab('console');
                }
              }}
            >
              <Terminal size={16} strokeWidth={1.5} />
            </IconButton>
          )}
          <IconButton
            label="Coding assistant"
            active={desktop ? assistantOpen : mobileTab === 'assistant'}
            onClick={() => {
              if (desktop) {
                const next = !assistantOpen;
                setAssistantOpen(next);
                writeStored(assistantPanelKey(room.id), next ? 'open' : 'closed');
              } else {
                setMobileTab(mobileTab === 'assistant' ? 'editor' : 'assistant');
              }
            }}
          >
            <Bot size={16} strokeWidth={1.5} />
          </IconButton>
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
              title={runTarget ? `Run ${runTarget.path} (${MOD}+Enter)` : `Run (${MOD}+Enter)`}
            >
              Run
            </Button>
          )}
          {/* The open file's language; changing it changes the file's extension. */}
          {activeLanguage && (
            <Select<Language>
              label="Language"
              size="sm"
              value={activeLanguage}
              disabled={readOnly}
              onChange={changeLanguage}
              options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
            />
          )}
          {/* On phones the header keeps room for the title; Download is in the command palette. */}
          {active && (
            <span className="hidden sm:inline-flex">
              <IconButton
                label={`Download ${active.name}`}
                onClick={() => {
                  downloadFile(conn.doc, active);
                }}
              >
                <Download size={16} strokeWidth={1.5} />
              </IconButton>
            </span>
          )}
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

      <main className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1">
          {!synced ? (
            <PaneSpinner label="Syncing room" />
          ) : (
            <div className="flex h-full flex-col">
              {!desktop && (
                <div className="flex justify-center border-b border-separator py-2">
                  <SegmentedControl<typeof mobileTab>
                    label="Show"
                    size="sm"
                    value={mobileTab}
                    onChange={setMobileTab}
                    segments={[
                      { value: 'editor', label: 'Code' },
                      { value: 'console', label: 'Console' },
                      { value: 'board', label: 'Whiteboard' },
                      { value: 'assistant', label: 'Assistant' },
                    ]}
                  />
                </div>
              )}
              <div className="min-h-0 flex-1" hidden={!desktop && mobileTab === 'assistant'}>
                <Group
                  orientation="horizontal"
                  defaultLayout={layout.defaultLayout}
                  onLayoutChanged={desktop ? layout.onLayoutChanged : undefined}
                  disabled={!desktop}
                  className="h-full"
                >
                  <Panel
                    id="editor"
                    data-mobile-pane={
                      desktop ? undefined : mobileTab === 'board' ? 'hidden' : 'visible'
                    }
                    panelRef={editorPanel}
                    defaultSize="55%"
                    minSize="20%"
                    collapsible
                    collapsedSize="0%"
                  >
                    <Group
                      orientation="vertical"
                      defaultLayout={consoleLayout.defaultLayout}
                      onLayoutChanged={desktop ? consoleLayout.onLayoutChanged : undefined}
                      disabled={!desktop}
                      className="h-full"
                    >
                      <Panel
                        id="code"
                        defaultSize="70%"
                        minSize="25%"
                        data-mobile-pane={
                          desktop
                            ? undefined
                            : mobileTab === 'console' && (!terminalOpen || readOnly)
                              ? 'hidden'
                              : 'visible'
                        }
                      >
                        <section aria-label="Code editor" className="h-full bg-surface">
                          {editor}
                        </section>
                      </Panel>
                      <Separator className="hidden h-px bg-separator outline-none transition-colors hover:bg-accent-text md:block" />
                      <Panel
                        id="console"
                        data-mobile-pane={
                          desktop ? undefined : mobileTab === 'console' ? 'visible' : 'hidden'
                        }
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
                  <Separator className="hidden w-px bg-separator outline-none transition-colors hover:bg-accent-text md:block" />
                  <Panel
                    id="board"
                    data-mobile-pane={
                      desktop ? undefined : mobileTab === 'board' ? 'visible' : 'hidden'
                    }
                    panelRef={boardPanel}
                    defaultSize="45%"
                    minSize="20%"
                    collapsible
                    collapsedSize="0%"
                  >
                    <section aria-label="Whiteboard" className="h-full">
                      {(desktop || mobileTab === 'board') && board}
                    </section>
                  </Panel>
                </Group>
              </div>
              {!desktop && mobileTab === 'assistant' && (
                <div className="min-h-0 flex-1 bg-surface">{assistantPane}</div>
              )}
            </div>
          )}
        </div>
        {synced && desktop && assistantOpen && (
          <aside className="w-[min(36vw,440px)] min-w-[300px] max-w-[440px] shrink-0 border-l border-separator">
            {assistantPane}
          </aside>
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

/** While the room loads, the tab already names it (or says it is opening). */
function OpeningRoom({ name }: { name: string | undefined }) {
  useDocumentTitle(name ?? 'Opening room');
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas text-fg-secondary">
      <Spinner size={20} label="Opening room" />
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
  if (room.isPending || !me || !conn) return <OpeningRoom name={room.data?.name} />;
  return <Workspace key={room.data.id} room={room.data} me={me} conn={conn} />;
}
