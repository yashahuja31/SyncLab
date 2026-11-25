import type {
  ChangePasswordRequest,
  CreateRoomRequest,
  DeleteAccountRequest,
  InvitePreview,
  InviteResponse,
  Me,
  Member,
  Preferences,
  RoomDetail,
  RoomSummary,
  UpdatePreferencesRequest,
  UpdateProfileRequest,
} from '@synclab/shared';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './auth-store';
import { api, ApiError } from './client';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) =>
        !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});

export const keys = {
  rooms: ['rooms'] as const,
  room: (id: string) => ['rooms', id] as const,
  members: (id: string) => ['rooms', id, 'members'] as const,
  executions: (id: string) => ['rooms', id, 'executions'] as const,
  invite: (code: string) => ['invite', code] as const,
  preferences: ['me', 'preferences'] as const,
};

export const useRooms = () =>
  useQuery({ queryKey: keys.rooms, queryFn: () => api<RoomSummary[]>('/api/rooms') });

export const useRoom = (id: string) =>
  useQuery({ queryKey: keys.room(id), queryFn: () => api<RoomDetail>(`/api/rooms/${id}`) });

export const useMembers = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.members(id),
    queryFn: () => api<Member[]>(`/api/rooms/${id}/members`),
    enabled,
  });

export const useInvitePreview = (code: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.invite(code),
    queryFn: () => api<InvitePreview>(`/api/invites/${encodeURIComponent(code)}`),
    enabled,
  });

export const usePreferences = (enabled: boolean) =>
  useQuery({
    queryKey: keys.preferences,
    queryFn: () => api<Preferences>('/api/me/preferences'),
    enabled,
  });

export function useCreateRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoomRequest) =>
      api<RoomDetail>('/api/rooms', { method: 'POST', body: input }),
    onSuccess: (room) => {
      qc.setQueryData(keys.room(room.id), room);
      void qc.invalidateQueries({ queryKey: keys.rooms });
    },
  });
}

export function useJoinRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ roomId, inviteCode }: { roomId: string; inviteCode: string }) =>
      api<RoomDetail>(`/api/rooms/${roomId}/join`, { method: 'POST', body: { inviteCode } }),
    onSuccess: (room) => {
      qc.setQueryData(keys.room(room.id), room);
      void qc.invalidateQueries({ queryKey: keys.rooms });
    },
  });
}

export function useRenameRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api<RoomDetail>(`/api/rooms/${id}`, { method: 'PATCH', body: { name } }),
    onSuccess: (room) => {
      qc.setQueryData(keys.room(room.id), room);
      void qc.invalidateQueries({ queryKey: keys.rooms });
    },
  });
}

function useRoomListMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.rooms }),
  });
}

export const useDeleteRoom = () =>
  useRoomListMutation((id: string) => api<undefined>(`/api/rooms/${id}`, { method: 'DELETE' }));

export const useLeaveRoom = () =>
  useRoomListMutation((id: string) => api<undefined>(`/api/rooms/${id}/leave`, { method: 'POST' }));

export function useRegenerateInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<InviteResponse>(`/api/rooms/${id}/invite/regenerate`, { method: 'POST' }),
    onSuccess: (_res, id) => qc.invalidateQueries({ queryKey: keys.room(id) }),
  });
}

export function useUpdateProfile() {
  return useMutation({
    mutationFn: (input: UpdateProfileRequest) =>
      api<Me>('/api/me', { method: 'PATCH', body: input }),
    onSuccess: (me) => {
      useAuth.getState().setUser(me);
      void queryClient.invalidateQueries({ queryKey: keys.rooms });
    },
  });
}

export function useUpdatePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdatePreferencesRequest) =>
      api<Preferences>('/api/me/preferences', { method: 'PATCH', body: input }),
    onSuccess: (prefs) => {
      qc.setQueryData(keys.preferences, prefs);
    },
  });
}

export const useChangePassword = () =>
  useMutation({
    mutationFn: (input: ChangePasswordRequest) =>
      api<undefined>('/api/me/password', { method: 'POST', body: input }),
  });

export const useDeleteAccount = () =>
  useMutation({
    mutationFn: (input: DeleteAccountRequest) =>
      api<{ transferred: number; deleted: number }>('/api/me', { method: 'DELETE', body: input }),
  });

export function useUpdateMemberRole(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: 'editor' | 'viewer' }) =>
      api<Member>(`/api/rooms/${roomId}/members/${userId}`, { method: 'PATCH', body: { role } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.members(roomId) }),
  });
}

export function useRemoveMember(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api<undefined>(`/api/rooms/${roomId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.members(roomId) }),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<InviteResponse>(`/api/rooms/${id}/invite`, { method: 'DELETE' }),
    onSuccess: (_res, id) => qc.invalidateQueries({ queryKey: keys.room(id) }),
  });
}
