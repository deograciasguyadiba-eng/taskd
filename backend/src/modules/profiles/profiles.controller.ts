import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { ProfilesService } from './profiles.service.js';
import { CreateProfileSchema, UpdateProfileSchema } from './dto/profiles.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { CreateProfileDto, UpdateProfileDto } from './dto/profiles.dto.js';

@Controller('api/v1/profiles')
export class ProfilesController {
  constructor(private readonly profilesService: ProfilesService) {}

  @Get()
  @Auth()
  async getProfiles(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.profilesService.getProfiles(userId);
  }

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createProfile(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateProfileSchema)) dto: CreateProfileDto,
  ) {
    const userId = (req as any).user.id;
    return this.profilesService.createProfile(userId, dto);
  }

  @Patch(':id')
  @Auth()
  async updateProfile(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateProfileSchema)) dto: UpdateProfileDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.profilesService.updateProfile(userId, id, dto);
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async deleteProfile(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.profilesService.deleteProfile(userId, id);
  }
}
