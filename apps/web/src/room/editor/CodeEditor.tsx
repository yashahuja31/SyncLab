import type { Language, Preferences } from '@synclab/shared';
import { useEffect, useRef } from 'react';
import { MonacoBinding } from 'y-monaco';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import { useAppearance } from '../../theme/appearance';
import { applyMonacoTheme, monaco } from './monaco-setup';
import { remoteSelectionCss, type AwarenessEntry, type PresenceUser } from './presence-styles';

const MONACO_LANGUAGE: Record<Language, string> = {
  cpp: 'cpp',
  python: 'python',
  javascript: 'javascript',
};

type Props = {
  text: Y.Text;
  awareness: Awareness;
  language: Language;
  readOnly: boolean;
  prefs: Pick<Preferences, 'editorFontSize' | 'editorWordWrap' | 'editorMinimap' | 'editorTabSize'>;
  /** Called with the editor so the toolbar can focus it or read its value. */
  onReady?: (editor: monaco.editor.IStandaloneCodeEditor) => void;
  /** Cmd/Ctrl+Enter in the editor (replaces Monaco's "insert line below" on that key). */
  onRun?: () => void;
};

function awarenessEntries(awareness: Awareness): AwarenessEntry[] {
  return [...awareness.getStates().entries()].map(([clientId, state]) => ({
    clientId,
    user: (state as { user?: PresenceUser }).user ?? null,
  }));
}

/**
 * Monaco bound to the room's shared Y.Text through y-monaco. Remote cursors and selections come from
 * awareness and are drawn in each collaborator's presence color with a name flag.
 */
export default function CodeEditor({
  text,
  awareness,
  language,
  readOnly,
  prefs,
  onReady,
  onRun,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const onRunRef = useRef(onRun);
  useEffect(() => {
    onRunRef.current = onRun;
  }, [onRun]);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const resolved = useAppearance((s) => s.resolved);
  const accent = useAppearance((s) => s.accent);

  // Create the editor and binding once per document.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const model = monaco.editor.createModel('', MONACO_LANGUAGE[language]);
    model.setEOL(monaco.editor.EndOfLineSequence.LF);
    const editor = monaco.editor.create(el, {
      model,
      theme: `synclab-${useAppearance.getState().resolved}`,
      automaticLayout: true,
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono'),
      fontLigatures: false,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      smoothScrolling: true,
      padding: { top: 12, bottom: 12 },
      lineNumbersMinChars: 3,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      guides: { indentation: true },
      ariaLabel: 'Shared code editor',
    });
    const binding = new MonacoBinding(text, model, new Set([editor]), awareness);
    const runAction = editor.addAction({
      id: 'synclab.run',
      label: 'Run code',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      run: () => {
        onRunRef.current?.();
      },
    });
    editorRef.current = editor;
    onReady?.(editor);
    // The code font may finish loading after the editor measured it; measure again when it does.
    void document.fonts.ready.then(() => {
      monaco.editor.remeasureFonts();
    });

    const style = document.createElement('style');
    style.dataset.synclab = 'remote-selections';
    document.head.appendChild(style);
    const paint = () => {
      style.textContent = remoteSelectionCss(awarenessEntries(awareness), awareness.clientID);
    };
    paint();
    awareness.on('change', paint);

    return () => {
      awareness.off('change', paint);
      style.remove();
      runAction.dispose();
      binding.destroy();
      editor.dispose();
      model.dispose();
      editorRef.current = null;
    };
    // The binding is tied to this document; option changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, awareness]);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model) monaco.editor.setModelLanguage(model, MONACO_LANGUAGE[language]);
  }, [language]);

  useEffect(() => {
    applyMonacoTheme(resolved, accent);
  }, [resolved, accent]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.updateOptions({
      readOnly,
      readOnlyMessage: {
        value: 'You are viewing this room. Ask the owner for edit access to make changes.',
      },
      fontSize: prefs.editorFontSize,
      lineHeight: Math.round(prefs.editorFontSize * 1.55),
      wordWrap: prefs.editorWordWrap ? 'on' : 'off',
      minimap: { enabled: prefs.editorMinimap, renderCharacters: false, scale: 1 },
    });
    editor.getModel()?.updateOptions({ tabSize: prefs.editorTabSize, insertSpaces: true });
  }, [
    readOnly,
    prefs.editorFontSize,
    prefs.editorWordWrap,
    prefs.editorMinimap,
    prefs.editorTabSize,
  ]);

  return <div ref={host} className="h-full w-full" data-testid="code-editor" />;
}
