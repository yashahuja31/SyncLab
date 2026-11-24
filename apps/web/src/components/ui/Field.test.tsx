import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Field, Input, PasswordInput, Textarea } from './Field';

afterEach(cleanup);

function renderField(props: { hint?: string; error?: string; hideLabel?: boolean }) {
  return render(
    <Field label="Email" {...props}>
      {({ id, describedBy, invalid }) => (
        <Input id={id} aria-describedby={describedBy} invalid={invalid} />
      )}
    </Field>,
  );
}

describe('Field', () => {
  it('associates the label with the control via htmlFor/id', () => {
    renderField({});
    const input = screen.getByLabelText('Email');
    expect(input.tagName).toBe('INPUT');
    const label = screen.getByText('Email');
    expect(label.getAttribute('for')).toBe(input.id);
    expect(input.id).not.toBe('');
  });

  it('has no aria-describedby or aria-invalid without hint or error', () => {
    renderField({});
    const input = screen.getByLabelText('Email');
    expect(input.hasAttribute('aria-describedby')).toBe(false);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('points aria-describedby at the hint', () => {
    renderField({ hint: 'We never share it' });
    const input = screen.getByLabelText('Email');
    const hint = screen.getByText('We never share it');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
    expect(hint.getAttribute('role')).toBeNull();
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('shows the error as an alert, marks the control invalid and describes it by the error', () => {
    renderField({ hint: 'We never share it', error: 'Email is taken' });
    const input = screen.getByLabelText('Email');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Email is taken');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const ids = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(ids[0]).toBe(alert.id);
    // The error replaces the hint visually.
    expect(screen.queryByText('We never share it')).toBeNull();
  });

  it('does not reference the hint id in aria-describedby when the error replaces the hint', () => {
    // BUG (Field.tsx:46-47): describedBy includes `${id}-hint` whenever `hint` is set, but the
    // hint <p> is only rendered when there is no error, leaving a dangling IDREF.
    renderField({ hint: 'We never share it', error: 'Email is taken' });
    const input = screen.getByLabelText('Email');
    const ids = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    for (const id of ids) {
      expect(
        document.getElementById(id),
        `aria-describedby references missing #${id}`,
      ).not.toBeNull();
    }
  });

  it('gives each field unique ids', () => {
    render(
      <>
        <Field label="One">{({ id }) => <Input id={id} />}</Field>
        <Field label="Two">{({ id }) => <Input id={id} />}</Field>
      </>,
    );
    expect(screen.getByLabelText('One').id).not.toBe(screen.getByLabelText('Two').id);
  });

  it('keeps a hidden label accessible', () => {
    renderField({ hideLabel: true });
    const input = screen.getByLabelText('Email');
    expect(input.tagName).toBe('INPUT');
    expect(screen.getByText('Email').parentElement?.className).toContain('sr-only');
  });
});

describe('Input', () => {
  it('forwards its ref and native props, with or without a leading icon', () => {
    const ref = createRef<HTMLInputElement>();
    const { rerender } = render(<Input ref={ref} placeholder="Search" name="q" />);
    expect(ref.current?.getAttribute('name')).toBe('q');
    rerender(<Input ref={ref} placeholder="Search" leading={<span>icon</span>} invalid />);
    expect(ref.current).toBe(screen.getByPlaceholderText('Search'));
    expect(ref.current?.getAttribute('aria-invalid')).toBe('true');
  });
});

describe('Textarea', () => {
  it('marks itself invalid only when asked', () => {
    const { rerender } = render(<Textarea aria-label="Notes" />);
    expect(screen.getByLabelText('Notes').hasAttribute('aria-invalid')).toBe(false);
    rerender(<Textarea aria-label="Notes" invalid />);
    expect(screen.getByLabelText('Notes').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('PasswordInput', () => {
  it('toggles visibility with an accessible, pressed-state button', () => {
    render(<PasswordInput aria-label="Password" defaultValue="hunter2" />);
    const input = screen.getByLabelText<HTMLInputElement>('Password');
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(input.value).toBe('hunter2');
    const hide = screen.getByRole('button', { name: 'Hide password' });
    expect(hide.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(hide);
    expect(input.type).toBe('password');
    expect(screen.getByRole('button', { name: 'Show password' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('does not submit the surrounding form when toggled', () => {
    let submitted = 0;
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitted++;
        }}
      >
        <PasswordInput aria-label="Password" />
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(submitted).toBe(0);
  });

  it('marks itself invalid', () => {
    render(<PasswordInput aria-label="Password" invalid />);
    expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true');
  });
});
