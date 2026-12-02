import {
  Controller,
  Get,
  Post,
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
import { OffersService } from './offers.service.js';
import { CreateOfferSchema, UpdateOfferSchema } from './dto/offers.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { CreateOfferDto, UpdateOfferDto } from './dto/offers.dto.js';

@Controller('api/v1/offers')
export class OffersController {
  constructor(private readonly offersService: OffersService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createOffer(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateOfferSchema)) dto: CreateOfferDto,
  ) {
    const userId = (req as any).user.id;
    return this.offersService.createOffer(userId, dto);
  }

  @Get()
  @Auth()
  async getOffers(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
    @Query('visibility') visibility?: string,
    @Query('delegueurId') delegueurId?: string,
  ) {
    return this.offersService.getOffers(
      parseInt(page, 10),
      parseInt(limit, 10),
      { status, visibility, delegueurId },
    );
  }

  @Get(':id')
  @Auth()
  async getOfferById(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.offersService.getOfferById(id, userId);
  }

  @Patch(':id')
  @Auth()
  async updateOffer(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateOfferSchema)) dto: UpdateOfferDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.offersService.updateOffer(id, userId, dto);
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async deleteOffer(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.offersService.deleteOffer(id, userId);
  }

  @Post(':id/publish')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async publishOffer(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.offersService.publishOffer(id, userId);
  }
}
