import { z } from 'zod';

export const usernameSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{2,24}$/, 'Invalid username');

export const passwordSchema = z
  .string()
  .min(6, 'Password must be at least 6 characters')
  .max(72, 'Password must be at most 72 characters');

/** Login allows the seeded admin password (`admin`, 5 chars). */
export const passwordLoginSchema = z
  .string()
  .min(1, 'Password is required')
  .max(72, 'Password must be at most 72 characters');

export const roleSchema = z.enum(['user', 'admin']);

export const roomSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,32}$/, 'Invalid room id');

export const kindSchema = z.enum(['message', 'task', 'notification']);

export const messageSchema = z.string().min(1).max(500);

export const limitSchema = z.coerce.number().int().min(1).max(100).default(50);

export const roomEventSchema = z.object({
  id: z.string().uuid(),
  room: roomSchema,
  author: usernameSchema,
  kind: kindSchema,
  message: messageSchema,
  timestamp: z.string().datetime(),
});

export type RoomEvent = z.infer<typeof roomEventSchema>;
export type EventKind = z.infer<typeof kindSchema>;
export type UserRole = z.infer<typeof roleSchema>;

export const authCredentialsSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

export const authLoginSchema = z.object({
  username: usernameSchema,
  password: passwordLoginSchema,
});

export const createRoomSchema = z.object({
  id: roomSchema,
});

export const roomMetaSchema = z.object({
  id: roomSchema,
  createdBy: usernameSchema,
  createdAt: z.string().datetime(),
});

export type RoomMeta = z.infer<typeof roomMetaSchema>;

export type RoomSummary = RoomMeta & { onlineCount: number };

export const roomJoinSchema = z.object({
  room: roomSchema,
});

export const roomLeaveSchema = z.object({
  room: roomSchema.optional(),
});

export const eventNewSchema = z.object({
  room: roomSchema,
  kind: kindSchema,
  message: messageSchema,
});

export const eventListSchema = z.object({
  room: roomSchema,
  limit: limitSchema.optional(),
});

export const userListSchema = z.object({
  room: roomSchema,
});

export type AckOk<T> = { ok: true; data: T };
export type AckErr = { ok: false; error: string };
export type Ack<T> = AckOk<T> | AckErr;

export function ok<T>(data: T): AckOk<T> {
  return { ok: true, data };
}

export function fail(error: string): AckErr {
  return { ok: false, error };
}

export function zodErrorMessage(error: z.ZodError): string {
  return error.errors.map((e) => e.message).join('; ');
}

export const MAX_ROOMS_PER_USER = 5;
export const RESERVED_ADMIN_USERNAME = 'admin';
