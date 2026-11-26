import { useId, useState } from 'react';
import { TabList } from './TabList';

type Stop = 'console-history' | 'workspace-viewer' | 'members' | 'command-palette';

/** Real captures of the running app (scripts/capture-screenshots.ts writes them). */
const STOPS: { value: Stop; label: string; title: string; text: string; alt: string }[] = [
  {
    value: 'console-history',
    label: 'Run history',
    title: 'Every run, for the whole room',
    text: 'The console keeps the room’s recent runs: who ran what, which file, how it ended and how long it took. Pick an older run to see its output again.',
    alt: 'The console with its run history open, listing a successful run and a run stopped at the time limit',
  },
  {
    value: 'workspace-viewer',
    label: 'Viewers',
    title: 'Watch without touching',
    text: 'Viewers see every keystroke, drawing and run as it happens. The server refuses their edits, so a read-only seat really is read-only.',
    alt: 'A room opened by a viewer, with a banner explaining they can follow along but not edit',
  },
  {
    value: 'members',
    label: 'Members and roles',
    title: 'Owners decide who edits',
    text: 'Anyone with the invite link can join. Owners make people editors or viewers, or remove them, and the change reaches their open tabs at once.',
    alt: 'The members dialog listing an owner, an editor and a viewer, each with a role menu',
  },
  {
    value: 'command-palette',
    label: 'Command palette',
    title: 'Everything from the keyboard',
    text: 'Press Ctrl+K (⌘K on a Mac) to jump to a room, create one, switch the theme or open the shortcuts.',
    alt: 'The command palette open over the rooms list, filtering rooms as the user types',
  },
];

/** A tour of a few screens beyond the hero image, one real capture per tab. */
export function ProductTour() {
  const [stop, setStop] = useState<Stop>('console-history');
  const id = useId();
  const current = STOPS.find((s) => s.value === stop) ?? STOPS[0];
  if (!current) return null;
  return (
    <div className="flex flex-col gap-5">
      <TabList
        label="Screens"
        idPrefix={`${id}-tour`}
        value={stop}
        onChange={setStop}
        tabs={STOPS.map((s) => ({ value: s.value, label: s.label }))}
      />
      <div
        id={`${id}-tour-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-tour-tab-${stop}`}
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
      >
        <div key={`${stop}-text`} className="fade-swap flex flex-col gap-2 lg:pt-4">
          <h3 className="text-base font-semibold text-fg">{current.title}</h3>
          <p className="text-sm text-fg-secondary">{current.text}</p>
        </div>
        <div
          key={`${stop}-image`}
          className="fade-swap overflow-hidden rounded-md border border-separator bg-surface shadow-2"
        >
          <img
            src={`/screenshots/tour-${stop}-light.png`}
            alt={current.alt}
            width={1440}
            height={900}
            loading="lazy"
            className="block h-auto w-full dark:hidden"
          />
          <img
            src={`/screenshots/tour-${stop}-dark.png`}
            alt=""
            width={1440}
            height={900}
            loading="lazy"
            className="hidden h-auto w-full dark:block"
          />
        </div>
      </div>
    </div>
  );
}
