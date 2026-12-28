import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { RoleGuard } from '../../identity-tenant/tenants/guards/role.guard';
import { RequireRole } from '../../identity-tenant/tenants/decorators/require-role.decorator';
import { CurrentUser } from '../../identity-tenant/auth/decorators/current-user.decorator';
import type { JwtPayload } from '../../identity-tenant/auth/jwt-payload.type';

// Account is part of the portfolio, so writes follow "Partnership edit":
// Owner/Admin/Manager. The map and each company are read through the
// Ecosystem graph routes.
const WRITE_ROLES = ['OWNER', 'ADMIN', 'MANAGER'] as const;

@ApiTags('accounts')
@Controller('tenants/:tenantId')
@UseGuards(RoleGuard)
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post('accounts')
  @RequireRole(...WRITE_ROLES)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a company to the ecosystem map.' })
  async create(
    @Param('tenantId') tenantId: string,
    @Body() dto: CreateAccountDto,
    @CurrentUser() claims: JwtPayload,
  ) {
    const account = await this.accountsService.create(tenantId, dto, claims.sub);
    return { account };
  }

  @Get('ecosystem/archived-accounts')
  @RequireRole(...WRITE_ROLES)
  @ApiOperation({ summary: 'List the companies that were taken off the map, to restore one.' })
  async archived(@Param('tenantId') tenantId: string) {
    return { accounts: await this.accountsService.listArchived(tenantId) };
  }

  @Patch('ecosystem/accounts/:accountId')
  @RequireRole(...WRITE_ROLES)
  @ApiOperation({ summary: 'Edit a company, take it off the map, or bring it back.' })
  async update(
    @Param('tenantId') tenantId: string,
    @Param('accountId') accountId: string,
    @Body() dto: UpdateAccountDto,
    @CurrentUser() claims: JwtPayload,
  ) {
    const account = await this.accountsService.update(tenantId, accountId, dto, claims.sub);
    return { account };
  }
}
