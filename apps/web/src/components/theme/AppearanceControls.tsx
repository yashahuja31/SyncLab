import { ACCENTS, type Accent, type ThemePreference } from '@synclab/shared';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { RadioGroup } from 'radix-ui';
import { accents, ACCENT_LABELS } from '../../design/tokens';
import { useAppearance } from '../../theme/appearance';
import { IconButton } from '../ui/IconButton';
import { SegmentedControl } from '../ui/SegmentedControl';

const ICON = { size: 14, strokeWidth: 1.5 } as const;

export function ThemeSegmented({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const theme = useAppearance((s) => s.theme);
  const setTheme = useAppearance((s) => s.setTheme);
  return (
    <SegmentedControl<ThemePreference>
      label="Theme"
      size={size}
      value={theme}
      onChange={setTheme}
      segments={[
        {
          value: 'light',
          label: (
            <>
              <Sun {...ICON} /> Light
            </>
          ),
        },
        {
          value: 'dark',
          label: (
            <>
              <Moon {...ICON} /> Dark
            </>
          ),
        },
        {
          value: 'system',
          label: (
            <>
              <Monitor {...ICON} /> System
            </>
          ),
        },
      ]}
    />
  );
}

/** Compact toggle for toolbars: cycles light → dark → system. */
export function ThemeToggleButton() {
  const theme = useAppearance((s) => s.theme);
  const setTheme = useAppearance((s) => s.setTheme);
  const next: Record<ThemePreference, ThemePreference> = {
    light: 'dark',
    dark: 'system',
    system: 'light',
  };
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <IconButton
      label={`Theme: ${theme}. Switch to ${next[theme]}`}
      onClick={() => {
        setTheme(next[theme]);
      }}
    >
      <Icon size={16} strokeWidth={1.5} />
    </IconButton>
  );
}

export function AccentPicker() {
  const accent = useAppearance((s) => s.accent);
  const setAccent = useAppearance((s) => s.setAccent);
  return (
    <RadioGroup.Root
      value={accent}
      onValueChange={(v: string) => {
        const next = ACCENTS.find((a) => a === v);
        if (next) setAccent(next);
      }}
      aria-label="Accent color"
      className="flex items-center gap-2"
    >
      {ACCENTS.map((a: Accent) => (
        <RadioGroup.Item
          key={a}
          value={a}
          aria-label={ACCENT_LABELS[a]}
          title={ACCENT_LABELS[a]}
          className="group flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition-transform duration-(--dur-fast) hover:scale-105 data-[state=checked]:ring-2 data-[state=checked]:ring-border-strong"
          style={{ background: accents[a].fill }}
        >
          <RadioGroup.Indicator>
            <Check size={12} strokeWidth={2.5} className="text-white" />
          </RadioGroup.Indicator>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
