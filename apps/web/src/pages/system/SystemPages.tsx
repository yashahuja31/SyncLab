import { Ban, CircleAlert, Compass, DoorClosed, Lock, Trash2 } from 'lucide-react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { StatePage } from '../../components/StatePage';
import { buttonClass } from '../../components/ui/button-class';

const I = { size: 22, strokeWidth: 1.5 } as const;

function RoomsLink({ primary = true }: { primary?: boolean }) {
  return (
    <Link to="/rooms" className={buttonClass(primary ? 'primary' : 'secondary', 'md')}>
      Go to your rooms
    </Link>
  );
}

export function NotFoundPage() {
  return (
    <StatePage
      icon={<Compass {...I} />}
      code="404"
      title="There is nothing at this address"
      actions={
        <>
          <RoomsLink />
          <Link to="/" className={buttonClass('secondary', 'md')}>
            Home
          </Link>
        </>
      }
    >
      The link may be mistyped, or the page was moved.
    </StatePage>
  );
}

/** Route-level error boundary: an unexpected render or loader error. */
export function ErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return (
    <StatePage
      icon={<CircleAlert {...I} />}
      title="Something went wrong"
      actions={
        <>
          <button
            type="button"
            className={buttonClass('primary', 'md')}
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload the page
          </button>
          <RoomsLink primary={false} />
        </>
      }
    >
      SyncLab hit an unexpected error. Reloading usually fixes it, and your shared work is saved on
      the server.
    </StatePage>
  );
}

export function ForbiddenRoom() {
  return (
    <StatePage
      icon={<Lock {...I} />}
      code="403"
      title="You do not have access to this room"
      actions={<RoomsLink />}
    >
      Ask the owner for an invite link, then open it to join.
    </StatePage>
  );
}

export function RoomGone() {
  return (
    <StatePage
      icon={<Trash2 {...I} />}
      code="404"
      title="This room was deleted"
      actions={<RoomsLink />}
    >
      The owner deleted it, or it never existed. Its code and drawing are no longer available.
    </StatePage>
  );
}

export function RemovedFromRoom() {
  return (
    <StatePage
      icon={<DoorClosed {...I} />}
      title="You were removed from this room"
      actions={<RoomsLink />}
    >
      The owner removed your access. Your other rooms are unaffected.
    </StatePage>
  );
}

export function InviteInvalid() {
  return (
    <StatePage icon={<Ban {...I} />} title="This invite link does not work" actions={<RoomsLink />}>
      It may have been revoked or replaced with a new one. Ask the owner for a fresh link.
    </StatePage>
  );
}
