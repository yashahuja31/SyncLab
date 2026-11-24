import { Users } from 'lucide-react';
import { useEffect } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { useInvitePreview, useJoinRoom } from '../api/queries';
import { StatePage } from '../components/StatePage';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { buttonClass } from '../components/ui/button-class';
import { Spinner } from '../components/ui/Spinner';
import { Banner } from '../components/ui/Status';
import { InviteInvalid } from './system/SystemPages';

/** /join/:code: preview the room behind an invite link, then join it. */
export default function Join() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const preview = useInvitePreview(code, code.length > 0);
  const join = useJoinRoom();

  useEffect(() => {
    document.title = preview.data ? `Join ${preview.data.name} · SyncLab` : 'Join a room · SyncLab';
  }, [preview.data]);

  if (preview.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-fg-secondary">
        <Spinner size={20} label="Checking invite" />
      </div>
    );
  }
  if (preview.isError) {
    if (preview.error instanceof ApiError && preview.error.status === 404) return <InviteInvalid />;
    return (
      <StatePage
        icon={<Users size={22} strokeWidth={1.5} />}
        title="Could not check this invite"
        actions={<Button onClick={() => void preview.refetch()}>Try again</Button>}
      >
        {preview.error instanceof ApiError
          ? preview.error.message
          : 'Check your connection and try again.'}
      </StatePage>
    );
  }
  const room = preview.data;
  if (room.alreadyMember) return <Navigate to={`/rooms/${room.roomId}`} replace />;

  return (
    <StatePage
      icon={<Users size={22} strokeWidth={1.5} />}
      title={`Join “${room.name}”`}
      actions={
        <>
          <Button
            variant="primary"
            loading={join.isPending}
            onClick={() => {
              join.mutate(
                { roomId: room.roomId, inviteCode: code },
                { onSuccess: (r) => void navigate(`/rooms/${r.id}`, { replace: true }) },
              );
            }}
          >
            Join room
          </Button>
          <Link to="/rooms" className={buttonClass('secondary', 'md')}>
            Not now
          </Link>
        </>
      }
    >
      <span className="inline-flex items-center gap-2">
        <Avatar user={room.owner} size={20} />
        Owned by {room.owner.displayName} · {room.memberCount}{' '}
        {room.memberCount === 1 ? 'member' : 'members'}
      </span>
      {join.isError && (
        <div className="mt-4 text-left">
          <Banner
            tone="danger"
            title={
              join.error instanceof ApiError ? join.error.message : 'Could not join. Try again.'
            }
          />
        </div>
      )}
    </StatePage>
  );
}
