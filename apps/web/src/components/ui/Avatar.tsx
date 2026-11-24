import type { PublicUser } from '@synclab/shared';
import { cx } from '../../lib/cx';
import { initials, presenceVar } from '../../lib/presence';
import { Tooltip } from './Tooltip';

type AvatarUser = Pick<PublicUser, 'displayName' | 'avatarColor'>;

export function Avatar({
  user,
  size = 24,
  ring = false,
  online,
  className,
}: {
  user: AvatarUser;
  size?: number;
  ring?: boolean;
  online?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx('relative inline-flex shrink-0', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={user.displayName}
    >
      <span
        className={cx(
          'flex size-full select-none items-center justify-center rounded-full font-semibold text-white',
          ring && 'ring-2 ring-surface',
        )}
        style={{ background: presenceVar(user.avatarColor), fontSize: Math.round(size * 0.4) }}
        aria-hidden="true"
      >
        {initials(user.displayName)}
      </span>
      {online !== undefined && (
        <span
          className={cx(
            'absolute -bottom-px -right-px size-2.5 rounded-full ring-2 ring-surface',
            online ? 'bg-success' : 'bg-fg-tertiary',
          )}
          aria-hidden="true"
        />
      )}
    </span>
  );
}

/** Overlapping avatars with a "+N" overflow, owner first. */
export function AvatarStack({
  users,
  max = 4,
  size = 24,
  total,
}: {
  users: (AvatarUser & { id: string })[];
  max?: number;
  size?: number;
  total?: number;
}) {
  const shown = users.slice(0, max);
  const overflow = (total ?? users.length) - shown.length;
  return (
    <div className="flex items-center" aria-label={`${String(total ?? users.length)} members`}>
      {shown.map((u, i) => (
        <Tooltip key={u.id} content={u.displayName}>
          <span className={cx(i > 0 && '-ml-1.5')} tabIndex={0}>
            <Avatar user={u} size={size} ring />
          </span>
        </Tooltip>
      ))}
      {overflow > 0 && (
        <span
          className="-ml-1.5 flex items-center justify-center rounded-full bg-surface-3 font-medium tabular-nums text-fg-secondary ring-2 ring-surface"
          style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
}
