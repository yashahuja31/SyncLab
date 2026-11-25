import type { FileKind } from '@synclab/shared';
import { languageForPath } from '@synclab/shared';
import {
  ChevronRight,
  Download,
  Ellipsis,
  File,
  FileCode,
  FilePlus,
  FileUp,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import type * as Y from 'yjs';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { IconButton } from '../../components/ui/IconButton';
import { Menu, MenuItem, MenuSeparator } from '../../components/ui/Menu';
import { cx } from '../../lib/cx';
import { presenceVar } from '../../lib/presence';
import { toast } from '../../lib/toast';
import type { PresenceUser } from '../editor/presence-styles';
import {
  createEntry,
  deleteEntry,
  moveEntry,
  ProjectError,
  renameEntry,
  subtreeIds,
  type FileEntry,
  type Project,
  type TreeNode,
} from './project';

const DRAG_TYPE = 'application/x-synclab-file';
const I = { size: 14, strokeWidth: 1.5 } as const;

type Editing =
  { mode: 'create'; kind: FileKind; parentId: string | null } | { mode: 'rename'; id: string };

type Props = {
  doc: Y.Doc;
  project: Project;
  activeId: string | null;
  readOnly: boolean;
  /** Other people's open file, keyed by file id. */
  viewers: Map<string, PresenceUser[]>;
  onOpen: (id: string) => void;
  onUpload: (parentId: string | null, files: File[]) => void;
  onDownload: () => void;
};

function report(err: unknown): void {
  toast(err instanceof ProjectError ? err.message : 'That did not work. Try again.', {
    tone: 'danger',
  });
}

function NameInput({
  initial,
  depth,
  kind,
  onSubmit,
  onCancel,
}: {
  initial: string;
  depth: number;
  kind: FileKind;
  /** Returns an error message to keep the field open, or null when done. */
  onSubmit: (name: string) => string | null;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const name = value.trim();
    if (!name || name === initial) {
      onCancel();
      return;
    }
    setError(onSubmit(name));
  };
  return (
    <li className="flex flex-col gap-1 py-0.5 pr-2" style={{ paddingLeft: 8 + depth * 12 + 18 }}>
      <input
        autoFocus
        aria-label={kind === 'folder' ? 'Folder name' : 'File name'}
        aria-invalid={error !== null}
        aria-describedby={error ? 'file-name-error' : undefined}
        value={value}
        spellCheck={false}
        maxLength={64}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onFocus={(e) => {
          // Select the name without its extension, as file managers do.
          const dot = e.target.value.lastIndexOf('.');
          e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') onCancel();
        }}
        onBlur={() => {
          if (error === null) submit();
          else onCancel();
        }}
        className={cx(
          'h-6 w-full min-w-0 rounded-xs border bg-surface px-1.5 font-mono text-xs text-fg outline-none',
          error ? 'border-danger' : 'border-accent-text',
        )}
      />
      {error && (
        <p id="file-name-error" role="alert" className="text-2xs text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

function EntryIcon({ entry, open }: { entry: FileEntry; open: boolean }) {
  if (entry.kind === 'folder') return open ? <FolderOpen {...I} /> : <Folder {...I} />;
  return languageForPath(entry.name) ? <FileCode {...I} /> : <File {...I} />;
}

function ViewerDots({ users }: { users: PresenceUser[] | undefined }) {
  if (!users?.length) return null;
  return (
    <span
      className="flex shrink-0 -space-x-1"
      title={`Open by ${users.map((u) => u.name).join(', ')}`}
    >
      {users.slice(0, 3).map((u) => (
        <span
          key={u.id}
          aria-hidden="true"
          className="size-2 rounded-full ring-1 ring-surface"
          style={{ background: presenceVar(u.color) }}
        />
      ))}
      <span className="sr-only">{`Open by ${users.map((u) => u.name).join(', ')}`}</span>
    </span>
  );
}

/**
 * The project's files and folders. Everyone in the room sees the same tree; editors can create,
 * rename, move (drag and drop) and delete entries and upload files, viewers can only open them.
 */
export function FileExplorer({
  doc,
  project,
  activeId,
  readOnly,
  viewers,
  onOpen,
  onUpload,
  onDownload,
}: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [confirm, setConfirm] = useState<FileEntry | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined);
  const [fileInput, setFileInput] = useState<HTMLInputElement | null>(null);
  const [folderInput, setFolderInput] = useState<HTMLInputElement | null>(null);
  const [uploadTarget, setUploadTarget] = useState<string | null>(null);

  const toggle = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const expand = (id: string | null) => {
    if (id === null) return;
    setCollapsed((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const startCreate = (kind: FileKind, parentId: string | null) => {
    expand(parentId);
    setEditing({ mode: 'create', kind, parentId });
  };
  const submitCreate = (kind: FileKind, parentId: string | null, name: string): string | null => {
    try {
      const id = createEntry(doc, { kind, name, parentId });
      setEditing(null);
      if (kind === 'file') onOpen(id);
      return null;
    } catch (err) {
      if (err instanceof ProjectError) return err.message;
      report(err);
      return null;
    }
  };
  const submitRename = (id: string, name: string): string | null => {
    try {
      renameEntry(doc, id, name);
      setEditing(null);
      return null;
    } catch (err) {
      if (err instanceof ProjectError) return err.message;
      report(err);
      return null;
    }
  };
  const pickUpload = (input: HTMLInputElement | null, parentId: string | null) => {
    setUploadTarget(parentId);
    input?.click();
  };

  // Drag and drop: entries move between folders; files dragged in from the computer are uploaded.
  const folderFor = (entry: FileEntry | null): string | null =>
    entry === null ? null : entry.kind === 'folder' ? entry.id : entry.parentId;
  const accepts = (e: DragEvent) =>
    !readOnly &&
    (e.dataTransfer.types.includes(DRAG_TYPE) || e.dataTransfer.types.includes('Files'));
  const dropProps = (entry: FileEntry | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_TYPE) ? 'move' : 'copy';
      setDropTarget(folderFor(entry));
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(undefined);
    },
    onDrop: (e: DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDropTarget(undefined);
      const target = folderFor(entry);
      const id = e.dataTransfer.getData(DRAG_TYPE);
      if (id) {
        try {
          moveEntry(doc, id, target);
          expand(target);
        } catch (err) {
          report(err);
        }
      } else if (e.dataTransfer.files.length > 0) {
        onUpload(target, [...e.dataTransfer.files]);
      }
    },
  });

  const onRowKey = (e: KeyboardEvent, entry: FileEntry) => {
    if (readOnly) return;
    if (e.key === 'F2') {
      e.preventDefault();
      setEditing({ mode: 'rename', id: entry.id });
    } else if (e.key === 'Delete') {
      e.preventDefault();
      setConfirm(entry);
    }
  };

  const rows = (nodes: TreeNode[]): ReactNode[] =>
    nodes.flatMap((node) => {
      const open = node.kind === 'folder' && !collapsed.has(node.id);
      const active = node.id === activeId;
      const out: ReactNode[] = [];
      if (editing?.mode === 'rename' && editing.id === node.id) {
        out.push(
          <NameInput
            key={`rename-${node.id}`}
            initial={node.name}
            depth={node.depth}
            kind={node.kind}
            onSubmit={(name) => submitRename(node.id, name)}
            onCancel={() => {
              setEditing(null);
            }}
          />,
        );
      } else {
        out.push(
          <li key={node.id}>
            <div
              {...dropProps(node)}
              draggable={!readOnly}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, node.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              className={cx(
                'group flex h-7 items-center gap-1 rounded-xs pr-1 text-xs',
                active
                  ? 'bg-accent-soft text-accent-text'
                  : 'text-fg-secondary hover:bg-fill hover:text-fg',
                node.kind === 'folder' && dropTarget === node.id && 'ring-1 ring-accent-text',
              )}
              style={{ paddingLeft: 4 + node.depth * 12 }}
            >
              <button
                type="button"
                data-file-path={node.path}
                aria-current={active ? 'true' : undefined}
                aria-expanded={node.kind === 'folder' ? open : undefined}
                onClick={() => {
                  if (node.kind === 'folder') toggle(node.id);
                  else onOpen(node.id);
                }}
                onKeyDown={(e) => {
                  onRowKey(e, node);
                }}
                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-xs text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                <span className="flex w-3.5 shrink-0 justify-center">
                  {node.kind === 'folder' && (
                    <ChevronRight
                      size={12}
                      strokeWidth={1.5}
                      className={cx(
                        'transition-transform duration-(--dur-fast)',
                        open && 'rotate-90',
                      )}
                    />
                  )}
                </span>
                <span className="shrink-0 opacity-80">
                  <EntryIcon entry={node} open={open} />
                </span>
                <span className="truncate font-mono">{node.name}</span>
              </button>
              <ViewerDots users={viewers.get(node.id)} />
              {!readOnly && (
                <Menu
                  align="start"
                  trigger={
                    <IconButton
                      size="sm"
                      tooltip={false}
                      label={`Actions for ${node.name}`}
                      className="size-6 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
                    >
                      <Ellipsis {...I} />
                    </IconButton>
                  }
                >
                  {node.kind === 'folder' && (
                    <>
                      <MenuItem
                        icon={<FilePlus {...I} />}
                        onSelect={() => {
                          startCreate('file', node.id);
                        }}
                      >
                        New file here
                      </MenuItem>
                      <MenuItem
                        icon={<FolderPlus {...I} />}
                        onSelect={() => {
                          startCreate('folder', node.id);
                        }}
                      >
                        New folder here
                      </MenuItem>
                      <MenuItem
                        icon={<FileUp {...I} />}
                        onSelect={() => {
                          pickUpload(fileInput, node.id);
                        }}
                      >
                        Upload files here
                      </MenuItem>
                      <MenuSeparator />
                    </>
                  )}
                  <MenuItem
                    icon={<Pencil {...I} />}
                    shortcut={['F2']}
                    onSelect={() => {
                      setEditing({ mode: 'rename', id: node.id });
                    }}
                  >
                    Rename
                  </MenuItem>
                  {node.parentId !== null && (
                    <MenuItem
                      icon={<FolderUp {...I} />}
                      onSelect={() => {
                        try {
                          moveEntry(doc, node.id, null);
                        } catch (err) {
                          report(err);
                        }
                      }}
                    >
                      Move to top level
                    </MenuItem>
                  )}
                  <MenuItem
                    icon={<Trash2 {...I} />}
                    tone="danger"
                    shortcut={['Del']}
                    onSelect={() => {
                      setConfirm(node);
                    }}
                  >
                    Delete
                  </MenuItem>
                </Menu>
              )}
            </div>
          </li>,
        );
      }
      if (node.kind === 'folder' && open) {
        if (editing?.mode === 'create' && editing.parentId === node.id) {
          out.push(createRow(editing.kind, node.id, node.depth + 1));
        }
        out.push(...rows(node.children));
      }
      return out;
    });

  const createRow = (kind: FileKind, parentId: string | null, depth: number) => (
    <NameInput
      key="create"
      initial=""
      depth={depth}
      kind={kind}
      onSubmit={(name) => submitCreate(kind, parentId, name)}
      onCancel={() => {
        setEditing(null);
      }}
    />
  );

  const empty = project.byId.size === 0 && editing === null;
  const removing = confirm ? subtreeIds(project, confirm.id).length - 1 : 0;

  return (
    <nav aria-label="Project files" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-separator pl-3 pr-1">
        <h2 className="flex-1 text-2xs font-semibold uppercase tracking-wide text-fg-secondary">
          Files
        </h2>
        {!readOnly && (
          <>
            <IconButton
              size="sm"
              label="New file"
              onClick={() => {
                startCreate('file', null);
              }}
            >
              <FilePlus {...I} />
            </IconButton>
            <IconButton
              size="sm"
              label="New folder"
              onClick={() => {
                startCreate('folder', null);
              }}
            >
              <FolderPlus {...I} />
            </IconButton>
            <Menu
              align="end"
              trigger={
                <IconButton size="sm" label="Upload" tooltip={false}>
                  <Upload {...I} />
                </IconButton>
              }
            >
              <MenuItem
                icon={<FileUp {...I} />}
                onSelect={() => {
                  pickUpload(fileInput, null);
                }}
              >
                Upload files
              </MenuItem>
              <MenuItem
                icon={<FolderUp {...I} />}
                onSelect={() => {
                  pickUpload(folderInput, null);
                }}
              >
                Upload a folder
              </MenuItem>
            </Menu>
          </>
        )}
        <IconButton size="sm" label="Download project (.zip)" onClick={onDownload}>
          <Download {...I} />
        </IconButton>
      </div>

      <div
        {...dropProps(null)}
        className={cx(
          'min-h-0 flex-1 overflow-y-auto px-1 py-1',
          dropTarget === null && 'bg-accent-soft',
        )}
      >
        {empty ? (
          <div className="flex flex-col items-start gap-2 px-2 py-3 text-xs text-fg-secondary">
            <p>This project has no files yet.</p>
            {!readOnly && (
              <button
                type="button"
                className="font-medium text-accent-text hover:underline"
                onClick={() => {
                  startCreate('file', null);
                }}
              >
                Create a file
              </button>
            )}
          </div>
        ) : (
          <ul className="flex flex-col">
            {editing?.mode === 'create' &&
              editing.parentId === null &&
              createRow(editing.kind, null, 0)}
            {rows(project.roots)}
          </ul>
        )}
      </div>

      <input
        ref={setFileInput}
        type="file"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) onUpload(uploadTarget, files);
        }}
      />
      <input
        ref={(el) => {
          // Not in React's types: lets the picker choose a folder and keeps relative paths.
          el?.setAttribute('webkitdirectory', '');
          setFolderInput(el);
        }}
        type="file"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) onUpload(uploadTarget, files);
        }}
      />

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          confirm?.kind === 'folder' ? `Delete ${confirm.name}?` : `Delete ${confirm?.name ?? ''}?`
        }
        description={
          confirm?.kind === 'folder'
            ? `The folder and the ${String(removing)} ${removing === 1 ? 'item' : 'items'} in it are deleted for everyone in the room.`
            : 'The file is deleted for everyone in the room.'
        }
        confirmLabel="Delete"
        onConfirm={() => {
          if (confirm) deleteEntry(doc, confirm.id);
          setConfirm(null);
        }}
      />
    </nav>
  );
}
