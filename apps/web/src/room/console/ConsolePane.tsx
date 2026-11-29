import { EXECUTION_STATUS_LABELS, type Execution, type ExecutionStatus } from '@synclab/shared';
import { useState, type ReactNode } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Select } from '../../components/ui/Select';
import { Spinner } from '../../components/ui/Spinner';
import { StatusChip, type Tone } from '../../components/ui/Status';
import { Tabs } from '../../components/ui/Tabs';
import { cx } from '../../lib/cx';
import { formatDuration, relativeTime } from '../../lib/time';

const TONE: Record<ExecutionStatus, Tone> = {
  queued: 'neutral',
  running: 'accent',
  success: 'success',
  compile_error: 'danger',
  runtime_error: 'danger',
  time_limit: 'warning',
  memory_limit: 'warning',
  output_limit: 'warning',
  rejected: 'neutral',
  internal_error: 'danger',
};

function RunSummary({ run, selfId }: { run: Execution; selfId: string }) {
  const who = run.ranBy.id === selfId ? 'You' : run.ranBy.displayName;
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs text-fg-secondary">
      <StatusChip tone={TONE[run.status]} dot>
        {EXECUTION_STATUS_LABELS[run.status]}
      </StatusChip>
      <Avatar user={run.ranBy} size={16} />
      <span className="truncate">
        {who} · {run.entry}
        {run.durationMs !== null && ` · ${formatDuration(run.durationMs)}`} ·{' '}
        <time dateTime={run.createdAt}>{relativeTime(run.createdAt)}</time>
      </span>
    </div>
  );
}

function Output({ run }: { run: Execution | undefined }) {
  if (!run) {
    return (
      <p className="p-3 text-sm text-fg-secondary">
        Nothing has run in this room yet. Run the code to see its output here.
      </p>
    );
  }
  if (run.status === 'queued' || run.status === 'running') {
    return (
      <div className="flex items-center gap-2 p-3 text-sm text-fg-secondary">
        <Spinner size={14} label={run.status === 'queued' ? 'Waiting' : 'Running'} />
        {run.message ?? (run.status === 'queued' ? 'Waiting for a runner…' : 'Running…')}
      </div>
    );
  }
  const empty = !run.stdout && !run.stderr;
  return (
    <div
      className="font-mono text-[13px] leading-5 [font-variant-ligatures:none]"
      aria-live="polite"
    >
      {run.message && (
        <p
          className={cx(
            'border-b border-separator px-3 py-2 font-sans text-sm',
            TONE[run.status] === 'danger' ? 'text-danger' : 'text-fg-secondary',
          )}
        >
          {run.message}
        </p>
      )}
      {run.stdout && (
        <pre className="whitespace-pre-wrap break-words px-3 py-2 text-fg">{run.stdout}</pre>
      )}
      {run.stderr && (
        <pre className="whitespace-pre-wrap break-words px-3 py-2 text-danger">{run.stderr}</pre>
      )}
      {run.truncated && (
        <p className="px-3 pb-2 font-sans text-xs text-fg-secondary">Output was cut off.</p>
      )}
      {empty && !run.message && (
        <p className="px-3 py-2 font-sans text-sm text-fg-secondary">
          The program printed nothing.
        </p>
      )}
    </div>
  );
}

type Props = {
  runs: Execution[];
  selectedJobId: string | null;
  onSelect: (jobId: string) => void;
  stdin: string;
  onStdinChange: (value: string) => void;
  readOnly: boolean;
  selfId: string;
  terminal?: { content: ReactNode; open: boolean; onOpenChange: (open: boolean) => void };
};

/** Output, input and history of runs in the room. Results arrive live for every member. */
export function ConsolePane({
  runs,
  selectedJobId,
  onSelect,
  stdin,
  onStdinChange,
  readOnly,
  selfId,
  terminal,
}: Props) {
  const [tab, setTab] = useState<'output' | 'input'>('output');
  // A new run (yours or anyone's) brings the output into view, even if you were typing input.
  const latestJobId = runs[0]?.jobId;
  const [shownLatest, setShownLatest] = useState(latestJobId);
  if (latestJobId !== shownLatest) {
    setShownLatest(latestJobId);
    setTab('output');
  }
  const run = runs.find((r) => r.jobId === selectedJobId) ?? runs[0];
  return (
    <section aria-label="Console" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-b border-separator px-3 py-1.5">
        {run ? (
          <RunSummary run={run} selfId={selfId} />
        ) : (
          <span className="text-xs text-fg-secondary">Console</span>
        )}
        {runs.length > 1 && (
          <div className="ml-auto flex min-w-0 max-w-full">
            <Select<string>
              label="Run history"
              size="sm"
              value={run?.jobId ?? ''}
              onChange={onSelect}
              options={runs.map((r, i) => ({
                value: r.jobId,
                label: `${i === 0 ? 'Latest' : relativeTime(r.createdAt)} · ${EXECUTION_STATUS_LABELS[r.status]}`,
              }))}
            />
          </div>
        )}
      </div>
      <Tabs<'output' | 'input' | 'terminal'>
        label="Console"
        value={terminal?.open ? 'terminal' : tab}
        onChange={(next) => {
          terminal?.onOpenChange(next === 'terminal');
          if (next !== 'terminal') setTab(next);
        }}
        className="min-h-0 flex-1 px-2"
        items={[
          {
            value: 'output',
            label: 'Output',
            content: (
              <div className="h-full overflow-auto">
                <Output run={run} />
              </div>
            ),
          },
          {
            value: 'input',
            label: stdin ? 'Input •' : 'Input',
            content: (
              <textarea
                aria-label="Program input (stdin)"
                value={stdin}
                readOnly={readOnly}
                onChange={(e) => {
                  onStdinChange(e.target.value);
                }}
                placeholder={
                  readOnly
                    ? 'Viewers cannot run code.'
                    : 'Text your program reads from standard input'
                }
                spellCheck={false}
                className="h-full w-full resize-none bg-transparent p-3 font-mono text-[13px] text-fg outline-none [font-variant-ligatures:none] placeholder:text-fg-tertiary"
              />
            ),
          },
          ...(terminal
            ? [
                {
                  value: 'terminal' as const,
                  label: 'Terminal',
                  content: terminal.content,
                  keepMounted: true as const,
                },
              ]
            : []),
        ]}
      />
    </section>
  );
}
