import {
  Controller,
  Get,
  Post,
  Patch,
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
import { MissionsService } from './missions.service.js';
import {
  CreateMissionSchema,
  UpdateMissionStatusSchema,
} from './dto/missions.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { CreateMissionDto, UpdateMissionStatusDto } from './dto/missions.dto.js';

@Controller('api/v1/missions')
export class MissionsController {
  constructor(private readonly missionsService: MissionsService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createMission(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateMissionSchema)) dto: CreateMissionDto,
  ) {
    const userId = (req as any).user.id;
    return this.missionsService.createMission(dto.taskId, dto.collaboratorId, userId);
  }

  @Get('my')
  @Auth()
  async getMyMissions(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
  ) {
    const userId = (req as any).user.id;
    return this.missionsService.getMyMissions(userId, parseInt(page, 10), parseInt(limit, 10), status);
  }

  @Get('delegueur')
  @Auth()
  async getMissionsByDelegueur(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
  ) {
    const userId = (req as any).user.id;
    return this.missionsService.getMissionsByDelegueur(userId, parseInt(page, 10), parseInt(limit, 10), status);
  }

  @Get(':id')
  @Auth()
  async getMissionById(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.missionsService.getMissionById(id, userId);
  }

  @Patch(':id/status')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async updateMissionStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateMissionStatusSchema)) dto: UpdateMissionStatusDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.missionsService.updateMissionStatus(id, dto, userId);
  }
}
