import { Eye, EyeOff } from 'lucide-react';
import {
  forwardRef,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { cx } from '../../lib/cx';

const control = cx(
  'w-full rounded-sm border bg-surface text-fg placeholder:text-fg-tertiary',
  'transition-[border-color,box-shadow] duration-(--dur-fast) ease-standard',
  'focus:outline-none focus-visible:outline-none focus:border-accent-text focus:shadow-[0_0_0_3px_var(--accent-soft)]',
  'disabled:opacity-50',
);

const borderFor = (invalid: boolean) =>
  invalid
    ? 'border-danger focus:border-danger focus:shadow-[0_0_0_3px_var(--danger-soft)]'
    : 'border-border-strong';

type FieldProps = {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  /** Visually hide the label (it remains available to assistive technology). */
  hideLabel?: boolean;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
  trailingLabel?: ReactNode;
};

/** Label + control + hint/error, wired with ids and aria attributes. */
export function Field({
  label,
  hint,
  error,
  hideLabel = false,
  children,
  trailingLabel,
}: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  // The error replaces the hint visually, so only reference the element that is rendered.
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <div className={cx('flex items-baseline justify-between', hideLabel && 'sr-only')}>
        <label htmlFor={id} className="text-xs font-medium text-fg">
          {label}
        </label>
        {trailingLabel}
      </div>
      {children({ id, describedBy, invalid: !!error })}
      {error ? (
        <p id={errorId} className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-fg-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
  leading?: ReactNode;
  inputSize?: 'md' | 'lg';
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid = false, leading, inputSize = 'md', className, ...rest },
  ref,
) {
  const sizing = inputSize === 'lg' ? 'h-10 text-base' : 'h-8 text-sm';
  if (!leading) {
    return (
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cx(control, borderFor(invalid), sizing, 'px-3', className)}
        {...rest}
      />
    );
  }
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-fg-tertiary">
        {leading}
      </span>
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cx(control, borderFor(invalid), sizing, 'pl-8 pr-3', className)}
        {...rest}
      />
    </div>
  );
});

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type'>>(
  function PasswordInput({ invalid = false, inputSize = 'md', className, ...rest }, ref) {
    const [visible, setVisible] = useState(false);
    const sizing = inputSize === 'lg' ? 'h-10 text-base' : 'h-8 text-sm';
    return (
      <div className="relative">
        <input
          ref={ref}
          type={visible ? 'text' : 'password'}
          aria-invalid={invalid || undefined}
          className={cx(control, borderFor(invalid), sizing, 'pl-3 pr-10', className)}
          {...rest}
        />
        <button
          type="button"
          onClick={() => {
            setVisible((v) => !v);
          }}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute inset-y-1 right-1 flex w-8 items-center justify-center rounded-xs text-fg-tertiary hover:bg-fill hover:text-fg"
        >
          {visible ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
        </button>
      </div>
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(function Textarea({ invalid = false, className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx(control, borderFor(invalid), 'min-h-20 px-3 py-2 text-sm', className)}
      {...rest}
    />
  );
});
