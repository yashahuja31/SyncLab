import type Docker from 'dockerode';
import { SANDBOX_LABEL, SANDBOX_LABEL_VALUE } from './sandbox.js';

/**
 * Remove sandbox containers older than `maxAgeMs`. Normal runs remove their own container; this
 * catches the ones left behind when a worker crashed or was killed mid-run. Age (not ownership)
 * decides, so several workers can share one Docker host safely.
 */
export async function reapOrphans(
  docker: Docker,
  maxAgeMs: number,
  now = Date.now(),
): Promise<number> {
  const containers = await docker.listContainers({
    all: true,
    filters: { label: [`${SANDBOX_LABEL}=${SANDBOX_LABEL_VALUE}`] },
  });
  const stale = containers.filter((c) => now - c.Created * 1000 > maxAgeMs);
  const results = await Promise.allSettled(
    stale.map((c) => docker.getContainer(c.Id).remove({ force: true })),
  );
  return results.filter((r) => r.status === 'fulfilled').length;
}
