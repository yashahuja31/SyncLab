import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../api/auth-store';
import { Spinner } from '../components/ui/Spinner';
import { safeNext } from '../lib/redirect';

function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas text-fg-secondary">
      <Spinner size={20} label="Loading" />
    </div>
  );
}

/** Routes that need a session. Sends anonymous visitors to sign in and back afterwards. */
export function RequireAuth() {
  const status = useAuth((s) => s.status);
  const reason = useAuth((s) => s.signedOutReason);
  const location = useLocation();
  if (status === 'unknown') return <FullPageSpinner />;
  if (status === 'anonymous') {
    const next = encodeURIComponent(location.pathname + location.search);
    const why = reason ? `&reason=${reason}` : '';
    return <Navigate to={`/login?next=${next}${why}`} replace />;
  }
  return <Outlet />;
}

/** Sign-in and sign-up pages: signed-in users go straight to where they were heading. */
export function RedirectIfAuthed() {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  if (status === 'unknown') return <FullPageSpinner />;
  if (status === 'authenticated') {
    return <Navigate to={safeNext(new URLSearchParams(location.search).get('next'))} replace />;
  }
  return <Outlet />;
}
