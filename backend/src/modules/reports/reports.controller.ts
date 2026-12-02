import {
  Controller,
  Get,
  Post,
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
import { ReportsService } from './reports.service.js';
import { CreateReportSchema } from './dto/reports.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { CreateReportDto } from './dto/reports.dto.js';

@Controller('api/v1/reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createReport(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateReportSchema)) dto: CreateReportDto,
  ) {
    const userId = (req as any).user.id;
    return this.reportsService.createReport(userId, dto);
  }

  @Get('my')
  @Auth()
  async getMyReports(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.reportsService.getMyReports(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Get()
  @Roles('ADMIN')
  async getAllReports(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
  ) {
    return this.reportsService.getAllReports(parseInt(page, 10), parseInt(limit, 10), status);
  }
}
