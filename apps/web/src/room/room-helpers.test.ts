import { renderHook, act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { remoteSelectionCss } from './editor/presence-styles';
import { useSharedLanguage } from './hooks';

describe('remoteSelectionCss', () => {
  it('styles every remote collaborator with their presence color and name', () => {
    const css = remoteSelectionCss(
      [
        { clientId: 1, user: { id: 'a', name: 'Ada', color: 0 } },
        { clientId: 2, user: { id: 'b', name: 'Grace', color: 11 } },
      ],
      99,
    );
    expect(css).toContain('.yRemoteSelection-1 { background: var(--presence-0-selection); }');
    expect(css).toContain('.yRemoteSelectionHead-2 { border-left: 2px solid var(--presence-3); }');
    expect(css).toContain('content: "Grace"');
  });

  it('skips this tab and entries without a user', () => {
    const css = remoteSelectionCss(
      [
        { clientId: 7, user: { id: 'me', name: 'Me', color: 1 } },
        { clientId: 8, user: null },
      ],
      7,
    );
    expect(css).toBe('');
  });

  it('escapes names so they cannot break out of the CSS string', () => {
    const css = remoteSelectionCss(
      [{ clientId: 3, user: { id: 'x', name: 'a"} body{display:none', color: 2 } }],
      0,
    );
    expect(css).toContain('content: "a\\"} body{display:none"');
    expect(css.match(/\{/g)?.length).toBe(css.match(/\}/g)?.length);
  });
});

describe('useSharedLanguage', () => {
  it('reads and writes the language in the shared meta map', () => {
    const doc = new Y.Doc();
    doc.getMap('meta').set('language', 'cpp');
    const { result } = renderHook(() => useSharedLanguage(doc));
    expect(result.current[0]).toBe('cpp');
    act(() => {
      result.current[1]('javascript');
    });
    expect(doc.getMap('meta').get('language')).toBe('javascript');
    expect(result.current[0]).toBe('javascript');
  });

  it('follows remote changes and falls back for unknown values', () => {
    const doc = new Y.Doc();
    const { result } = renderHook(() => useSharedLanguage(doc, 'python'));
    expect(result.current[0]).toBe('python');
    act(() => {
      doc.getMap('meta').set('language', 'rust');
    });
    expect(result.current[0]).toBe('python');
    act(() => {
      doc.getMap('meta').set('language', 'cpp');
    });
    expect(result.current[0]).toBe('cpp');
  });
});
