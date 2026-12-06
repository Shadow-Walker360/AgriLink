import { Inject, Injectable } from '@nestjs/common';
import { DB, Database, Executor } from '../db/db.module';
import { auditLog, statusHistory } from '../db/schema';

export interface AuditEvent {
  actorId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}

@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Pass the open transaction so the audit row commits or rolls back with the change it describes. */
  async record(event: AuditEvent, executor: Executor = this.db): Promise<void> {
    await executor.insert(auditLog).values({
      actorId: event.actorId ?? null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      metadata: event.metadata,
      ip: event.ip,
    });
  }

  async recordTransition(
    entityType: string,
    entityId: string,
    from: string | null,
    to: string,
    actorId: string | null,
    reason: string | undefined,
    executor: Executor = this.db,
  ): Promise<void> {
    await executor.insert(statusHistory).values({ entityType, entityId, fromState: from, toState: to, actorId, reason });
  }
}
