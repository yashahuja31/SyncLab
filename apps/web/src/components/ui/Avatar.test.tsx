import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, AvatarStack } from './Avatar';
import { TooltipProvider } from './Tooltip';

afterEach(cleanup);

const users = [
  { id: '1', displayName: 'Ada Lovelace', avatarColor: 0 },
  { id: '2', displayName: 'Grace Hopper', avatarColor: 1 },
  { id: '3', displayName: 'Alan Turing', avatarColor: 2 },
  { id: '4', displayName: 'Edsger Dijkstra', avatarColor: 3 },
  { id: '5', displayName: 'Barbara Liskov', avatarColor: 4 },
  { id: '6', displayName: 'Donald Knuth', avatarColor: 5 },
];

describe('Avatar', () => {
  it('is an image named after the user and shows initials', () => {
    render(<Avatar user={{ displayName: 'Ada Lovelace', avatarColor: 2 }} />);
    const img = screen.getByRole('img', { name: 'Ada Lovelace' });
    expect(img.textContent).toBe('AL');
  });

  it('uses the presence color for the background and wraps out-of-range colors', () => {
    const { container } = render(<Avatar user={{ displayName: 'Grace', avatarColor: 11 }} />);
    const disc = container.querySelector<HTMLElement>('[aria-hidden="true"]');
    expect(disc?.style.background).toBe('var(--presence-3)');
    expect(disc?.textContent).toBe('G');
  });

  it('sizes itself from the size prop', () => {
    render(<Avatar user={{ displayName: 'Alan Turing', avatarColor: 0 }} size={40} />);
    const img = screen.getByRole('img', { name: 'Alan Turing' });
    expect(img.style.width).toBe('40px');
    expect(img.style.height).toBe('40px');
  });

  it.each([
    [undefined, 0],
    [true, 1],
    [false, 1],
  ])('online=%s renders %i status dot(s)', (online, dots) => {
    const { container } = render(
      <Avatar
        user={{ displayName: 'Ada', avatarColor: 0 }}
        {...(online === undefined ? {} : { online })}
      />,
    );
    const found = container.querySelectorAll('.rounded-full.ring-2');
    expect(found).toHaveLength(dots);
    if (online !== undefined) {
      expect(found[0]?.className).toContain(online ? 'bg-success' : 'bg-fg-tertiary');
    }
  });
});

describe('AvatarStack', () => {
  const renderStack = (props: Parameters<typeof AvatarStack>[0]) =>
    render(
      <TooltipProvider>
        <AvatarStack {...props} />
      </TooltipProvider>,
    );

  it('shows at most `max` avatars and a +N overflow', () => {
    renderStack({ users, max: 4 });
    expect(screen.getAllByRole('img')).toHaveLength(4);
    expect(screen.getByText('+2')).not.toBeNull();
    expect(screen.getByLabelText('6 members')).not.toBeNull();
    // Order is preserved (owner first).
    expect(screen.getAllByRole('img')[0]?.getAttribute('aria-label')).toBe('Ada Lovelace');
  });

  it('shows no overflow when everyone fits', () => {
    const { container } = renderStack({ users: users.slice(0, 3), max: 4 });
    expect(screen.getAllByRole('img')).toHaveLength(3);
    expect(container.textContent).not.toMatch(/\+\d/);
    expect(screen.getByLabelText('3 members')).not.toBeNull();
  });

  it('counts overflow from `total` when only some members are loaded', () => {
    renderStack({ users: users.slice(0, 2), max: 4, total: 10 });
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByText('+8')).not.toBeNull();
    expect(screen.getByLabelText('10 members')).not.toBeNull();
  });

  it('makes each avatar keyboard focusable for its tooltip', () => {
    renderStack({ users: users.slice(0, 2) });
    for (const img of screen.getAllByRole('img')) {
      expect(img.parentElement?.getAttribute('tabindex')).toBe('0');
    }
  });
});
