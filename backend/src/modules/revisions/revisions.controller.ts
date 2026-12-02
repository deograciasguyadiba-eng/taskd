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
import { RevisionsService } from './revisions.service.js';
import { CreateRevisionSchema } from './dto/revisions.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { CreateRevisionDto } from './dto/revisions.dto.js';

@Controller('api/v1/revisions')
export class RevisionsController {
  constructor(private readonly revisionsService: RevisionsService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createRevision(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateRevisionSchema)) dto: CreateRevisionDto,
  ) {
    const userId = (req as any).user.id;
    return this.revisionsService.createRevision(userId, dto);
  }

  @Get('delivery/:deliveryId')
  @Auth()
  async getRevisionsByDelivery(
    @Param('deliveryId') deliveryId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.revisionsService.getRevisionsByDelivery(deliveryId, userId);
  }

  @Patch(':id/respond')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async respondToRevision(
    @Param('id') revisionId: string,
    @Body('decision') decision: 'accepted' | 'rejected',
    @Req() req: Request,
  ) {
    if (!decision || !['accepted', 'rejected'].includes(decision)) {
      throw new NotFoundException('Decision must be accepted or rejected');
    }
    const userId = (req as any).user.id;
    return this.revisionsService.respondToRevision(revisionId, userId, decision);
  }
}
