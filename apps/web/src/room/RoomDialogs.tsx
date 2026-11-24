import type { Member, RoomDetail } from '@synclab/shared';
import { Copy, RotateCw, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '../api/client';
import {
  useMembers,
  useRegenerateInvite,
  useRemoveMember,
  useRevokeInvite,
  useUpdateMemberRole,
} from '../api/queries';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { ConfirmDialog, Dialog } from '../components/ui/Dialog';
import { IconButton } from '../components/ui/IconButton';
import { Input } from '../components/ui/Field';
import { Select } from '../components/ui/Select';
import { Skeleton, StatusChip } from '../components/ui/Status';
import { inviteLink } from '../lib/invite';
import { toast } from '../lib/toast';

type Open = { open: boolean; onOpenChange: (open: boolean) => void };

const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

export function MembersDialog({
  room,
  selfId,
  onlineIds,
  open,
  onOpenChange,
}: Open & { room: RoomDetail; selfId: string; onlineIds: Set<string> }) {
  const members = useMembers(room.id, open);
  const updateRole = useUpdateMemberRole(room.id);
  const remove = useRemoveMember(room.id);
  const [removing, setRemoving] = useState<Member | null>(null);
  const isOwner = room.role === 'owner';
  const fail = (title: string) => (err: unknown) => {
    toast(title, {
      tone: 'danger',
      description: err instanceof ApiError ? err.message : undefined,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Members"
      description={
        isOwner
          ? 'Editors can change code and the drawing. Viewers can only watch. Changes apply instantly.'
          : 'People in this room and what they can do.'
      }
      width={520}
    >
      <ul className="flex max-h-[50vh] flex-col overflow-y-auto pb-3" aria-label="Room members">
        {members.isPending &&
          Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 py-2">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="h-3 w-40" />
            </li>
          ))}
        {members.data?.map((m) => {
          const self = m.user.id === selfId;
          return (
            <li
              key={m.user.id}
              className="flex items-center gap-3 border-b border-separator py-2.5 last:border-b-0"
            >
              <Avatar user={m.user} size={32} online={onlineIds.has(m.user.id)} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium text-fg">
                  {m.user.displayName}
                  {self && <span className="font-normal text-fg-secondary"> (you)</span>}
                </span>
                <span className="truncate text-xs text-fg-secondary">@{m.user.username}</span>
              </div>
              {isOwner && m.role !== 'owner' ? (
                <>
                  <Select<'editor' | 'viewer'>
                    label={`Role for ${m.user.displayName}`}
                    size="sm"
                    value={m.role}
                    onChange={(role) => {
                      updateRole.mutate(
                        { userId: m.user.id, role },
                        { onError: fail('Could not change the role') },
                      );
                    }}
                    options={[
                      { value: 'editor', label: 'Editor' },
                      { value: 'viewer', label: 'Viewer' },
                    ]}
                  />
                  <IconButton
                    label={`Remove ${m.user.displayName}`}
                    size="sm"
                    onClick={() => {
                      setRemoving(m);
                    }}
                  >
                    <UserMinus size={15} strokeWidth={1.5} />
                  </IconButton>
                </>
              ) : (
                <StatusChip tone={m.role === 'owner' ? 'accent' : 'neutral'}>
                  {ROLE_LABEL[m.role]}
                </StatusChip>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
        title={`Remove ${removing?.user.displayName ?? ''}?`}
        description="They are disconnected right away and lose access until they are invited again."
        confirmLabel="Remove"
        onConfirm={async () => {
          if (!removing) return;
          try {
            await remove.mutateAsync(removing.user.id);
            toast(`${removing.user.displayName} was removed`);
          } catch (err) {
            fail('Could not remove that member')(err);
          }
          setRemoving(null);
        }}
      />
    </Dialog>
  );
}

export function InviteDialog({ room, open, onOpenChange }: Open & { room: RoomDetail }) {
  const regenerate = useRegenerateInvite();
  const revoke = useRevokeInvite();
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const link = room.inviteCode ? inviteLink(room.inviteCode) : null;

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast('Invite link copied', { tone: 'success' });
    } catch {
      toast('Copy failed', {
        tone: 'danger',
        description: 'Select the link and copy it manually.',
      });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Invite people"
      description="Anyone signed in who opens this link joins the room. You can change their role afterwards."
      footer={
        <Button
          onClick={() => {
            onOpenChange(false);
          }}
        >
          Done
        </Button>
      }
    >
      {link ? (
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <Input
              readOnly
              value={link}
              aria-label="Invite link"
              className="font-mono text-xs"
              onFocus={(e) => {
                e.target.select();
              }}
            />
            <Button
              variant="primary"
              icon={<Copy size={15} strokeWidth={1.5} />}
              onClick={() => void copy()}
            >
              Copy
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCw size={14} strokeWidth={1.5} />}
              onClick={() => {
                setConfirmRegenerate(true);
              }}
            >
              New link
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={revoke.isPending}
              onClick={() => {
                revoke.mutate(room.id, {
                  onSuccess: () => {
                    toast('Invites turned off');
                  },
                });
              }}
            >
              Turn off invites
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-fg-secondary">
            Invites are off. Nobody new can join until you create a link.
          </p>
          <Button
            variant="primary"
            loading={regenerate.isPending}
            onClick={() => {
              regenerate.mutate(room.id, {
                onSuccess: () => {
                  toast('Invite link created', { tone: 'success' });
                },
              });
            }}
          >
            Create invite link
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmRegenerate}
        onOpenChange={setConfirmRegenerate}
        tone="primary"
        title="Create a new invite link?"
        description="The current link stops working. People already in the room are not affected."
        confirmLabel="Create new link"
        onConfirm={async () => {
          await regenerate.mutateAsync(room.id);
          setConfirmRegenerate(false);
          toast('New invite link created', { tone: 'success' });
        }}
      />
    </Dialog>
  );
}
