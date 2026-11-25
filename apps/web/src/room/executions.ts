import type { ExecuteRequest, ExecuteResponse, Execution } from '@synclab/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../api/client';
import { keys } from '../api/queries';
import type { RoomConnection } from './room-connection';

/** Runs kept in the console's history list (the server keeps the same number). */
export const HISTORY_SIZE = 20;

/** Insert or replace a run, newest first. Pushed updates can arrive out of order. */
export function upsertExecution(list: Execution[] | undefined, run: Execution): Execution[] {
  const rest = (list ?? []).filter((r) => r.jobId !== run.jobId);
  const previous = (list ?? []).find((r) => r.jobId === run.jobId);
  // Never let a late "running" overwrite a final result.
  if (previous && isFinal(previous) && !isFinal(run)) return list ?? [];
  return [run, ...rest]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, HISTORY_SIZE);
}

export function isFinal(run: Execution): boolean {
  return run.status !== 'queued' && run.status !== 'running';
}

export const useExecutions = (roomId: string) =>
  useQuery({
    queryKey: keys.executions(roomId),
    queryFn: () => api<Execution[]>(`/api/rooms/${roomId}/executions`),
  });

/** Apply `execution` events from the room's event channel to the cached history. */
export function useExecutionEvents(conn: RoomConnection, roomId: string): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      conn.onEvent((event) => {
        if (event.type === 'execution') applyExecution(qc, roomId, event.execution);
        // (Re)connected: results may have been missed while the event channel was down.
        else if (event.type === 'hello')
          void qc.invalidateQueries({ queryKey: keys.executions(roomId) });
      }),
    [conn, qc, roomId],
  );
}

export function applyExecution(qc: QueryClient, roomId: string, run: Execution): void {
  qc.setQueryData<Execution[]>(keys.executions(roomId), (list) => upsertExecution(list, run));
}

export function useRunCode(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ExecuteRequest) =>
      api<ExecuteResponse>(`/api/rooms/${roomId}/execute`, { method: 'POST', body }),
    onSuccess: () => {
      // The queued event normally arrives first; this covers a missed event channel.
      void qc.invalidateQueries({ queryKey: keys.executions(roomId) });
    },
  });
}
