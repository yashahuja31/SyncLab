import {
  LANGUAGE_FILENAMES,
  LANGUAGE_LABELS,
  LANGUAGES,
  STARTER_TEMPLATES,
  type Language,
} from '@synclab/shared';
import { useId, useState } from 'react';
import { COMPILED_LANGUAGES, greeting } from './greeting';
import { TabList } from './TabList';

/**
 * The real starter programs of the ten languages, with what each prints for a name the visitor
 * types. Nothing runs here; in a room the same program runs in the sandbox.
 */
export function LanguageExplorer() {
  const [language, setLanguage] = useState<Language>('python');
  const [name, setName] = useState('');
  const id = useId();
  const lines = STARTER_TEMPLATES[language].trimEnd().split('\n');
  const output = greeting(language, name);

  return (
    <div className="flex flex-col gap-4">
      <TabList
        label="Language"
        idPrefix={`${id}-lang`}
        value={language}
        onChange={setLanguage}
        tabs={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
      />
      <div
        id={`${id}-lang-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-lang-tab-${language}`}
        className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      >
        <figure className="flex min-w-0 flex-col overflow-hidden rounded-md border border-separator bg-surface shadow-1">
          <figcaption className="flex items-center justify-between gap-3 border-b border-separator px-4 py-2">
            <span className="font-mono text-xs text-fg">{LANGUAGE_FILENAMES[language]}</span>
            <span className="text-xs text-fg-secondary">
              {COMPILED_LANGUAGES.has(language)
                ? 'Compiled in its own container, then run'
                : 'Runs directly in the sandbox'}
            </span>
          </figcaption>
          {/* Re-keyed per language so the lines animate in again when the language changes. */}
          <pre
            key={language}
            className="h-80 overflow-auto p-4 font-mono text-[13px] leading-relaxed text-fg [font-variant-ligatures:none]"
          >
            <code>
              {lines.map((line, i) => (
                <span
                  key={i}
                  className="code-line block whitespace-pre"
                  style={{ animationDelay: `${String(Math.min(i, 20) * 18)}ms` }}
                >
                  {line || ' '}
                </span>
              ))}
            </code>
          </pre>
        </figure>

        <div className="flex flex-col gap-4 rounded-md border border-separator bg-surface p-4 shadow-1">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-input`} className="text-xs font-medium text-fg">
              Input
            </label>
            <input
              id={`${id}-input`}
              value={name}
              maxLength={60}
              placeholder="Type a name"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value);
              }}
              className="h-9 rounded-sm border border-border-strong bg-canvas px-3 font-mono text-sm text-fg outline-none placeholder:text-fg-secondary focus:border-accent-text"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-fg">Output</span>
            <output
              htmlFor={`${id}-input`}
              aria-live="polite"
              className="block rounded-sm bg-fill px-3 py-2 font-mono text-sm text-fg"
            >
              <span key={output} className="fade-swap block">
                {output}
              </span>
            </output>
          </div>
          <p className="text-xs text-fg-secondary">
            Every room starts from one of these programs. It reads one line and greets it; this
            preview shows what it prints. In a room, Run sends the program to the sandbox and the
            output appears for everyone.
          </p>
        </div>
      </div>
    </div>
  );
}
