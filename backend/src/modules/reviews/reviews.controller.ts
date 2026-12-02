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
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { ReviewsService } from './reviews.service.js';
import { CreateReviewSchema } from './dto/reviews.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { CreateReviewDto } from './dto/reviews.dto.js';

@Controller('api/v1/reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createReview(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateReviewSchema)) dto: CreateReviewDto,
  ) {
    const userId = (req as any).user.id;
    return this.reviewsService.createReview(userId, dto);
  }

  @Get('mission/:missionId')
  @Auth()
  async getReviewsByMission(
    @Param('missionId') missionId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.reviewsService.getReviewsByMission(missionId, userId);
  }

  @Get('user/:userId')
  @Auth()
  async getReviewsByUser(
    @Param('userId') userId: string,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Req() req: Request,
  ) {
    // Users can only see their own reviews received
    const requestingUserId = (req as any).user.id;
    if (userId !== requestingUserId) {
      throw new NotFoundException('User not found');
    }
    return this.reviewsService.getReviewsByUser(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Get('user/:userId/average')
  @Auth()
  async getAverageRating(
    @Param('userId') userId: string,
    @Req() req: Request,
  ) {
    const requestingUserId = (req as any).user.id;
    if (userId !== requestingUserId) {
      throw new NotFoundException('User not found');
    }
    return this.reviewsService.getAverageRating(userId);
  }
}
