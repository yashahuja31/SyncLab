import type { RoomDetail, RoomSummary } from '@synclab/shared';
import {
  FolderOpen,
  Link2,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../api/client';
import { useDeleteRoom, useLeaveRoom, useRenameRoom, useRooms } from '../api/queries';
import { useUi } from '../app/ui-store';
import { AvatarStack } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { ConfirmDialog, Dialog } from '../components/ui/Dialog';
import { Field, Input } from '../components/ui/Field';
import { IconButton } from '../components/ui/IconButton';
import { Menu, MenuItem, MenuSeparator } from '../components/ui/Menu';
import { Banner, EmptyState, Skeleton, StatusChip, type Tone } from '../components/ui/Status';
import { inviteLink } from '../lib/invite';
import { absoluteTime, relativeTime } from '../lib/time';
import { useDocumentTitle } from '../lib/title';
import { toast } from '../lib/toast';

const ROLE: Record<RoomSummary['role'], { label: string; tone: Tone }> = {
  owner: { label: 'Owner', tone: 'accent' },
  editor: { label: 'Editor', tone: 'neutral' },
  viewer: { label: 'Viewer', tone: 'neutral' },
};

type Pending = { kind: 'rename' | 'delete' | 'leave'; room: RoomSummary } | null;

function RoomCard({
  room,
  onAction,
}: {
  room: RoomSummary;
  onAction: (p: Exclude<Pending, null>) => void;
}) {
  const owner = room.role === 'owner';
  const copyInvite = async () => {
    try {
      const detail = await api<RoomDetail>(`/api/rooms/${room.id}`);
      if (!detail.inviteCode) {
        toast('Invites are turned off for this room', {
          description: 'Create a new link from the room’s Share menu.',
        });
        return;
      }
      await navigator.clipboard.writeText(inviteLink(detail.inviteCode));
      toast('Invite link copied', {
        tone: 'success',
        description: 'Anyone signed in who opens it can join this room.',
      });
    } catch (err) {
      toast('Could not copy the invite link', {
        tone: 'danger',
        description: err instanceof ApiError ? err.message : 'Try again.',
      });
    }
  };
  return (
    <li className="group relative flex flex-col rounded-md border border-separator bg-surface transition-[border-color,box-shadow] duration-(--dur-fast) hover:border-border-strong hover:shadow-1">
      <Link
        to={`/rooms/${room.id}`}
        className="flex flex-1 flex-col gap-1 rounded-md p-4 pr-12 outline-offset-2"
      >
        <span className="truncate text-base font-semibold text-fg">{room.name}</span>
        <span className="truncate text-sm text-fg-secondary">
          {owner ? 'You own this room' : `Owned by ${room.owner.displayName}`}
        </span>
      </Link>
      <div className="flex items-center justify-between gap-3 border-t border-separator px-4 py-3">
        <div className="flex items-center gap-3">
          <AvatarStack users={room.members} total={room.memberCount} size={22} max={4} />
          <StatusChip tone={ROLE[room.role].tone}>{ROLE[room.role].label}</StatusChip>
        </div>
        <time
          dateTime={room.lastActivityAt}
          title={absoluteTime(room.lastActivityAt)}
          className="text-xs tabular-nums text-fg-secondary"
        >
          {relativeTime(room.lastActivityAt)}
        </time>
      </div>
      <div className="absolute right-2 top-2">
        <Menu
          trigger={
            <IconButton label={`Actions for ${room.name}`} size="sm" tooltip={false}>
              <MoreHorizontal size={16} strokeWidth={1.5} />
            </IconButton>
          }
        >
          {owner && (
            <MenuItem
              icon={<Link2 size={14} strokeWidth={1.5} />}
              onSelect={() => void copyInvite()}
            >
              Copy invite link
            </MenuItem>
          )}
          {owner && (
            <MenuItem
              icon={<Pencil size={14} strokeWidth={1.5} />}
              onSelect={() => {
                onAction({ kind: 'rename', room });
              }}
            >
              Rename
            </MenuItem>
          )}
          {owner && <MenuSeparator />}
          {owner ? (
            <MenuItem
              tone="danger"
              icon={<Trash2 size={14} strokeWidth={1.5} />}
              onSelect={() => {
                onAction({ kind: 'delete', room });
              }}
            >
              Delete room
            </MenuItem>
          ) : (
            <MenuItem
              icon={<LogOut size={14} strokeWidth={1.5} />}
              onSelect={() => {
                onAction({ kind: 'leave', room });
              }}
            >
              Leave room
            </MenuItem>
          )}
        </Menu>
      </div>
    </li>
  );
}

function SkeletonGrid() {
  return (
    <ul
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
      aria-busy="true"
      aria-label="Loading rooms"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex flex-col rounded-md border border-separator bg-surface">
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <div className="flex items-center gap-1.5 border-t border-separator px-4 py-3">
            <Skeleton className="size-[22px] rounded-full" />
            <Skeleton className="size-[22px] rounded-full" />
            <Skeleton className="ml-auto h-3 w-16" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function RenameDialog({ room, onClose }: { room: RoomSummary | null; onClose: () => void }) {
  const [name, setName] = useState(room?.name ?? '');
  const [error, setError] = useState<string>();
  const rename = useRenameRoom();
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!room) return;
    if (!name.trim()) {
      setError('Enter a room name.');
      return;
    }
    rename.mutate(
      { id: room.id, name: name.trim() },
      {
        onSuccess: () => {
          toast('Room renamed', { tone: 'success' });
          onClose();
        },
        onError: (err) => {
          setError(err instanceof ApiError ? err.message : 'Could not rename the room.');
        },
      },
    );
  };
  return (
    <Dialog
      open={room !== null}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Rename room"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 pb-2" noValidate>
        <Field label="Room name" error={error}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              value={name}
              maxLength={80}
              autoFocus
              onChange={(e) => {
                setName(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={rename.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export default function Dashboard() {
  useDocumentTitle('Rooms');
  const { data: rooms, isPending, isError, error, refetch, isFetching } = useRooms();
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Pending>(null);
  const openDialog = useUi((s) => s.open);
  const del = useDeleteRoom();
  const leave = useLeaveRoom();

  const q = query.trim().toLowerCase();
  const filtered = (rooms ?? []).filter(
    (r) => !q || r.name.toLowerCase().includes(q) || r.owner.displayName.toLowerCase().includes(q),
  );

  return (
    <main className="flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold text-fg">Rooms</h1>
          <p className="text-sm text-fg-secondary">
            {rooms
              ? `${String(rooms.length)} ${rooms.length === 1 ? 'room' : 'rooms'} you can open`
              : 'Your shared workspaces'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-56 basis-full sm:basis-auto">
            <Input
              aria-label="Search rooms"
              placeholder="Search rooms"
              value={query}
              leading={<Search size={14} strokeWidth={1.5} />}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
            />
          </div>
          <Button
            icon={<Link2 size={16} strokeWidth={1.5} />}
            onClick={() => {
              openDialog('join-room');
            }}
          >
            Join
          </Button>
          <Button
            variant="primary"
            icon={<Plus size={16} strokeWidth={1.5} />}
            onClick={() => {
              openDialog('create-room');
            }}
          >
            New room
          </Button>
        </div>
      </div>

      {isPending && <SkeletonGrid />}

      {isError && (
        <Banner
          tone="danger"
          title="Your rooms could not be loaded"
          action={
            <Button
              size="sm"
              icon={<RotateCw size={14} strokeWidth={1.5} />}
              loading={isFetching}
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          }
        >
          {error instanceof ApiError ? error.message : 'Check your connection and try again.'}
        </Banner>
      )}

      {rooms && rooms.length === 0 && (
        <div className="rounded-md border border-separator bg-surface">
          <EmptyState
            icon={<FolderOpen size={20} strokeWidth={1.5} />}
            title="No rooms yet"
            action={
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    openDialog('join-room');
                  }}
                >
                  Join with a link
                </Button>
                <Button
                  variant="primary"
                  icon={<Plus size={16} strokeWidth={1.5} />}
                  onClick={() => {
                    openDialog('create-room');
                  }}
                >
                  Create room
                </Button>
              </div>
            }
          >
            A room holds one shared file, a whiteboard and a console. Create one, or join with an
            invite link.
          </EmptyState>
        </div>
      )}

      {rooms && rooms.length > 0 && filtered.length === 0 && (
        <p className="py-12 text-center text-sm text-fg-secondary">
          No rooms match “{query}”.{' '}
          <button
            type="button"
            className="font-medium text-accent-text hover:underline"
            onClick={() => {
              setQuery('');
            }}
          >
            Clear search
          </button>
        </p>
      )}

      {filtered.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Rooms">
          {filtered.map((r) => (
            <RoomCard key={r.id} room={r} onAction={setPending} />
          ))}
        </ul>
      )}

      {pending?.kind === 'rename' && (
        <RenameDialog
          room={pending.room}
          onClose={() => {
            setPending(null);
          }}
        />
      )}

      <ConfirmDialog
        open={pending?.kind === 'delete'}
        onOpenChange={(o) => {
          if (!o) setPending(null);
        }}
        title={`Delete “${pending?.room.name ?? ''}”?`}
        description={`The code, drawing and run history are removed for all ${String(pending?.room.memberCount ?? 0)} members. This cannot be undone.`}
        confirmLabel="Delete room"
        onConfirm={async () => {
          if (!pending) return;
          try {
            await del.mutateAsync(pending.room.id);
            toast('Room deleted');
            setPending(null);
          } catch (err) {
            toast('Could not delete the room', {
              tone: 'danger',
              description: err instanceof ApiError ? err.message : undefined,
            });
          }
        }}
      />

      <ConfirmDialog
        open={pending?.kind === 'leave'}
        onOpenChange={(o) => {
          if (!o) setPending(null);
        }}
        title={`Leave “${pending?.room.name ?? ''}”?`}
        description="You lose access until someone invites you again."
        confirmLabel="Leave room"
        onConfirm={async () => {
          if (!pending) return;
          try {
            await leave.mutateAsync(pending.room.id);
            toast('You left the room');
            setPending(null);
          } catch (err) {
            toast('Could not leave the room', {
              tone: 'danger',
              description: err instanceof ApiError ? err.message : undefined,
            });
          }
        }}
      />
    </main>
  );
}
