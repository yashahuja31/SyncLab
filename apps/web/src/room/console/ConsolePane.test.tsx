import type { Execution } from '@synclab/shared';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../components/ui/Tooltip';
import { ConsolePane } from './ConsolePane';

const SELF = '00000000-0000-4000-8000-000000000001';
const run = (jobId: string, over: Partial<Execution> = {}): Execution => ({
  jobId,
  roomId: '00000000-0000-4000-8000-0000000000aa',
  language: 'python',
  entry: 'main.py',
  status: 'success',
  ranBy: { id: SELF, displayName: 'Ada Lovelace', avatarColor: 1 },
  exitCode: 0,
  stdout: 'hello\n',
  stderr: '',
  truncated: false,
  durationMs: 42,
  message: null,
  createdAt: new Date().toISOString(),
  finishedAt: new Date().toISOString(),
  ...over,
});

function renderConsole(runs: Execution[], props: Partial<Parameters<typeof ConsolePane>[0]> = {}) {
  const onSelect = vi.fn();
  const onStdinChange = vi.fn();
  render(
    <TooltipProvider>
      <ConsolePane
        runs={runs}
        selectedJobId={null}
        onSelect={onSelect}
        stdin=""
        onStdinChange={onStdinChange}
        readOnly={false}
        selfId={SELF}
        {...props}
      />
    </TooltipProvider>,
  );
  return { onSelect, onStdinChange };
}

const openInput = () => {
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Input' }));
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Program input (stdin)' });
};

afterEach(cleanup);

describe('ConsolePane', () => {
  it('explains the empty state', () => {
    renderConsole([]);
    expect(screen.getByText(/Nothing has run in this room yet/)).toBeTruthy();
  });

  it('shows the latest result with who ran it, the file and the time taken', () => {
    const grace = { id: 'other', displayName: 'Grace Hopper', avatarColor: 2 };
    renderConsole([run('b', { ranBy: grace }), run('a', { stdout: 'older\n' })]);
    expect(screen.getByText('Success')).toBeTruthy();
    expect(screen.getByText(/Grace Hopper · main.py · 42 ms/)).toBeTruthy();
    expect(screen.getByText('hello')).toBeTruthy();
    expect(screen.queryByText('older')).toBeNull();
  });

  it('says "You" for your own runs', () => {
    renderConsole([run('a')]);
    expect(screen.getByText(/^You · main.py/)).toBeTruthy();
  });

  it('shows the outcome message, stderr and truncation for failed runs', () => {
    renderConsole([
      run('a', {
        status: 'time_limit',
        stdout: 'partial',
        stderr: 'Traceback',
        truncated: true,
        message: 'Stopped after 10 s.',
      }),
    ]);
    expect(screen.getByText('Time limit exceeded')).toBeTruthy();
    expect(screen.getByText('Stopped after 10 s.')).toBeTruthy();
    expect(screen.getByText('Traceback')).toBeTruthy();
    expect(screen.getByText('Output was cut off.')).toBeTruthy();
  });

  it('shows progress while a run is queued or running', () => {
    renderConsole([run('a', { status: 'running', stdout: '', durationMs: null })]);
    expect(screen.getByText('Running…')).toBeTruthy();
  });

  it('shows a run pinned from the history', () => {
    renderConsole([run('b', { stdout: 'second\n' }), run('a', { stdout: 'first\n' })], {
      selectedJobId: 'a',
    });
    expect(screen.getByText('first')).toBeTruthy();
    expect(screen.queryByText('second')).toBeNull();
  });

  it('edits stdin', () => {
    const { onStdinChange } = renderConsole([]);
    fireEvent.change(openInput(), { target: { value: '42' } });
    expect(onStdinChange).toHaveBeenCalledWith('42');
  });

  it('makes stdin read-only for viewers', () => {
    renderConsole([], { readOnly: true });
    expect(openInput().readOnly).toBe(true);
  });
});

describe('ConsolePane tabs', () => {
  it('keeps the same shell connected while switching between Terminal, Input and Output', () => {
    function RoomConsole() {
      const [open, setOpen] = useState(false);
      return (
        <ConsolePane
          runs={[]}
          selectedJobId={null}
          onSelect={vi.fn()}
          stdin=""
          onStdinChange={vi.fn()}
          readOnly={false}
          selfId={SELF}
          terminal={{ open, onOpenChange: setOpen, content: <iframe title="Live shell" /> }}
        />
      );
    }
    render(<RoomConsole />);
    const select = (name: string) => {
      fireEvent.mouseDown(screen.getByRole('tab', { name }));
    };
    select('Terminal');
    const panel = screen.getByRole('tabpanel', { name: 'Terminal' });
    const shell = screen.getByTitle('Live shell');
    for (const name of ['Input', 'Output']) {
      select(name);
      expect(panel.hidden).toBe(true);
      expect(shell.isConnected).toBe(true);
    }
    select('Terminal');
    expect(panel.hidden).toBe(false);
    expect(screen.getByTitle('Live shell')).toBe(shell);
  });

  it('switches back to the output when a new run arrives', () => {
    const props = {
      selectedJobId: null,
      onSelect: vi.fn(),
      stdin: '',
      onStdinChange: vi.fn(),
      readOnly: false,
      selfId: SELF,
    };
    const { rerender } = render(
      <TooltipProvider>
        <ConsolePane runs={[]} {...props} />
      </TooltipProvider>,
    );
    openInput();
    expect(screen.queryByText(/Nothing has run/)).toBeNull();
    rerender(
      <TooltipProvider>
        <ConsolePane runs={[run('new', { stdout: 'fresh\n' })]} {...props} />
      </TooltipProvider>,
    );
    expect(screen.getByText('fresh')).toBeTruthy();
  });
});
