import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  Param,
  Patch,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { CommunicationService } from './communication.service.js';
import {
  CreateConversationSchema,
  SendMessageSchema,
  MarkMessageReadSchema,
  CreateNotificationSchema,
  UpdateNotificationPreferencesSchema,
} from './dto/communication.dto.js';
import { Auth, Skip2FA } from '../../common/decorators/auth.decorator.js';
import type {
  CreateConversationDto,
  SendMessageDto,
  MarkMessageReadDto,
  CreateNotificationDto,
  UpdateNotificationPreferencesDto,
} from './dto/communication.dto.js';

@Controller('api/v1/communication')
export class CommunicationController {
  constructor(private readonly communicationService: CommunicationService) {}

  // --- Conversations ---

  @Post('conversations')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.CREATED)
  async createConversation(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateConversationSchema)) dto: CreateConversationDto,
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.createConversation(userId, dto);
  }

  @Get('conversations')
  @Auth()
  @Skip2FA()
  async getConversations(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.getConversations(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Get('conversations/:id')
  @Auth()
  @Skip2FA()
  async getConversationById(@Param('id') id: string, @Req() req: Request) {
    const userId = (req as any).user.id;
    return this.communicationService.getConversationById(id, userId);
  }

  // --- Messages ---

  @Post('conversations/:conversationId/messages')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.CREATED)
  async sendMessage(
    @Param('conversationId') conversationId: string,
    @Body(new ZodValidationPipe(SendMessageSchema)) dto: SendMessageDto,
    @Req() req: Request,
  ) {
    const senderId = (req as any).user.id;
    return this.communicationService.sendMessage(senderId, { ...dto, conversationId });
  }

  @Get('conversations/:conversationId/messages')
  @Auth()
  @Skip2FA()
  async getMessages(
    @Param('conversationId') conversationId: string,
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.getMessages(conversationId, userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Post('messages/:messageId/read')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.OK)
  async markMessageRead(
    @Param('messageId') messageId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.markMessageRead(messageId, userId);
  }

  // --- Notifications ---

  @Post('notifications')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.CREATED)
  async createNotification(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateNotificationSchema)) dto: CreateNotificationDto,
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.createNotification(userId, dto);
  }

  @Get('notifications')
  @Auth()
  @Skip2FA()
  async getNotifications(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.getNotifications(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Post('notifications/:notificationId/read')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.OK)
  async markNotificationRead(
    @Param('notificationId') notificationId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.markNotificationRead(notificationId, userId);
  }

  // --- Préférences de notification ---

  @Get('notifications/preferences')
  @Auth()
  @Skip2FA()
  async getNotificationPreferences(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.communicationService.getNotificationPreferences(userId);
  }

  @Patch('notifications/preferences')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.OK)
  async updateNotificationPreferences(
    @Req() req: Request,
    @Body(new ZodValidationPipe(UpdateNotificationPreferencesSchema)) dto: UpdateNotificationPreferencesDto,
  ) {
    const userId = (req as any).user.id;
    return this.communicationService.updateNotificationPreferences(userId, dto);
  }

  // --- Contenu pages statiques ---

  @Get('content/:slug')
  async getContentPage(@Param('slug') slug: string) {
    return this.communicationService.getContentPage(slug);
  }

  @Get('content/testimonials')
  async getTestimonials() {
    return this.communicationService.getTestimonials();
  }

  @Get('content/partners')
  async getPartners() {
    return this.communicationService.getPartners();
  }
}
