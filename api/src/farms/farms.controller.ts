import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { DB, Database } from '../db/db.module';
import { farms } from '../db/schema';
import { CreateFarmDto } from './farms.dto';

@Controller('farms')
@Roles('FARMER')
export class FarmsController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateFarmDto) {
    return this.db.transaction(async (tx) => {
      const [farm] = await tx
        .insert(farms)
        .values({ ...dto, ownerId: user.id })
        .returning();
      await this.audit.record({ actorId: user.id, action: 'farm.created', entityType: 'farm', entityId: farm.id }, tx);
      return farm;
    });
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.db.select().from(farms).where(eq(farms.ownerId, user.id)).orderBy(desc(farms.createdAt));
  }
}
