import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { prisma } from '@revn/db';
import { pendingMigrations } from './pending-migrations';
import { Public } from '../modules/identity-tenant/auth/decorators/public.decorator';

@ApiTags('health')
@Controller('health')
@Public()
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Liveness check — process is up.' })
  liveness() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Readiness check — the database is reachable and its schema is current.',
  })
  async readiness() {
    const unavailable = (message: string) =>
      new HttpException({ error: 'service_unavailable', message }, HttpStatus.SERVICE_UNAVAILABLE);

    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      throw unavailable('Database is unreachable.');
    }
    // A database that has never been migrated has no history table to read.
    const pending = await pendingMigrations().catch(() => null);
    if (!pending || pending.length > 0) {
      throw unavailable('Database migrations have not finished.');
    }
    return { status: 'ok', database: 'up', timestamp: new Date().toISOString() };
  }
}
