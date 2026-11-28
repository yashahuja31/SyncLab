import {
  ASSISTANT_AGENTS,
  type AssistantAgent,
  type AssistantConnectionView,
  type AssistantProvider,
  type AssistantSharing,
  type ProjectFile,
} from '@synclab/shared';
import { Bot, KeyRound, LockKeyhole, Send, Share2, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import type * as Y from 'yjs';
import { api, ApiError } from '../../api/client';
import { useMembers } from '../../api/queries';
import { Button } from '../../components/ui/Button';
import type { Project } from '../files/project';
import { fileText, snapshotFiles } from '../files/project';

type ChatMessage = {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  activeFilePath: string | null;
  activeFileFingerprint: string | null;
  agent: AssistantAgent;
};
type SharingDraft = {
  connectionId: string;
  access: AssistantSharing['access'];
  userIds: string[];
};
type Props = {
  roomId: string;
  userId: string;
  doc: Y.Doc;
  project: Project;
  activeFilePath: string | null;
  canEdit: boolean;
  onApply: (path: string, content: string) => void;
};

const providerLabels: Record<AssistantProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
};

const agentLabels: Record<AssistantAgent, string> = {
  chat: 'Ask',
  explain: 'Explain code',
  review: 'Review project',
  fix: 'Fix a problem',
  tests: 'Suggest tests',
};

function projectContext(
  doc: Y.Doc,
  project: Project,
  activeFilePath: string | null,
): ProjectFile[] {
  const files = snapshotFiles(doc, project);
  const ordered = [...files].sort(
    (a, b) => Number(b.path === activeFilePath) - Number(a.path === activeFilePath),
  );
  const selected: ProjectFile[] = [];
  let used = 0;
  for (const file of ordered) {
    const size =
      new TextEncoder().encode(file.path).byteLength +
      new TextEncoder().encode(file.content).byteLength;
    if (used + size > 160_000) continue;
    selected.push(file);
    used += size;
  }
  return selected;
}

function codeBlock(content: string): string | null {
  return /```[^\n]*\n([\s\S]*?)```/.exec(content)?.[1]?.replace(/\n$/, '') ?? null;
}

