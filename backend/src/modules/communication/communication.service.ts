import { Injectable, Logger, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type {
  CreateConversationDto,
  SendMessageDto,
  MarkMessageReadDto,
  CreateNotificationDto,
  UpdateNotificationPreferencesDto,
} from './dto/communication.dto.js';

@Injectable()
export class CommunicationService {
  private readonly logger = new Logger(CommunicationService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  // ============================================================
  // CONVERSATIONS
  // ============================================================

  async createConversation(userId: string, dto: CreateConversationDto) {
    // Vérifier que le participant existe
    const participant = await this.databaseService.query(
      `SELECT id FROM identity.users WHERE id = $1`,
      [dto.participantId],
    );
    if (participant.rows.length === 0) {
      throw new NotFoundException('Participant introuvable');
    }

    if (dto.participantId === userId) {
      throw new BadRequestException('Vous ne pouvez pas créer une conversation avec vous-même');
    }

    // Vérifier qu'une conversation directe n'existe pas déjà entre ces deux utilisateurs
    if (dto.type === 'direct') {
      const existing = await this.databaseService.query(
        `SELECT c.id FROM communication.conversations c
         JOIN communication.conversation_participants cp1 ON c.id = cp1.conversation_id AND cp1.user_id = $1
         JOIN communication.conversation_participants cp2 ON c.id = cp2.conversation_id AND cp2.user_id = $2
         WHERE c.type = 'direct'
         LIMIT 1`,
        [userId, dto.participantId],
      );
      if (existing.rows.length > 0) {
        return { conversationId: existing.rows[0].id, alreadyExists: true };
      }
    }

    return this.databaseService.transaction(async (client) => {
      const convResult = await client.query(
        `INSERT INTO communication.conversations (type, title, created_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         RETURNING id, type, title, created_at, updated_at`,
        [dto.type, dto.title ?? null],
      );

      const conversationId = convResult.rows[0].id;

      // Ajouter les participants
      await client.query(
        `INSERT INTO communication.conversation_participants (conversation_id, user_id, joined_at, last_read_at)
         VALUES ($1, $2, NOW(), NULL), ($1, $3, NOW(), NULL)`,
        [conversationId, userId, dto.participantId],
      );

      return {
        conversationId,
        type: dto.type,
        title: dto.title,
        alreadyExists: false,
        createdAt: convResult.rows[0].created_at,
      };
    });
  }

  async getConversations(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const result = await this.databaseService.query(
      `SELECT c.id, c.type, c.title, c.created_at, c.updated_at,
              cp.last_read_at,
              u.id as other_user_id, u.email as other_user_email,
              u.first_name as other_user_first_name, u.last_name as other_user_last_name,
              (SELECT m.content FROM communication.messages m
               WHERE m.conversation_id = c.id
               ORDER BY m.created_at DESC LIMIT 1) as last_message,
              (SELECT m.created_at FROM communication.messages m
               WHERE m.conversation_id = c.id
               ORDER BY m.created_at DESC LIMIT 1) as last_message_at,
              (SELECT COUNT(*) FROM communication.messages m
               WHERE m.conversation_id = c.id AND m.is_read = FALSE AND m.sender_id != $1) as unread_count
       FROM communication.conversations c
       JOIN communication.conversation_participants cp ON c.id = cp.conversation_id AND cp.user_id = $1
       JOIN communication.conversation_participants cp2 ON c.id = cp2.conversation_id AND cp2.user_id != $1
       JOIN identity.users u ON cp2.user_id = u.id
       ORDER BY c.updated_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(DISTINCT c.id) as total
       FROM communication.conversations c
       JOIN communication.conversation_participants cp ON c.id = cp.conversation_id AND cp.user_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        otherUser: {
          id: row.other_user_id,
          email: row.other_user_email,
          firstName: row.other_user_first_name,
          lastName: row.other_user_last_name,
        },
        lastMessage: row.last_message,
        lastMessageAt: row.last_message_at,
        unreadCount: parseInt(row.unread_count, 10),
        lastReadAt: row.last_read_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getConversationById(conversationId: string, userId: string) {
    // Vérifier l'accès
    const participant = await this.databaseService.query(
      `SELECT id FROM communication.conversation_participants WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId],
    );
    if (participant.rows.length === 0) {
      throw new ForbiddenException('Accès refusé à cette conversation');
    }

    const conv = await this.databaseService.query(
      `SELECT id, type, title, created_at, updated_at FROM communication.conversations WHERE id = $1`,
      [conversationId],
    );
    if (conv.rows.length === 0) {
      throw new NotFoundException('Conversation introuvable');
    }

    return {
      id: conv.rows[0].id,
      type: conv.rows[0].type,
      title: conv.rows[0].title,
      createdAt: conv.rows[0].created_at,
      updatedAt: conv.rows[0].updated_at,
    };
  }

  // ============================================================
  // MESSAGES
  // ============================================================

  async sendMessage(senderId: string, dto: SendMessageDto) {
    // Vérifier l'accès à la conversation
    const participant = await this.databaseService.query(
      `SELECT id FROM communication.conversation_participants WHERE conversation_id = $1 AND user_id = $2`,
      [dto.conversationId, senderId],
    );
    if (participant.rows.length === 0) {
      throw new ForbiddenException('Accès refusé à cette conversation');
    }

    const result = await this.databaseService.query(
      `INSERT INTO communication.messages (conversation_id, sender_id, content, message_type, files, is_read, created_at)
       VALUES ($1, $2, $3, $4, $5, FALSE, NOW())
       RETURNING id, conversation_id, sender_id, content, message_type, files, is_read, created_at`,
      [dto.conversationId, senderId, dto.content, dto.messageType, JSON.stringify(dto.files)],
    );

    // Mettre à jour updated_at de la conversation
    await this.databaseService.query(
      `UPDATE communication.conversations SET updated_at = NOW() WHERE id = $1`,
      [dto.conversationId],
    );

    const msg = result.rows[0];
    return {
      id: msg.id,
      conversationId: msg.conversation_id,
      senderId: msg.sender_id,
      content: msg.content,
      messageType: msg.message_type,
      files: msg.files,
      isRead: msg.is_read,
      createdAt: msg.created_at,
    };
  }

  async getMessages(conversationId: string, userId: string, page: number, limit: number) {
    // Vérifier l'accès
    const participant = await this.databaseService.query(
      `SELECT id FROM communication.conversation_participants WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId],
    );
    if (participant.rows.length === 0) {
      throw new ForbiddenException('Accès refusé à cette conversation');
    }

    const offset = (page - 1) * limit;
    const result = await this.databaseService.query(
      `SELECT id, conversation_id, sender_id, content, message_type, files, is_read, read_at, created_at
       FROM communication.messages
       WHERE conversation_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [conversationId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM communication.messages WHERE conversation_id = $1`,
      [conversationId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        conversationId: row.conversation_id,
        senderId: row.sender_id,
        content: row.content,
        messageType: row.message_type,
        files: row.files,
        isRead: row.is_read,
        readAt: row.read_at,
        createdAt: row.created_at,
      })).reverse(),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async markMessageRead(messageId: string, userId: string) {
    const message = await this.databaseService.query(
      `SELECT m.id, m.sender_id, m.conversation_id, m.is_read
       FROM communication.messages m
       WHERE m.id = $1`,
      [messageId],
    );
    if (message.rows.length === 0) {
      throw new NotFoundException('Message introuvable');
    }

    const msg = message.rows[0];
    if (msg.sender_id === userId) {
      throw new BadRequestException('Vous ne pouvez pas marquer votre propre message comme lu');
    }

    // Vérifier que l'utilisateur a accès à la conversation
    const participant = await this.databaseService.query(
      `SELECT id FROM communication.conversation_participants WHERE conversation_id = $1 AND user_id = $2`,
      [msg.conversation_id, userId],
    );
    if (participant.rows.length === 0) {
      throw new ForbiddenException('Accès refusé');
    }

    if (!msg.is_read) {
      await this.databaseService.query(
        `UPDATE communication.messages SET is_read = TRUE, read_at = NOW() WHERE id = $1`,
        [messageId],
      );
    }

    return { messageId, isRead: true, readAt: new Date() };
  }

  // ============================================================
  // NOTIFICATIONS
  // ============================================================

  async createNotification(userId: string, dto: CreateNotificationDto) {
    // Vérifier que l'utilisateur existe
    const user = await this.databaseService.query(
      `SELECT id FROM identity.users WHERE id = $1`,
      [userId],
    );
    if (user.rows.length === 0) {
      throw new NotFoundException('Utilisateur introuvable');
    }

    const result = await this.databaseService.query(
      `INSERT INTO communication.notifications (user_id, type, title, content, data, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING id, user_id, type, title, content, data, is_read, created_at`,
      [userId, dto.type, dto.title, dto.content, JSON.stringify(dto.data)],
    );

    const n = result.rows[0];
    return {
      id: n.id,
      userId: n.user_id,
      type: n.type,
      title: n.title,
      content: n.content,
      data: n.data,
      isRead: n.is_read,
      createdAt: n.created_at,
    };
  }

  async getNotifications(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const result = await this.databaseService.query(
      `SELECT id, user_id, type, title, content, data, is_read, read_at, expires_at, created_at
       FROM communication.notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM communication.notifications WHERE user_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        content: row.content,
        data: row.data,
        isRead: row.is_read,
        readAt: row.read_at,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async markNotificationRead(notificationId: string, userId: string) {
    const result = await this.databaseService.query(
      `SELECT id, user_id, is_read FROM communication.notifications WHERE id = $1 AND user_id = $2`,
      [notificationId, userId],
    );
    if (result.rows.length === 0) {
      throw new NotFoundException('Notification introuvable');
    }

    if (!result.rows[0].is_read) {
      await this.databaseService.query(
        `UPDATE communication.notifications SET is_read = TRUE, read_at = NOW() WHERE id = $1`,
        [notificationId],
      );
    }

    return { notificationId, isRead: true, readAt: new Date() };
  }

  // ============================================================
  // PRÉFÉRENCES DE NOTIFICATION
  // ============================================================

  async getNotificationPreferences(userId: string) {
    let prefs = await this.databaseService.query(
      `SELECT user_id, email_enabled, sms_enabled, push_enabled, created_at, updated_at
       FROM communication.notification_preferences WHERE user_id = $1`,
      [userId],
    );

    if (prefs.rows.length === 0) {
      const created = await this.databaseService.query(
        `INSERT INTO communication.notification_preferences (user_id, email_enabled, sms_enabled, push_enabled, created_at, updated_at)
         VALUES ($1, TRUE, FALSE, TRUE, NOW(), NOW())
         RETURNING user_id, email_enabled, sms_enabled, push_enabled, created_at, updated_at`,
        [userId],
      );
      return {
        userId: created.rows[0].user_id,
        emailEnabled: created.rows[0].email_enabled,
        smsEnabled: created.rows[0].sms_enabled,
        pushEnabled: created.rows[0].push_enabled,
        createdAt: created.rows[0].created_at,
        updatedAt: created.rows[0].updated_at,
      };
    }

    const p = prefs.rows[0];
    return {
      userId: p.user_id,
      emailEnabled: p.email_enabled,
      smsEnabled: p.sms_enabled,
      pushEnabled: p.push_enabled,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    };
  }

  async updateNotificationPreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.emailEnabled !== undefined) {
      updateFields.push(`email_enabled = $${paramIndex++}`);
      values.push(dto.emailEnabled);
    }
    if (dto.smsEnabled !== undefined) {
      updateFields.push(`sms_enabled = $${paramIndex++}`);
      values.push(dto.smsEnabled);
    }
    if (dto.pushEnabled !== undefined) {
      updateFields.push(`push_enabled = $${paramIndex++}`);
      values.push(dto.pushEnabled);
    }

    if (updateFields.length === 0) {
      return this.getNotificationPreferences(userId);
    }

    updateFields.push(`updated_at = NOW()`);
    values.push(userId);

    await this.databaseService.query(
      `INSERT INTO communication.notification_preferences (user_id, email_enabled, sms_enabled, push_enabled, created_at, updated_at)
       VALUES ($1, TRUE, FALSE, TRUE, NOW(), NOW())
       ON CONFLICT (user_id) DO UPDATE SET ${updateFields.join(', ')}`,
      [userId, ...values],
    );

    return this.getNotificationPreferences(userId);
  }

  // ============================================================
  // CONTENU PAGES STATIQUES
  // ============================================================

  async getContentPage(slug: string) {
    const result = await this.databaseService.query(
      `SELECT id, slug, title, content, is_published, created_at, updated_at
       FROM communication.content_pages WHERE slug = $1 AND is_published = TRUE`,
      [slug],
    );
    if (result.rows.length === 0) {
      throw new NotFoundException('Page introuvable');
    }
    const row = result.rows[0];
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      content: row.content,
      isPublished: row.is_published,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async getTestimonials() {
    const result = await this.databaseService.query(
      `SELECT id, user_id, content, rating, is_approved, created_at
       FROM communication.testimonials
       WHERE is_approved = TRUE
       ORDER BY created_at DESC`,
    );
    return result.rows.map((row: any) => ({
      id: row.id,
      userId: row.user_id,
      content: row.content,
      rating: row.rating,
      isApproved: row.is_approved,
      createdAt: row.created_at,
    }));
  }

  async getPartners() {
    const result = await this.databaseService.query(
      `SELECT id, name, logo_url, website_url, is_active, created_at
       FROM communication.partners
       WHERE is_active = TRUE
       ORDER BY name`,
    );
    return result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      logoUrl: row.logo_url,
      websiteUrl: row.website_url,
      isActive: row.is_active,
      createdAt: row.created_at,
    }));
  }
}
