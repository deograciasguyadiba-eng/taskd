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
import { ApplicationsService } from './applications.service.js';
import {
  CreateApplicationSchema,
  UpdateApplicationSchema,
  SubmitQuizAttemptSchema,
} from './dto/applications.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { CreateApplicationDto, UpdateApplicationDto, SubmitQuizAttemptDto } from './dto/applications.dto.js';

@Controller('api/v1/applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createApplication(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateApplicationSchema)) dto: CreateApplicationDto,
  ) {
    const userId = (req as any).user.id;
    return this.applicationsService.createApplication(userId, dto);
  }

  @Get('my')
  @Auth()
  async getMyApplications(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.applicationsService.getMyApplications(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Get('task/:taskId')
  @Auth()
  async getApplicationsForTask(
    @Param('taskId') taskId: string,
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.applicationsService.getApplicationsForTask(taskId, userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Patch(':id/status')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async updateApplicationStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateApplicationSchema)) dto: UpdateApplicationDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.applicationsService.updateApplicationStatus(id, userId, dto);
  }

  @Post('quiz/submit')
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async submitQuizAttempt(
    @Req() req: Request,
    @Body(new ZodValidationPipe(SubmitQuizAttemptSchema)) dto: SubmitQuizAttemptDto,
  ) {
    const userId = (req as any).user.id;
    return this.applicationsService.submitQuizAttempt(userId, dto);
  }

  @Get('quiz/my')
  @Auth()
  async getMyQuizAttempts(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.applicationsService.getQuizAttempts(userId, parseInt(page, 10), parseInt(limit, 10));
  }
}
