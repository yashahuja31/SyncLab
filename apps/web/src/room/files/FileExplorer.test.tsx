import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { TooltipProvider } from '../../components/ui/Tooltip';
import { useToasts } from '../../lib/toast';
import type { PresenceUser } from '../editor/presence-styles';
import { FileExplorer } from './FileExplorer';
import { createEntry, readProject, useProject } from './project';

afterEach(() => {
  cleanup();
  useToasts.setState({ items: [] });
});

function setup({
  readOnly = false,
  viewers = new Map<string, PresenceUser[]>(),
}: { readOnly?: boolean; viewers?: Map<string, PresenceUser[]> } = {}) {
  const doc = new Y.Doc();
  doc.getText('monaco').insert(0, 'print(1)');
  doc.getMap('files').set('main', { kind: 'file', name: 'main.py', parentId: null });
  const lib = createEntry(doc, { kind: 'folder', name: 'lib', parentId: null });
  const util = createEntry(doc, { kind: 'file', name: 'util.py', parentId: lib, content: 'x' });
  const onOpen = vi.fn();
  const onUpload = vi.fn();
  const onDownload = vi.fn();
  function Harness() {
    const project = useProject(doc);
    return (
      <FileExplorer
        doc={doc}
        project={project}
        activeId="main"
        readOnly={readOnly}
        viewers={viewers}
        onOpen={onOpen}
        onUpload={onUpload}
        onDownload={onDownload}
      />
    );
  }
  render(
    <TooltipProvider>
      <Harness />
    </TooltipProvider>,
  );
  return { doc, lib, util, onOpen, onUpload, onDownload };
}

const row = (path: string) => {
  const el = document.querySelector<HTMLButtonElement>(`button[data-file-path="${path}"]`);
  if (!el) throw new Error(`no row for ${path}`);
  return el;
};
const paths = (doc: Y.Doc) => readProject(doc).files.map((f) => f.path);

