import { WifiOff } from 'lucide-react';
import { useOnline } from '../lib/online';

/** Thin strip shown while the browser reports no network. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b border-separator bg-warning-soft px-4 py-2 text-xs font-medium text-warning"
    >
      <WifiOff size={14} strokeWidth={1.75} aria-hidden="true" />
      You are offline. Changes you make will sync when the connection returns.
    </div>
  );
}
