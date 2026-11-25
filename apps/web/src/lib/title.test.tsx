import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HOME_TITLE, pageTitle, useDocumentTitle } from './title';

describe('page titles', () => {
  it('names the page before the app name, and uses the home title without a name', () => {
    expect(pageTitle('Rooms')).toBe('Rooms · SyncLab');
    expect(pageTitle()).toBe(HOME_TITLE);
  });

  it('follows the page as it changes, so the previous page title never stays', () => {
    document.title = HOME_TITLE;
    const { rerender } = renderHook<undefined, { name: string | undefined }>(
      ({ name }) => {
        useDocumentTitle(name);
      },
      { initialProps: { name: 'Sign in' } },
    );
    expect(document.title).toBe('Sign in · SyncLab');
    rerender({ name: 'Rooms' });
    expect(document.title).toBe('Rooms · SyncLab');
    rerender({ name: undefined });
    expect(document.title).toBe(HOME_TITLE);
  });
});
