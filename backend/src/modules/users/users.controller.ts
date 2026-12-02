import {
  Controller,
  Get,
  Patch,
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
import { UsersService } from './users.service.js';
import type { UpdateUserDto } from './dto/users.dto.js';
import { UpdateUserSchema } from './dto/users.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';

@Controller('api/v1/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @Auth()
  async getCurrentUser(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.usersService.getCurrentUser(userId);
  }

  @Get(':id')
  @Auth()
  async getUserById(@Param('id') id: string, @Req() req: Request) {
    const requestingUserId = (req as any).user.id;
    const isAdmin = (req as any).userRoles?.includes('ADMIN') ?? false;
    return this.usersService.getUserById(id, requestingUserId, isAdmin);
  }

  @Patch(':id')
  @Auth()
  async updateUser(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateUserSchema)) dto: UpdateUserDto,
    @Req() req: Request,
  ) {
    const requestingUserId = (req as any).user.id;
    const isAdmin = (req as any).userRoles?.includes('ADMIN') ?? false;
    return this.usersService.updateUser(id, dto, requestingUserId, isAdmin);
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async deleteUser(
    @Param('id') id: string,
    @Body('password') password: string,
    @Req() req: Request,
  ) {
    const requestingUserId = (req as any).user.id;
    return this.usersService.deleteUser(id, password, requestingUserId);
  }

  @Get()
  @Roles('ADMIN')
  async listUsers(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('role') role?: string,
    @Query('isActive') isActive?: string,
  ) {
    return this.usersService.listUsers(
      parseInt(page, 10),
      parseInt(limit, 10),
      role,
      isActive === 'true' ? true : isActive === 'false' ? false : undefined,
    );
  }

  @Patch(':id/suspend')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async suspendUser(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    const actorId = (req as any).user.id;
    return this.usersService.suspendUser(id, reason, actorId);
  }

  @Patch(':id/reactivate')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async reactivateUser(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const actorId = (req as any).user.id;
    return this.usersService.reactivateUser(id, actorId);
  }

  @Get('me/export')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async exportMyData(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.usersService.downloadMyData(userId);
  }
}
