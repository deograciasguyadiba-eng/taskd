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
import { DisputesService } from './disputes.service.js';
import { CreateDisputeSchema, DecideDisputeSchema } from './dto/disputes.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { CreateDisputeDto, DecideDisputeDto } from './dto/disputes.dto.js';

@Controller('api/v1/disputes')
export class DisputesController {
  constructor(private readonly disputesService: DisputesService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createDispute(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateDisputeSchema)) dto: CreateDisputeDto,
  ) {
    const userId = (req as any).user.id;
    return this.disputesService.createDispute(userId, dto);
  }

  @Get('my')
  @Auth()
  async getMyDisputes(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.disputesService.getMyDisputes(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Get()
  @Roles('ADMIN')
  async getAllDisputes(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
  ) {
    return this.disputesService.getAllDisputes(parseInt(page, 10), parseInt(limit, 10), status);
  }

  @Patch(':id/decide')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async decideDispute(
    @Param('id') disputeId: string,
    @Body(new ZodValidationPipe(DecideDisputeSchema)) dto: DecideDisputeDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.id;
    return this.disputesService.decideDispute(disputeId, adminId, dto);
  }
}
