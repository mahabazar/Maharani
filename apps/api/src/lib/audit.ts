import type { Env } from '../types.ts';
import { nowSeconds, uuid } from '../http.ts';

export interface AuditInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEYS = /password|token|secret|hash|cookie|authorization/iu;

/** Strip anything that looks like a credential before persisting metadata. */
function sanitize(metadata: Record<string, unknown> | undefined): string {
  if (!metadata) return '{}';
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEYS.test(key)) continue;
    if (typeof value === 'string' && value.length > 240) clean[key] = value.slice(0, 240);
    else if (value !== null && typeof value === 'object') clean[key] = '[object]';
    else clean[key] = value;
  }
  return JSON.stringify(clean);
}

/** Audit writes must never break the primary operation. */
export async function writeAuditLog(env: Env, input: AuditInput): Promise<void> {
  try {
    await env.DB.prepare(`INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(uuid(), input.actorUserId, input.action, input.entityType, input.entityId ?? null, sanitize(input.metadata), nowSeconds())
      .run();
  } catch {
    // Swallow: auditing is observability, not a transaction participant.
  }
}
