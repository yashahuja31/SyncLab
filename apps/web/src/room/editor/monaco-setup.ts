import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { over } from '../../design/color';
import type { Accent } from '@synclab/shared';
import { accents, syntax, themes, type ThemeName } from '../../design/tokens';

/** Workers are bundled by Vite and served from this origin (no CDN, CSP worker-src 'self'). */
self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};

const hex = (value: string, base: string): string => {
  const { r, g, b } = over(value, base);
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
};
const strip = (c: string) => c.replace('#', '');

function defineTheme(name: ThemeName, accentName: Accent): void {
  const t = themes[name];
  const s = syntax[name];
  const accent = accents[accentName].text[name];
  monaco.editor.defineTheme(`synclab-${name}`, {
    base: name === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: strip(t.fg) },
      { token: 'comment', foreground: strip(s.comment), fontStyle: 'italic' },
      { token: 'keyword', foreground: strip(s.keyword), fontStyle: 'bold' },
      { token: 'string', foreground: strip(s.string) },
      { token: 'number', foreground: strip(s.number) },
      { token: 'type', foreground: strip(s.type) },
      { token: 'type.identifier', foreground: strip(s.type) },
      { token: 'identifier.function', foreground: strip(s.fn) },
      { token: 'keyword.directive', foreground: strip(s.preproc) },
      { token: 'delimiter', foreground: strip(t['fg-secondary']) },
    ],
    colors: {
      'editor.background': t.surface,
      'editor.foreground': t.fg,
      // Line numbers are read (errors cite them), so they get readable contrast, not the tertiary grey.
      'editorLineNumber.foreground': hex(t['fg-secondary'], t.surface),
      'editorLineNumber.activeForeground': t.fg,
      'editor.lineHighlightBackground': hex(t.fill, t.surface),
      'editor.lineHighlightBorder': '#00000000',
      'editorCursor.foreground': accent,
      'editor.selectionBackground': `${accent}40`,
      'editor.inactiveSelectionBackground': `${accent}26`,
      'editorIndentGuide.background1': hex(t.separator, t.surface),
      'editorIndentGuide.activeBackground1': hex(t['border-strong'], t.surface),
      'editorWhitespace.foreground': hex(t.separator, t.surface),
      'editorGutter.background': t.surface,
      'scrollbarSlider.background': hex(t['fill-strong'], t.surface),
      'scrollbarSlider.hoverBackground': hex(t['border-strong'], t.surface),
      'editorWidget.background': t['surface-2'],
      'editorWidget.border': hex(t.separator, t['surface-2']),
      'editorSuggestWidget.background': t['surface-2'],
      'editorSuggestWidget.selectedBackground': hex(t.fill, t['surface-2']),
      focusBorder: '#00000000',
    },
  });
}

/**
 * Define (or redefine) the SyncLab theme for the current accent and apply it. The caret and selection
 * follow the user's accent color like the rest of the interface.
 */
export function applyMonacoTheme(name: ThemeName, accentName: Accent): void {
  defineTheme(name, accentName);
  monaco.editor.setTheme(`synclab-${name}`);
}

defineTheme('light', 'blue');
defineTheme('dark', 'blue');

/**
 * Monaco measures character widths once. If the self-hosted code font is still loading at that
 * moment it measures the fallback font, and the caret drifts away from the text along each line.
 * Load the font explicitly and remeasure whenever any web font finishes loading.
 */
const MONO_FAMILY = '"JetBrains Mono Variable"';
export function ensureCodeFont(): void {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const remeasure = () => {
    monaco.editor.remeasureFonts();
  };
  void Promise.all([
    document.fonts.load(`400 14px ${MONO_FAMILY}`),
    document.fonts.load(`700 14px ${MONO_FAMILY}`),
    document.fonts.load(`italic 400 14px ${MONO_FAMILY}`),
  ])
    .then(remeasure)
    .catch(() => undefined);
  document.fonts.addEventListener('loadingdone', remeasure);
}

ensureCodeFont();

export { monaco };
