import bench from '../../../../../bench/results.json';
import { prefersReducedMotion, useInView } from './in-view';

/**
 * Figures from the last `npm run bench:ws` run (bench/results.json), imported at build time so the
 * page can only ever show measured numbers.
 */
const run = {
  date: new Date(bench.date),
  clients: bench.setup.clients,
  edits: bench.setup.edits,
  cpu: bench.machine.cpu,
  p50: bench.editLatencyMs.p50,
  p99: bench.editLatencyMs.p99,
  join: bench.joinMs.p50,
  delivered: bench.deliveries.delivered,
  expected: bench.deliveries.expected,
};

const COUNT_MS = 900;

/** A number that counts up from zero the first time it scrolls into view. */
function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const final = value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const ref = useInView<HTMLSpanElement>((el) => {
    if (prefersReducedMotion()) return;
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / COUNT_MS);
      const eased = 1 - (1 - t) ** 3;
      el.textContent = (value * eased).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return (
    <>
      <span ref={ref} aria-hidden="true" className="tabular-nums">
        {final}
      </span>
      <span className="sr-only">{final}</span>
    </>
  );
}

const STATS: { value: number; decimals?: number; unit: string; label: string }[] = [
  {
    value: run.p50,
    decimals: 1,
    unit: 'ms',
    label: 'Typical time for an edit to reach everyone in the room (median)',
  },
  { value: run.p99, decimals: 1, unit: 'ms', label: 'Slowest 1 in 100 edits' },
  { value: run.join, unit: 'ms', label: 'To join a room and load its whole document (median)' },
  {
    value: run.clients,
    unit: 'clients',
    label: 'Connected to the same room at once during the test',
  },
];

export function Numbers() {
  const lost = run.expected - run.delivered;
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4">
        {STATS.map((s) => (
          <div key={s.label} className="flex flex-col gap-1 border-t border-separator pt-4">
            <dt className="order-2 text-sm text-fg-secondary">{s.label}</dt>
            <dd className="order-1 flex items-baseline gap-1.5 text-fg">
              <span className="text-3xl font-semibold">
                <CountUp value={s.value} decimals={s.decimals ?? 0} />
              </span>
              <span className="text-sm text-fg-secondary">{s.unit}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="max-w-3xl text-xs text-fg-secondary">
        Measured on{' '}
        {run.date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}{' '}
        with <code className="font-mono">npm run bench:ws</code>: {run.clients} connections in one
        room through the reverse proxy, {run.edits} edits from random clients,{' '}
        {run.delivered.toLocaleString('en-US')} of {run.expected.toLocaleString('en-US')} deliveries
        arrived{lost === 0 ? ', none lost' : ''}. The server and the clients ran on one laptop (
        {run.cpu}). Your numbers depend on your server and network; run the benchmark against your
        own install.
      </p>
    </div>
  );
}
