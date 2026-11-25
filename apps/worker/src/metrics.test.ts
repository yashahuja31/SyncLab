import { describe, expect, it } from 'vitest';
import { WorkerMetrics } from './metrics.js';

describe('worker metrics', () => {
  it('counts outcomes by language and status and records program run time', async () => {
    const m = new WorkerMetrics();
    const base = { exitCode: 0, stdout: '', stderr: '', truncated: false, message: null };
    m.record('python', { ...base, status: 'success', durationMs: 120 });
    m.record('python', { ...base, status: 'time_limit', durationMs: 10_000 });
    m.record('cpp', { ...base, status: 'compile_error', durationMs: null });
    m.reaped.inc(2);
    const text = await m.registry.metrics();
    expect(text).toContain('synclab_executions_total{language="python",status="success"} 1');
    expect(text).toContain('synclab_executions_total{language="python",status="time_limit"} 1');
    expect(text).toContain('synclab_executions_total{language="cpp",status="compile_error"} 1');
    expect(text).toContain('synclab_execution_duration_seconds_count{language="python"} 2');
    expect(text).not.toContain('synclab_execution_duration_seconds_count{language="cpp"}');
    expect(text).toContain('synclab_sandbox_containers_reaped_total 2');
  });

  it('serves /metrics over HTTP, and nothing else', async () => {
    const m = new WorkerMetrics();
    expect(m.listen(0)).toBeNull();
    const server = m.listen(19465);
    try {
      const ok = await fetch('http://127.0.0.1:19465/metrics');
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain('synclab_executions_active');
      expect((await fetch('http://127.0.0.1:19465/')).status).toBe(404);
    } finally {
      server?.close();
    }
  });
});
