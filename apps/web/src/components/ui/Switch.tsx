import { Switch as S } from 'radix-ui';
import { useId } from 'react';

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-sm text-fg">
          {label}
        </label>
        {description && <p className="text-xs text-fg-secondary">{description}</p>}
      </div>
      <S.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className="relative h-[22px] w-[38px] shrink-0 rounded-full bg-fill-strong transition-colors duration-(--dur) ease-standard data-[state=checked]:bg-accent disabled:opacity-45"
      >
        <S.Thumb className="block size-[18px] translate-x-[2px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-(--dur) ease-standard data-[state=checked]:translate-x-[18px]" />
      </S.Root>
    </div>
  );
}
