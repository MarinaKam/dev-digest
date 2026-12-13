import { randomUUID } from 'node:crypto';

export interface Invite {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
}

export function createInvite(email: string, ttlHours = 72): Invite {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes('@')) {
    throw new Error(`Invalid email: ${email}`);
  }
  const now = Date.now();
  return {
    id: randomUUID(),
    email: normalized,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlHours * 3_600_000).toISOString(),
  };
}

export function isExpired(invite: Invite): boolean {
  return Date.now() >= Date.parse(invite.expiresAt);
}
