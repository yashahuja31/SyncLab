import { Link } from 'react-router';
import { Logo } from '../components/brand/Logo';

/** Temporary home until the landing page arrives in Phase 4. */
export default function Placeholder() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas px-4">
      <Logo size={28} />
      <p className="max-w-xs text-center text-sm text-fg-secondary">
        The app screens arrive in Phase 4.{' '}
        <Link to="/dev/components" className="font-medium text-accent-text hover:underline">
          View the component gallery
        </Link>
      </p>
    </main>
  );
}
