import type { Language } from '@synclab/shared';
import { CreateRoomRequestSchema, LANGUAGE_LABELS, LANGUAGES } from '@synclab/shared';
import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api/client';
import { useCreateRoom, useJoinRoom } from '../api/queries';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input } from '../components/ui/Field';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Banner } from '../components/ui/Status';
import { parseInviteInput } from '../lib/invite';
import type { InvitePreview } from '@synclab/shared';

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

export function CreateRoomDialog({ open, onOpenChange }: DialogProps) {
  const [name, setName] = useState('');
  const [language, setLanguage] = useState<Language>('python');
  const [error, setError] = useState<string | undefined>();
  const create = useCreateRoom();
  const navigate = useNavigate();

  const reset = () => {
    setName('');
    setLanguage('python');
    setError(undefined);
    create.reset();
  };

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const parsed = CreateRoomRequestSchema.safeParse({ name, language });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    create.mutate(parsed.data, {
      onSuccess: (room) => {
        onOpenChange(false);
        reset();
        void navigate(`/rooms/${room.id}`);
      },
      onError: (err) => {
        setError(err instanceof ApiError ? err.message : 'Could not create the room. Try again.');
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
      title="New room"
      description="You become the owner. Invite people once you are inside."
    >
      <form id="create-room" onSubmit={submit} className="flex flex-col gap-4 pb-2" noValidate>
        <Field label="Room name" error={error}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              value={name}
              autoFocus
              maxLength={80}
              placeholder="Graph algorithms"
              onChange={(e) => {
                setName(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span id="room-language-label" className="text-xs font-medium text-fg">
            Starting language
          </span>
          <SegmentedControl<Language>
            label="Starting language"
            value={language}
            onChange={setLanguage}
            segments={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
            className="self-start"
          />
          <p className="text-xs text-fg-secondary">
            Sets the starter code. Anyone can switch it later.
          </p>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button
            onClick={() => {
              onOpenChange(false);
              reset();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            Create room
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function JoinRoomDialog({ open, onOpenChange }: DialogProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [preview, setPreview] = useState<{ code: string; room: InvitePreview } | null>(null);
  const [checking, setChecking] = useState(false);
  const join = useJoinRoom();
  const navigate = useNavigate();

  const reset = () => {
    setValue('');
    setError(undefined);
    setPreview(null);
    setChecking(false);
    join.reset();
  };

  const close = () => {
    onOpenChange(false);
    reset();
  };

  const check = async (e: SubmitEvent) => {
    e.preventDefault();
    const code = parseInviteInput(value);
    if (!code) {
      setError('Paste an invite link like https://…/join/AbC123xYz09 or just the code.');
      return;
    }
    setChecking(true);
    try {
      const room = await api<InvitePreview>(`/api/invites/${encodeURIComponent(code)}`);
      if (room.alreadyMember) {
        close();
        void navigate(`/rooms/${room.roomId}`);
        return;
      }
      setPreview({ code, room });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not check that invite. Try again.');
    } finally {
      setChecking(false);
    }
  };

  const confirm = () => {
    if (!preview) return;
    join.mutate(
      { roomId: preview.room.roomId, inviteCode: preview.code },
      {
        onSuccess: (room) => {
          close();
          void navigate(`/rooms/${room.id}`);
        },
        onError: (err) => {
          setError(err instanceof ApiError ? err.message : 'Could not join. Try again.');
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) onOpenChange(true);
        else close();
      }}
      title="Join a room"
      description="Paste the invite link or code someone shared with you."
    >
      {preview ? (
        <div className="flex flex-col gap-4 pb-2">
          <div className="rounded-md border border-separator bg-surface-2 p-4">
            <p className="text-base font-semibold text-fg">{preview.room.name}</p>
            <p className="text-sm text-fg-secondary">
              Owned by {preview.room.owner.displayName} · {preview.room.memberCount}{' '}
              {preview.room.memberCount === 1 ? 'member' : 'members'}
            </p>
          </div>
          {error && <Banner tone="danger" title={error} />}
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setPreview(null);
                setError(undefined);
              }}
            >
              Back
            </Button>
            <Button variant="primary" loading={join.isPending} onClick={confirm}>
              Join room
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void check(e)} className="flex flex-col gap-4 pb-2" noValidate>
          <Field label="Invite link or code" error={error}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                value={value}
                autoFocus
                className="font-mono"
                placeholder="https://synclab.example/join/AbC123xYz09"
                onChange={(e) => {
                  setValue(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button onClick={close}>Cancel</Button>
            <Button type="submit" variant="primary" loading={checking}>
              Continue
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
