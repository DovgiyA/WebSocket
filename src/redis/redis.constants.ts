export const REDIS_CLIENT = 'REDIS_CLIENT';
export const REDIS_SUB_CLIENT = 'REDIS_SUB_CLIENT';

export const HISTORY_TTL_SECONDS = 10 * 60;
export const HISTORY_MAX_LENGTH = 100;
export const DEFAULT_EVENT_LIMIT = 50;

export function eventsKey(room: string): string {
  return `room:${room}:events`;
}

export function usersKey(room: string): string {
  return `room:${room}:users`;
}

export function socketsKey(room: string, username: string): string {
  return `room:${room}:sockets:${username}`;
}

export function userKey(username: string): string {
  return `user:${username}`;
}

export function roomsSetKey(): string {
  return 'rooms';
}

export function roomMetaKey(room: string): string {
  return `room:${room}:meta`;
}

export function ownedRoomsKey(username: string): string {
  return `user:${username}:rooms`;
}
