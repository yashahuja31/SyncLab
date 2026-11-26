import { LANGUAGES, STARTER_TEMPLATES } from '@synclab/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import bench from '../../../../../bench/results.json';
import { Faq } from './Faq';
import { greeting } from './greeting';
import { LanguageExplorer } from './LanguageExplorer';
import { Numbers } from './Numbers';
import { ProductTour } from './ProductTour';
import { Reveal } from './Reveal';
import { Sketchpad } from './Sketchpad';

afterEach(cleanup);

describe('greeting', () => {
  it('matches what the starter programs print', () => {
    for (const language of LANGUAGES) {
      expect(greeting(language, '')).toBe('Hello, world!');
      expect(greeting(language, 'Ada')).toBe('Hello, Ada!');
    }
    // C and C++ read the line as typed; the others trim it.
    expect(greeting('python', '  Ada  ')).toBe('Hello, Ada!');
    expect(greeting('cpp', '  Ada')).toBe('Hello,   Ada!');
    expect(greeting('java', '   ')).toBe('Hello, world!');
    expect(greeting('c', '   ')).toBe('Hello,    !');
  });
});

describe('LanguageExplorer', () => {
  it('shows the real starter program of the chosen language and how it runs', () => {
    render(<LanguageExplorer />);
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('main.py')).toBeTruthy();
    expect(within(panel).getByText('Runs directly in the sandbox')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Java' }));
    expect(screen.getByRole('tab', { name: 'Java' }).getAttribute('aria-selected')).toBe('true');
    expect(within(panel).getByText('Main.java')).toBeTruthy();
    expect(within(panel).getByText('Compiled in its own container, then run')).toBeTruthy();
    const shown = [...panel.querySelectorAll('.code-line')].map((l) => l.textContent.trimEnd());
    expect(shown).toEqual(STARTER_TEMPLATES.java.trimEnd().split('\n'));
  });

  it('shows what the program prints for the typed name', () => {
    render(<LanguageExplorer />);
    expect(screen.getByRole('status').textContent).toBe('Hello, world!');
    fireEvent.change(screen.getByLabelText('Input'), { target: { value: ' Grace ' } });
    expect(screen.getByRole('status').textContent).toBe('Hello, Grace!');
  });

  it('moves between languages with the arrow keys, Home and End, wrapping around', () => {
    render(<LanguageExplorer />);
    const selected = () =>
      screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')
        ?.textContent;
    const python = screen.getByRole('tab', { name: 'Python' });
    fireEvent.keyDown(python, { key: 'ArrowRight' });
    expect(selected()).toBe('JavaScript');
    expect(document.activeElement?.textContent).toBe('JavaScript');
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    expect(selected()).toBe('PHP');
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' });
    expect(selected()).toBe('Python');
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' });
    expect(selected()).toBe('PHP');
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(selected()).toBe('Python');
    // Only the selected tab is in the tab order.
    expect(screen.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toHaveLength(1);
  });
});

describe('ProductTour', () => {
  it('switches to another real screen with its description', () => {
    render(<ProductTour />);
    expect(screen.getByRole('heading', { name: 'Every run, for the whole room' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Members and roles' }));
    expect(screen.getByRole('heading', { name: 'Owners decide who edits' })).toBeTruthy();
    const img = screen.getByAltText(/members dialog/);
    expect(img.getAttribute('src')).toBe('/screenshots/tour-members-light.png');
  });
});

describe('Sketchpad', () => {
  beforeAll(() => {
    // jsdom has no pointer capture.
    Element.prototype.setPointerCapture = () => undefined;
  });

  const drag = (from: [number, number], to: [number, number]) => {
    const board = screen.getByRole('img', { name: /Sketch board/ });
    fireEvent.pointerDown(board, { button: 0, pointerId: 1, clientX: from[0], clientY: from[1] });
    fireEvent.pointerMove(board, { pointerId: 1, clientX: to[0], clientY: to[1] });
    fireEvent.pointerUp(board, { pointerId: 1, clientX: to[0], clientY: to[1] });
    return board;
  };

  it('draws the chosen shape by dragging, and undoes and clears', () => {
    render(<Sketchpad />);
    const board = drag([10, 10], [80, 60]);
    expect(board.querySelector('rect')?.getAttribute('width')).toBe('70');
    fireEvent.click(screen.getByRole('button', { name: 'Ellipse' }));
    expect(screen.getByRole('button', { name: 'Ellipse' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    drag([100, 100], [140, 120]);
    fireEvent.click(screen.getByRole('button', { name: 'Arrow' }));
    drag([0, 0], [50, 50]);
    expect(board.querySelector('ellipse')).toBeTruthy();
    expect(board.querySelector('line')?.getAttribute('marker-end')).toMatch(/^url\(#/);
    expect(screen.getByText('3 shapes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(board.querySelector('line')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Drag on the board to draw')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', true);
  });

  it('draws freehand lines with the pen, and nothing for a click', () => {
    render(<Sketchpad />);
    const board = drag([5, 5], [6, 6]);
    expect(board.querySelector('rect')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pen' }));
    fireEvent.pointerDown(board, { button: 0, pointerId: 2, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(board, { pointerId: 2, clientX: 10, clientY: 5 });
    fireEvent.pointerMove(board, { pointerId: 2, clientX: 20, clientY: 15 });
    fireEvent.pointerUp(board, { pointerId: 2 });
    expect(board.querySelector('polyline')?.getAttribute('points')).toBe('0,0 10,5 20,15');
  });
});

describe('Numbers', () => {
  it('shows the measured benchmark, not hand-written figures', () => {
    render(<Numbers />);
    expect(screen.getAllByText(bench.editLatencyMs.p50.toFixed(1)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(bench.editLatencyMs.p99.toFixed(1)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(String(bench.setup.clients)).length).toBeGreaterThan(0);
    expect(screen.getByText(/npm run bench:ws/)).toBeTruthy();
    expect(
      screen.getByText(new RegExp(bench.deliveries.expected.toLocaleString('en-US'))),
    ).toBeTruthy();
  });
});

describe('Faq', () => {
  it('lists every language and opens answers on click', () => {
    render(<Faq />);
    const question = screen.getByText('Which languages can a room run?');
    const details = question.closest('details');
    expect(details?.open).toBe(false);
    fireEvent.click(question);
    expect(details?.textContent).toContain('Python, JavaScript, TypeScript, Java');
    expect(details?.textContent).toContain('PHP');
  });
});

describe('Reveal', () => {
  it('shows its content at once where IntersectionObserver is missing', () => {
    render(
      <Reveal>
        <p>Hello</p>
      </Reveal>,
    );
    expect(screen.getByText('Hello').parentElement?.dataset.visible).toBe('true');
  });
});
