import { useEffect, useRef } from 'react';
import { useAuth } from '../api/auth-store';
import { usePreferences, useUpdatePreferences } from '../api/queries';
import { useAppearance } from '../theme/appearance';

/**
 * Keeps appearance in sync with the server profile: on sign-in the stored preference wins; after
 * that, local changes are saved. Renders nothing.
 */
export function PreferencesSync() {
  const authed = useAuth((s) => s.status === 'authenticated');
  const userId = useAuth((s) => s.user?.id);
  const { data } = usePreferences(authed);
  const update = useUpdatePreferences();
  const theme = useAppearance((s) => s.theme);
  const accent = useAppearance((s) => s.accent);
  const appliedFor = useRef<string | null>(null);
  // Set in the commit that applies server values: the save effect below runs in the same commit
  // with the old local values and must not send them back.
  const justApplied = useRef(false);

  useEffect(() => {
    if (!data || !userId || appliedFor.current === userId) return;
    appliedFor.current = userId;
    justApplied.current = true;
    const { setTheme, setAccent } = useAppearance.getState();
    setTheme(data.theme);
    setAccent(data.accent);
  }, [data, userId]);

  const { mutate } = update;
  useEffect(() => {
    if (justApplied.current) {
      justApplied.current = false;
      return;
    }
    if (!data || appliedFor.current !== userId) return;
    if (data.theme === theme && data.accent === accent) return;
    mutate({ theme, accent });
  }, [theme, accent, data, userId, mutate]);

  return null;
}
