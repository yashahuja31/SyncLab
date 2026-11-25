import { describe, expect, it } from 'vitest';
import { remoteSelectionCss } from './editor/presence-styles';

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
