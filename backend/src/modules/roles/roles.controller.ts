import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { RolesService } from './roles.service.js';
import { AssignRoleSchema, ListRolesSchema } from './dto/roles.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { AssignRoleDto } from './dto/roles.dto.js';

@Controller('api/v1/roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @Auth()
  async listRoles(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    return this.rolesService.listRoles(parseInt(page, 10), parseInt(limit, 10));
  }

  @Get('available')
  @Auth()
  async getAvailableRoles() {
    return this.rolesService.getAvailableRoles();
  }

  @Get('users/:id/roles')
  @Auth()
  async getUserRoles(@Param('id') id: string, @Req() req: Request) {
    const requestingUserId = (req as any).user.id;
    const isAdmin = (req as any).userRoles?.includes('ADMIN') ?? false;

    if (id !== requestingUserId && !isAdmin) {
      throw new NotFoundException('User not found');
    }

    return this.rolesService.getUserRoles(id);
  }

  @Post('users/:id/roles')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  async assignRole(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(AssignRoleSchema)) dto: AssignRoleDto,
    @Req() req: Request,
  ) {
    const actorId = (req as any).user.id;
    return this.rolesService.assignRole(id, dto, actorId);
  }

  @Delete('users/:id/roles/:role')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async removeRole(
    @Param('id') id: string,
    @Param('role') role: string,
    @Req() req: Request,
  ) {
    const actorId = (req as any).user.id;
    return this.rolesService.removeRole(id, role, actorId);
  }
}
