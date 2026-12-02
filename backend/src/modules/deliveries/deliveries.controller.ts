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
import { DeliveriesService } from './deliveries.service.js';
import { CreateDeliverySchema } from './dto/deliveries.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { CreateDeliveryDto } from './dto/deliveries.dto.js';

@Controller('api/v1/deliveries')
export class DeliveriesController {
  constructor(private readonly deliveriesService: DeliveriesService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createDelivery(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateDeliverySchema)) dto: CreateDeliveryDto,
  ) {
    const userId = (req as any).user.id;
    return this.deliveriesService.createDelivery(userId, dto);
  }

  @Get('mission/:missionId')
  @Auth()
  async getDeliveriesByMission(
    @Param('missionId') missionId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.deliveriesService.getDeliveriesByMission(missionId, userId);
  }

  @Get('my')
  @Auth()
  async getMyDeliveries(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.deliveriesService.getMyDeliveries(userId, parseInt(page, 10), parseInt(limit, 10));
  }
}