function fingerprint(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function AssistantMessage({
  message,
  canApply,
  doc,
  project,
  onApply,
}: {
  message: ChatMessage;
  canApply: boolean;
  doc: Y.Doc;
  project: Project;
  onApply: (path: string, content: string) => void;
}) {
  const block = message.role === 'assistant' ? codeBlock(message.content) : null;
  const parts = message.content.split(/(```[^\n]*\n[\s\S]*?```)/g);
  const targetPath = message.activeFilePath;
  return (
    <article
      className={
        message.role === 'user'
          ? 'ml-6 rounded-lg bg-fill p-3'
          : 'rounded-lg border border-separator bg-surface p-3'
      }
    >
      <div className="mb-1 text-2xs font-semibold uppercase tracking-wide text-fg-secondary">
        {message.role === 'user' ? 'You' : 'Assistant'}
      </div>
      <div className="space-y-2 text-sm leading-relaxed text-fg">
        {parts.map((part, index) => {
          const match = /^```([^\n]*)\n([\s\S]*?)```$/.exec(part);
          if (match) {
            return (
              <pre
                key={index}
                className="overflow-x-auto rounded-md bg-canvas p-2 text-xs leading-relaxed"
              >
                <code>{match[2]}</code>
              </pre>
            );
          }
          return part.trim() ? (
            <p key={index} className="whitespace-pre-wrap break-words">
              {part}
            </p>
          ) : null;
        })}
      </div>
      {block &&
        message.agent === 'fix' &&
        canApply &&
        targetPath &&
        message.activeFileFingerprint && (
          <Button
            size="sm"
            variant="secondary"
            className="mt-3"
            onClick={() => {
              const entry = project.files.find((file) => file.path === targetPath);
              const current = entry ? fileText(doc, entry.id)?.toJSON() : undefined;
              const changed =
                current === undefined || fingerprint(current) !== message.activeFileFingerprint;
              const warning = changed
                ? ' This file changed after the assistant generated this reply.'
                : '';
              if (
                window.confirm(`${warning} Replace the shared file ${targetPath} with this code?`)
              ) {
                onApply(targetPath, block);
              }
            }}
          >
            Replace {targetPath.split('/').at(-1)} with this code
          </Button>
        )}
    </article>
  );
}

export function AssistantPane({
  roomId,
  userId,
  doc,
  project,
  activeFilePath,
  canEdit,
  onApply,
}: Props) {
  const [connections, setConnections] = useState<AssistantConnectionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [agent, setAgent] = useState<AssistantAgent>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('My assistant');
  const [provider, setProvider] = useState<AssistantProvider>('openai');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [formError, setFormError] = useState('');
  const [sharingDraft, setSharingDraft] = useState<SharingDraft | null>(null);
  const [savingSharing, setSavingSharing] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);
  const members = useMembers(roomId);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const values = await api<AssistantConnectionView[]>(
        `/api/rooms/${roomId}/assistant/connections`,
      );
      setConnections(values);
      setSelectedId((current) =>
        values.some((connection) => connection.id === current) ? current : (values[0]?.id ?? ''),
      );
    } catch (error) {
      setLoadError(
        error instanceof ApiError ? error.message : 'Could not load assistant connections.',
      );
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const values = await api<AssistantConnectionView[]>(
          `/api/rooms/${roomId}/assistant/connections`,
        );
        if (!active) return;
        setConnections(values);
        setSelectedId((current) =>
          values.some((connection) => connection.id === current) ? current : (values[0]?.id ?? ''),
        );
      } catch (error) {
        if (active) {
          setLoadError(
            error instanceof ApiError ? error.message : 'Could not load assistant connections.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [roomId]);

  const selected = useMemo(
    () => connections.find((connection) => connection.id === selectedId) ?? null,
    [connections, selectedId],
  );
  const sharing =
    selected && sharingDraft?.connectionId === selected.id
      ? sharingDraft.access
      : (selected?.sharing.access ?? 'private');
  const selectedMembers =
    selected && sharingDraft?.connectionId === selected.id
      ? sharingDraft.userIds
      : (selected?.sharing.userIds.filter((id) => id !== userId) ?? []);

  useEffect(() => {
    listEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, pending]);

  const addConnection = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError('');
    try {
      const connection = await api<AssistantConnectionView>('/api/me/assistant-connections', {
        method: 'POST',
        body: { name, provider, model, apiKey },
      });
      setApiKey('');
      setModel('');
      setShowAdd(false);
      await reload();
      setSelectedId(connection.id);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Could not save this connection.');
    }
  };

  const removeConnection = async () => {
    if (!selected?.canManage) return;
    if (!window.confirm(`Delete “${selected.name}” and revoke all of its room shares?`)) return;
    try {
      await api(`/api/me/assistant-connections/${selected.id}`, { method: 'DELETE' });
      setMessages([]);
      await reload();
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : 'Could not delete this connection.');
    }
  };

  const saveSharing = async () => {
    if (!selected?.canManage) return;
    setSavingSharing(true);
    setLoadError('');
    try {
      const body: AssistantSharing =
        sharing === 'members'
          ? { access: 'members', userIds: selectedMembers }
          : { access: sharing };
      const values = await api<AssistantConnectionView[]>(
        `/api/rooms/${roomId}/assistant/connections/${selected.id}/sharing`,
        { method: 'PUT', body },
      );
      setConnections(values);
      setSharingDraft(null);
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : 'Could not update sharing.');
    } finally {
      setSavingSharing(false);
    }
  };

  const sendMessage = async (event?: SubmitEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const value = prompt.trim();
    if (!value || !selected || pending) return;
    const contextFilePath = activeFilePath;
    const files = projectContext(doc, project, contextFilePath);
    const activeSource = files.find((file) => file.path === contextFilePath)?.content;
    const activeFileFingerprint = activeSource === undefined ? null : fingerprint(activeSource);
    const nextMessages = [
      ...messages,
      {
        id: Date.now(),
        role: 'user' as const,
        content: value,
        activeFilePath: contextFilePath,
        activeFileFingerprint,
        agent,
      },
    ];
    setMessages(nextMessages);
    setPrompt('');
    setPending(true);
    setLoadError('');
    try {
      const result = await api<{ reply: string }>(`/api/rooms/${roomId}/assistant/chat`, {
        method: 'POST',
        body: {
          connectionId: selected.id,
          agent,
          prompt: value,
          activeFilePath: contextFilePath,
          files,
        },
      });
      setMessages((current) => [
        ...current,
        {
          id: Date.now() + 1,
          role: 'assistant',
          content: result.reply,
          activeFilePath: contextFilePath,
          activeFileFingerprint,
          agent,
        },
      ]);
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : 'The assistant could not answer.');
    } finally {
      setPending(false);
    }
  };

  const canApply = canEdit;

  return (
    <section aria-label="Coding assistant" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-separator px-3">
        <Bot size={16} className="text-accent-text" />
        <h2 className="text-sm font-semibold text-fg">Assistant</h2>
        <span className="ml-auto rounded-full bg-fill px-2 py-0.5 text-2xs text-fg-secondary">
          Preview
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {loading ? (
          <div className="p-4 text-sm text-fg-secondary">Loading your connections…</div>
        ) : (
          <>
            <div className="space-y-3 border-b border-separator p-3">
              <div className="flex gap-2">
                <label className="min-w-0 flex-1">
                  <span className="mb-1 block text-2xs font-medium text-fg-secondary">
                    Connection
                  </span>
                  <select
                    aria-label="Assistant connection"
                    value={selectedId}
                    onChange={(event) => {
                      setSharingDraft(null);
                      setSelectedId(event.target.value);
                    }}
                    className="h-9 w-full rounded-md border border-separator bg-canvas px-2 text-xs text-fg outline-none focus:border-accent-text"
                  >
                    <option value="">Choose a connection</option>
                    {connections.map((connection) => (
                      <option key={connection.id} value={connection.id}>
                        {connection.name} · {providerLabels[connection.provider]}
                        {connection.canManage ? '' : ` · ${connection.ownerName}`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="w-32 shrink-0">
                  <span className="mb-1 block text-2xs font-medium text-fg-secondary">Agent</span>
                  <select
                    aria-label="Assistant agent"
                    value={agent}
                    onChange={(event) => {
                      setAgent(event.target.value as AssistantAgent);
                    }}
                    className="h-9 w-full rounded-md border border-separator bg-canvas px-2 text-xs text-fg outline-none focus:border-accent-text"
                  >
                    {ASSISTANT_AGENTS.map((value) => (
                      <option key={value} value={value}>
                        {agentLabels[value]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {selected && (
                <div className="flex items-center gap-1.5 text-2xs text-fg-secondary">
                  <LockKeyhole size={12} />
                  {selected.canManage
                    ? selected.sharing.access === 'private'
                      ? 'Private to you'
                      : selected.sharing.access === 'room'
                        ? 'Shared with this room'
                        : `Shared with ${String(selected.sharing.userIds.filter((id) => id !== userId).length)} selected members`
                    : `Shared by ${selected.ownerName}`}
                  <span className="ml-auto">{selected.model}</span>
                </div>
              )}
              {selected && !selected.canManage && (
                <p className="text-2xs leading-relaxed text-fg-secondary">
                  Prompts use {selected.ownerName}’s provider connection and may count against their
                  usage.
                </p>
              )}
              {selected?.canManage && (
                <details className="group rounded-md border border-separator bg-canvas">
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs font-medium text-fg-secondary">
                    <Share2 size={13} /> Connection access
                  </summary>
                  <div className="space-y-2 border-t border-separator p-2.5">
                    <p className="text-2xs leading-relaxed text-fg-secondary">
                      Members who use a shared connection send prompts through your provider account
                      and may consume your paid usage. Leaving or being removed from this room
                      revokes your room shares.
                    </p>
                    <select
                      aria-label="Share assistant connection"
                      value={sharing}
                      onChange={(event) => {
                        setSharingDraft({
                          connectionId: selected.id,
                          access: event.target.value as AssistantSharing['access'],
                          userIds: selectedMembers,
                        });
                      }}
                      className="h-8 w-full rounded-md border border-separator bg-surface px-2 text-xs text-fg"
                    >
                      <option value="private">Only me</option>
                      <option value="room">Everyone in this room, including future members</option>
                      <option value="members">Selected members</option>
                    </select>
                    {sharing === 'members' && (
                      <div className="max-h-28 space-y-1 overflow-y-auto">
                        {(members.data ?? [])
                          .filter((member) => member.user.id !== userId)
                          .map((member) => (
                            <label
                              key={member.user.id}
                              className="flex items-center gap-2 text-xs text-fg"
                            >
                              <input
                                type="checkbox"
                                checked={selectedMembers.includes(member.user.id)}
                                onChange={(event) => {
                                  setSharingDraft((current) => {
                                    const currentIds =
                                      current?.connectionId === selected.id
                                        ? current.userIds
                                        : selectedMembers;
                                    return {
                                      connectionId: selected.id,
                                      access: sharing,
                                      userIds: event.target.checked
                                        ? [...currentIds, member.user.id]
                                        : currentIds.filter((id) => id !== member.user.id),
                                    };
                                  });
                                }}
                              />
                              {member.user.displayName}
                            </label>
                          ))}
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={savingSharing}
                        disabled={sharing === 'members' && selectedMembers.length === 0}
                        onClick={() => {
                          void saveSharing();
                        }}
                      >
                        Save access
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void removeConnection();
                        }}
                      >
                        <Trash2 size={13} /> Delete
                      </Button>
                    </div>
                  </div>
                </details>
              )}
              {!selected && (
                <div className="rounded-md bg-fill/60 p-3 text-xs leading-relaxed text-fg-secondary">
                  Connect an AI provider to ask questions about this project. Your API key stays
                  private unless you share the connection.
                </div>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (showAdd) setApiKey('');
                  setShowAdd(!showAdd);
                }}
              >
                <KeyRound size={14} /> {showAdd ? 'Close connection form' : 'Add API connection'}
              </Button>
              {showAdd && (
                <form
                  onSubmit={(event) => {
                    void addConnection(event);
                  }}
                  className="space-y-2 rounded-md border border-separator p-2.5"
                >
                  <input
                    aria-label="Connection name"
                    required
                    maxLength={64}
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                    }}
                    placeholder="Connection name"
                    className="h-8 w-full rounded-md border border-separator bg-canvas px-2 text-xs text-fg"
                  />
                  <select
                    aria-label="AI provider"
                    value={provider}
                    onChange={(event) => {
                      setProvider(event.target.value as AssistantProvider);
                    }}
                    className="h-8 w-full rounded-md border border-separator bg-canvas px-2 text-xs text-fg"
                  >
                    {Object.entries(providerLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Model ID"
                    required
                    maxLength={128}
                    value={model}
                    onChange={(event) => {
                      setModel(event.target.value);
                    }}
                    placeholder="Model ID from your provider"
                    className="h-8 w-full rounded-md border border-separator bg-canvas px-2 text-xs text-fg"
                  />
                  <input
                    aria-label="Provider API key"
                    required
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(event) => {
                      setApiKey(event.target.value);
                    }}
                    placeholder="API key"
                    className="h-8 w-full rounded-md border border-separator bg-canvas px-2 text-xs text-fg"
                  />
                  <p className="text-2xs leading-relaxed text-fg-secondary">
                    Encrypted on this SyncLab server. Up to 160 KB of project files, starting with
                    the current file, is sent to the provider with each prompt.
                  </p>
                  {formError && (
                    <p role="alert" className="text-xs text-danger">
                      {formError}
                    </p>
                  )}
                  <Button size="sm" variant="primary" type="submit">
                    Save private connection
                  </Button>
                </form>
              )}
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
              {messages.length === 0 && (
                <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 text-center text-sm text-fg-secondary">
                  <Sparkles size={20} className="text-accent-text" />
                  <p>{activeFilePath ? `Ask about ${activeFilePath}` : 'Ask about this project'}</p>
                  <p className="max-w-64 text-xs">
                    Up to 160 KB of project files, starting with the current file, is sent as
                    context. The assistant suggests code; it does not run commands.
                  </p>
                </div>
              )}
              {messages.map((message) => (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  canApply={
                    canApply &&
                    Boolean(
                      message.activeFilePath &&
                      project.files.some((file) => file.path === message.activeFilePath),
                    )
                  }
                  doc={doc}
                  project={project}
                  onApply={(path, content) => {
                    onApply(path, content);
                  }}
                />
              ))}
              {pending && (
                <div className="animate-pulse rounded-lg border border-separator p-3 text-sm text-fg-secondary">
                  Thinking…
                </div>
              )}
              <div ref={listEnd} />
            </div>

            <div className="shrink-0 border-t border-separator p-3">
              {loadError && (
                <p role="alert" className="mb-2 text-xs text-danger">
                  {loadError}
                </p>
              )}
              <form
                onSubmit={(event) => {
                  void sendMessage(event);
                }}
                className="rounded-lg border border-separator bg-canvas p-2 focus-within:border-accent-text"
              >
                <textarea
                  aria-label="Message the coding assistant"
                  value={prompt}
                  onChange={(event) => {
                    setPrompt(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                  rows={3}
                  maxLength={12_000}
                  placeholder="Ask about your code…"
                  disabled={!selected || pending}
                  className="max-h-40 min-h-16 w-full resize-y bg-transparent text-sm text-fg outline-none placeholder:text-fg-tertiary"
                />
                <div className="flex items-center justify-between border-t border-separator pt-2">
                  <span className="text-2xs text-fg-tertiary">Ctrl/⌘ + Enter to send</span>
                  <Button
                    size="sm"
                    variant="primary"
                    type="submit"
                    disabled={!selected || !prompt.trim() || pending}
                    loading={pending}
                  >
                    <Send size={13} /> Send
                  </Button>
                </div>
              </form>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
