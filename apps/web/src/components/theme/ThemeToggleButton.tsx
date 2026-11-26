import type { ThemePreference } from '@synclab/shared';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useAppearance } from '../../theme/appearance';
import { IconButton } from '../ui/IconButton';

const NEXT: Record<ThemePreference, ThemePreference> = {
  light: 'dark',
  dark: 'system',
  system: 'light',
};

/**
 * Compact toggle for toolbars: cycles light → dark → system. Kept apart from the settings controls
 * so pages that only need this button (landing, sign-in) do not load the segmented control and its
 * animation library.
 */
export function ThemeToggleButton() {
  const theme = useAppearance((s) => s.theme);
  const setTheme = useAppearance((s) => s.setTheme);
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <IconButton
      label={`Theme: ${theme}. Switch to ${NEXT[theme]}`}
      onClick={() => {
        setTheme(NEXT[theme]);
      }}
    >
      <Icon size={16} strokeWidth={1.5} />
    </IconButton>
  );
}