describe('FileExplorer', () => {
  it('shows folders first, marks the open file and opens files on click', () => {
    const { util, onOpen } = setup();
    const nav = screen.getByRole('navigation', { name: 'Project files' });
    const names = within(nav)
      .getAllByRole('button')
      .map((b) => b.getAttribute('data-file-path'))
      .filter(Boolean);
    expect(names).toEqual(['lib', 'lib/util.py', 'main.py']);
    expect(row('main.py').getAttribute('aria-current')).toBe('true');
    fireEvent.click(row('lib/util.py'));
    expect(onOpen).toHaveBeenCalledWith(util);
  });

  it('collapses and expands folders', () => {
    setup();
    expect(row('lib').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(row('lib'));
    expect(row('lib').getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-file-path="lib/util.py"]')).toBeNull();
    fireEvent.click(row('lib'));
    expect(row('lib/util.py')).toBeTruthy();
  });

  it('creates a file at the top level and opens it', () => {
    const { doc, onOpen } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'New file' }));
    const input = screen.getByRole('textbox', { name: 'File name' });
    fireEvent.change(input, { target: { value: 'solve.cpp' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(paths(doc)).toContain('solve.cpp');
    const created = readProject(doc).files.find((f) => f.path === 'solve.cpp');
    expect(onOpen).toHaveBeenCalledWith(created?.id);
    expect(screen.queryByRole('textbox', { name: 'File name' })).toBeNull();
  });

  it('keeps the name field open with the reason when a name is not allowed', () => {
    const { doc } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
    const input = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(input, { target: { value: 'lib' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toContain('already a folder called lib');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'Folder name' })).toBeNull();
    expect(readProject(doc).byId.size).toBe(3);
  });

  it('renames with F2 and deletes with Delete after confirming', () => {
    const { doc } = setup();
    fireEvent.keyDown(row('main.py'), { key: 'F2' });
    const input = screen.getByRole('textbox', { name: 'File name' });
    fireEvent.change(input, { target: { value: 'app.py' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(paths(doc)).toContain('app.py');

    fireEvent.keyDown(row('lib'), { key: 'Delete' });
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete lib?');
    expect(dialog.textContent).toContain('the 1 item in it');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(paths(doc)).toEqual(['app.py']);
  });

  it('moves entries by drag and drop, and uploads files dropped from the computer', () => {
    const { doc, lib, onUpload } = setup();
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-synclab-file'],
      files: [] as File[],
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? '',
      dropEffect: 'none',
      effectAllowed: 'all',
    };
    const mainRow = row('main.py').parentElement as HTMLElement;
    const libRow = row('lib').parentElement as HTMLElement;
    fireEvent.dragStart(mainRow, { dataTransfer });
    fireEvent.dragOver(libRow, { dataTransfer });
    fireEvent.drop(libRow, { dataTransfer });
    expect(paths(doc)).toContain('lib/main.py');

    const file = new File(['print(2)'], 'two.py');
    const fromDisk = { ...dataTransfer, types: ['Files'], files: [file], getData: () => '' };
    fireEvent.drop(libRow, { dataTransfer: fromDisk });
    expect(onUpload).toHaveBeenCalledWith(lib, [file]);
  });

  it('explains why a move is refused', () => {
    const { doc, lib } = setup();
    act(() => {
      createEntry(doc, { kind: 'folder', name: 'inner', parentId: lib });
    });
    const dataTransfer = {
      types: ['application/x-synclab-file'],
      files: [],
      getData: () => lib,
      setData: () => undefined,
      dropEffect: 'none',
    };
    fireEvent.drop(row('lib/inner').parentElement as HTMLElement, { dataTransfer });
    expect(useToasts.getState().items.map((t) => t.title)).toContain(
      'A folder cannot be moved into itself.',
    );
  });

  it('lets viewers open and download but not change anything', () => {
    const { onDownload } = setup({ readOnly: true });
    expect(screen.queryByRole('button', { name: 'New file' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull();
    expect(row('main.py').closest('[draggable="true"]')).toBeNull();
    fireEvent.keyDown(row('main.py'), { key: 'F2' });
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Download project (.zip)' }));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('shows who else has a file open', () => {
    setup({ viewers: new Map([['main', [{ id: 'u2', name: 'Ada', color: 3 }]]]) });
    expect(screen.getByText('Open by Ada')).toBeTruthy();
  });

  it('offers no row menu or upload menu to viewers', () => {
    setup({ readOnly: true });
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(2);
  });

  it('offers to create the first file when the project is empty', () => {
    const doc = new Y.Doc();
    function Harness() {
      const project = useProject(doc);
      return (
        <FileExplorer
          doc={doc}
          project={project}
          activeId={null}
          readOnly={false}
          viewers={new Map()}
          onOpen={vi.fn()}
          onUpload={vi.fn()}
          onDownload={vi.fn()}
        />
      );
    }
    render(
      <TooltipProvider>
        <Harness />
      </TooltipProvider>,
    );
    expect(screen.getByText('This project has no files yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create a file' }));
    expect(screen.getByRole('textbox', { name: 'File name' })).toBeTruthy();
  });
});

describe('FileExplorer menus', () => {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  beforeEach(() => {
    // Radix positions menus with ResizeObserver, which jsdom lacks.
    vi.stubGlobal('ResizeObserver', NoopResizeObserver);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const openMenu = (label: string) => {
    fireEvent.keyDown(screen.getByRole('button', { name: label }), { key: 'Enter' });
    return screen.getByRole('menu');
  };
  const choose = (menu: HTMLElement, item: string | RegExp) => {
    fireEvent.click(within(menu).getByRole('menuitem', { name: item }));
  };
  const menuLabels = (menu: HTMLElement) =>
    within(menu)
      .getAllByRole('menuitem')
      .map((i) => i.textContent);
  const fileInputs = () => {
    const [files, folder] = document.querySelectorAll<HTMLInputElement>('input[type="file"]');
    if (!files || !folder) throw new Error('the upload inputs are missing');
    return { files, folder };
  };
  const entries = (doc: Y.Doc) =>
    [...readProject(doc).byId.values()].map((e) => [e.path, e.kind] as const);

  it('creates a file inside a folder from the folder menu, and opens it', () => {
    const { doc, onOpen } = setup();
    choose(openMenu('Actions for lib'), 'New file here');
    const input = screen.getByRole('textbox', { name: 'File name' });
    fireEvent.change(input, { target: { value: 'graph.py' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(paths(doc)).toContain('lib/graph.py');
    const created = readProject(doc).files.find((f) => f.path === 'lib/graph.py');
    expect(onOpen).toHaveBeenCalledWith(created?.id);
  });

  it('creates a folder inside a collapsed folder, expanding it first', () => {
    const { doc } = setup();
    fireEvent.click(row('lib'));
    expect(row('lib').getAttribute('aria-expanded')).toBe('false');
    choose(openMenu('Actions for lib'), 'New folder here');
    expect(row('lib').getAttribute('aria-expanded')).toBe('true');
    const input = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(input, { target: { value: 'graphs' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(entries(doc)).toContainEqual(['lib/graphs', 'folder']);
  });

  it('offers folder actions only on folders, and Move to top level only on nested entries', () => {
    setup();
    const forFile = menuLabels(openMenu('Actions for main.py'));
    expect(forFile).toEqual(['RenameF2', 'DeleteDel']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    const forFolder = menuLabels(openMenu('Actions for lib'));
    expect(forFolder).toEqual([
      'New file here',
      'New folder here',
      'Upload files here',
      'RenameF2',
      'DeleteDel',
    ]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(menuLabels(openMenu('Actions for util.py'))).toContain('Move to top level');
  });

  it('moves a nested file to the top level', () => {
    const { doc } = setup();
    choose(openMenu('Actions for util.py'), 'Move to top level');
    expect(paths(doc)).toEqual(['main.py', 'util.py']);
  });

  it('explains why Move to top level is refused when the name is taken there', () => {
    const { doc, lib } = setup();
    act(() => {
      createEntry(doc, { kind: 'file', name: 'MAIN.py', parentId: lib });
    });
    choose(openMenu('Actions for MAIN.py'), 'Move to top level');
    expect(paths(doc)).toContain('lib/MAIN.py');
    expect(useToasts.getState().items.map((t) => t.title)).toContain(
      'There is already a file called main.py at the top level.',
    );
  });

  it('renames and deletes from the row menu', () => {
    const { doc } = setup();
    choose(openMenu('Actions for util.py'), /^Rename/);
    const input = screen.getByRole('textbox', { name: 'File name' });
    fireEvent.change(input, { target: { value: 'helpers.py' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(paths(doc)).toContain('lib/helpers.py');

    choose(openMenu('Actions for helpers.py'), /^Delete/);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('The file is deleted for everyone in the room.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(paths(doc)).toEqual(['main.py']);
  });

  it('uploads picked files into the folder whose menu was used', () => {
    const { lib, onUpload } = setup();
    const { files } = fileInputs();
    const click = vi.spyOn(files, 'click');
    choose(openMenu('Actions for lib'), 'Upload files here');
    expect(click).toHaveBeenCalledTimes(1);
    const picked = [new File(['a'], 'a.py'), new File(['b'], 'b.py')];
    fireEvent.change(files, { target: { files: picked } });
    expect(onUpload).toHaveBeenCalledWith(lib, picked);
    // Cleared, so picking the same file again still uploads it.
    expect(files.value).toBe('');
  });

  it('uploads files and folders at the top level from the Upload menu', () => {
    const { onUpload } = setup();
    const { files, folder } = fileInputs();
    expect(files.multiple).toBe(true);
    expect(folder.hasAttribute('webkitdirectory')).toBe(true);
    const folderClick = vi.spyOn(folder, 'click');
    const filesClick = vi.spyOn(files, 'click');

    choose(openMenu('Upload'), 'Upload a folder');
    expect(folderClick).toHaveBeenCalledTimes(1);
    const fromFolder = [new File(['x'], 'x.py')];
    fireEvent.change(folder, { target: { files: fromFolder } });
    expect(onUpload).toHaveBeenLastCalledWith(null, fromFolder);

    choose(openMenu('Upload'), 'Upload files');
    expect(filesClick).toHaveBeenCalledTimes(1);
    const single = [new File(['y'], 'y.py')];
    fireEvent.change(files, { target: { files: single } });
    expect(onUpload).toHaveBeenLastCalledWith(null, single);
  });

  it('goes back to the top level for a top-level upload after one into a folder', () => {
    const { lib, onUpload } = setup();
    const { files } = fileInputs();
    choose(openMenu('Actions for lib'), 'Upload files here');
    fireEvent.change(files, { target: { files: [new File(['a'], 'a.py')] } });
    expect(onUpload).toHaveBeenLastCalledWith(lib, expect.any(Array));
    choose(openMenu('Upload'), 'Upload files');
    fireEvent.change(files, { target: { files: [new File(['b'], 'b.py')] } });
    expect(onUpload).toHaveBeenLastCalledWith(null, expect.any(Array));
  });

  it('does nothing when the picker is closed without choosing files', () => {
    const { onUpload } = setup();
    const { files } = fileInputs();
    choose(openMenu('Upload'), 'Upload files');
    fireEvent.change(files, { target: { files: [] } });
    expect(onUpload).not.toHaveBeenCalled();
  });
});
