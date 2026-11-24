import { ArrowLeft, Code2 } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { useRoom } from '../api/queries';
import { AvatarStack } from '../components/ui/Avatar';
import { buttonClass } from '../components/ui/button-class';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState, StatusChip } from '../components/ui/Status';
import { ForbiddenRoom, RoomGone } from './system/SystemPages';

const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

/**
 * Room route. Resolves membership and the no-access / deleted states now; the collaborative
 * workspace (editor, whiteboard, console) replaces the body in Phase 5.
 */
export default function RoomPage() {
  const { id = '' } = useParams();
  const room = useRoom(id);

  useEffect(() => {
    document.title = room.data ? `${room.data.name} · SyncLab` : 'SyncLab';
  }, [room.data]);

  if (room.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-fg-secondary">
        <Spinner size={20} label="Opening room" />
      </div>
    );
  }
  if (room.isError) {
    if (room.error instanceof ApiError && room.error.status === 403) return <ForbiddenRoom />;
    return <RoomGone />;
  }
  const r = room.data;
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="glass flex h-12 items-center gap-3 border-x-0 border-t-0 px-3">
        <Link to="/rooms" className={buttonClass('ghost', 'sm')} aria-label="Back to rooms">
          <ArrowLeft size={16} strokeWidth={1.5} />
        </Link>
        <h1 className="truncate text-sm font-semibold text-fg">{r.name}</h1>
        <StatusChip tone={r.role === 'owner' ? 'accent' : 'neutral'}>
          {ROLE_LABEL[r.role]}
        </StatusChip>
        <div className="ml-auto">
          <AvatarStack users={r.members} total={r.memberCount} size={24} />
        </div>
      </header>
      <main className="dot-grid flex flex-1 items-center justify-center p-6">
        <div className="rounded-md border border-separator bg-surface shadow-1">
          <EmptyState
            icon={<Code2 size={20} strokeWidth={1.5} />}
            title="The shared editor opens here"
          >
            Real-time code, whiteboard and console arrive in the next build phase. Membership and
            access for this room are already live.
          </EmptyState>
        </div>
      </main>
    </div>
  );
}
