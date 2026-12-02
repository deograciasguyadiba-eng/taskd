import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateApplicationDto, UpdateApplicationDto, SubmitQuizAttemptDto } from './dto/applications.dto.js';

@Injectable()
export class ApplicationsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createApplication(userId: string, dto: CreateApplicationDto) {
    // Check task exists and is published
    const taskResult = await this.databaseService.query(
      `SELECT t.id, t.offer_id, t.status FROM offer.tasks t WHERE t.id = $1`,
      [dto.taskId],
    );

    if (taskResult.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    const task = taskResult.rows[0];

    if (task.status !== 'published') {
      throw new ConflictException('Can only apply to published tasks');
    }

    // Check user is not the delegueur of the task
    const offerResult = await this.databaseService.query(
      `SELECT delegueur_id FROM offer.offers WHERE id = $1`,
      [task.offer_id],
    );

    if (offerResult.rows[0].delegueur_id === userId) {
      throw new ConflictException('You cannot apply to your own task');
    }

    // Check user has COLLABORATEUR role
    const userRoles = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1 AND role = 'COLLABORATEUR'`,
      [userId],
    );

    if (userRoles.rows.length === 0) {
      throw new ForbiddenException('Only collaborators can apply to tasks');
    }

    // Check no double application (US-22)
    const existing = await this.databaseService.query(
      `SELECT id FROM offer.applications WHERE task_id = $1 AND collaborator_id = $2`,
      [dto.taskId, userId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('You have already applied to this task');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO offer.applications (task_id, collaborator_id, message, status, created_at)
         VALUES ($1, $2, $3, 'pending', NOW())
         RETURNING id, task_id, collaborator_id, message, status, created_at`,
        [dto.taskId, userId, dto.message ?? null],
      );

      const application = result.rows[0];

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'APPLICATION_CREATED', 'application', application.id, JSON.stringify({ taskId: dto.taskId })],
      );

      return {
        id: application.id,
        taskId: application.task_id,
        collaboratorId: application.collaborator_id,
        message: application.message,
        status: application.status,
        createdAt: application.created_at,
      };
    });
  }

  async getMyApplications(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT a.id, a.task_id, a.collaborator_id, a.message, a.status, a.created_at,
              t.name as task_name, o.title as offer_title
       FROM offer.applications a
       JOIN offer.tasks t ON a.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE a.collaborator_id = $1
       ORDER BY a.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM offer.applications WHERE collaborator_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        taskId: row.task_id,
        taskName: row.task_name,
        offerTitle: row.offer_title,
        message: row.message,
        status: row.status,
        createdAt: row.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getApplicationsForTask(taskId: string, userId: string, page: number, limit: number) {
    // Verify user owns the task's offer
    const taskResult = await this.databaseService.query(
      `SELECT t.delegueur_id FROM offer.tasks t
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE t.id = $1`,
      [taskId],
    );

    if (taskResult.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    if (taskResult.rows[0].delegueur_id !== userId) {
      throw new ForbiddenException('You can only view applications for your own tasks');
    }

    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT a.id, a.collaborator_id, a.message, a.status, a.created_at, a.quiz_score,
              u.email, u.first_name, u.last_name
       FROM offer.applications a
       JOIN identity.users u ON a.collaborator_id = u.id
       WHERE a.task_id = $1
       ORDER BY a.created_at DESC
       LIMIT $2 OFFSET $3`,
      [taskId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM offer.applications WHERE task_id = $1`,
      [taskId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        collaboratorId: row.collaborator_id,
        collaborator: {
          email: row.email,
          firstName: row.first_name,
          lastName: row.last_name,
        },
        message: row.message,
        status: row.status,
        quizScore: row.quiz_score,
        createdAt: row.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async updateApplicationStatus(applicationId: string, delegueurId: string, dto: UpdateApplicationDto) {
    const application = await this.databaseService.query(
      `SELECT a.id, a.task_id, a.collaborator_id, a.status, o.delegueur_id
       FROM offer.applications a
       JOIN offer.tasks t ON a.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE a.id = $1`,
      [applicationId],
    );

    if (application.rows.length === 0) {
      throw new NotFoundException('Application not found');
    }

    const app = application.rows[0];

    if (app.delegueur_id !== delegueurId) {
      throw new ForbiddenException('You can only modify applications for your own tasks');
    }

    if (app.status !== 'pending') {
      throw new ConflictException('Application already processed');
    }

    await this.databaseService.query(
      `UPDATE offer.applications SET status = $1 WHERE id = $2`,
      [dto.status, applicationId],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [delegueurId, `APPLICATION_${dto.status.toUpperCase()}`, 'application', applicationId, null],
    );

    return { message: `Application ${dto.status} successfully` };
  }

  async submitQuizAttempt(userId: string, dto: SubmitQuizAttemptDto) {
    // Verify quiz exists and user has applied to the task
    const quizResult = await this.databaseService.query(
      `SELECT q.id, q.task_id FROM offer.quizzes q WHERE q.id = $1`,
      [dto.quizId],
    );

    if (quizResult.rows.length === 0) {
      throw new NotFoundException('Quiz not found');
    }

    const quiz = quizResult.rows[0];

    // Verify user applied to this task
    const application = await this.databaseService.query(
      `SELECT a.id, a.status FROM offer.applications a WHERE a.task_id = $1 AND a.collaborator_id = $2`,
      [quiz.task_id, userId],
    );

    if (application.rows.length === 0) {
      throw new ForbiddenException('You must apply to the task before taking the quiz');
    }

    // Get correct answers
    const correctAnswers = await this.databaseService.query(
      `SELECT qo.question_id, qo.id as option_id FROM offer.quiz_options qo WHERE qo.is_correct = TRUE`,
    );

    const correctMap = new Map<string, string>();
    for (const row of correctAnswers.rows) {
      correctMap.set(row.question_id, row.option_id);
    }

    // Calculate score
    let correctCount = 0;
    let totalQuestions = 0;
    for (const [questionId, userAnswer] of Object.entries(dto.answers)) {
      totalQuestions++;
      const correctOptionId = correctMap.get(questionId);
      if (correctOptionId !== undefined && correctOptionId === userAnswer) {
        correctCount++;
      }
    }

    const score = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO offer.quiz_attempts (quiz_id, collaborator_id, score, answers, started_at, completed_at, created_at)
         VALUES ($1, $2, $3, $4, NOW() - ($5 || '0 seconds')::interval, NOW(), NOW())
         RETURNING id, score, created_at`,
        [dto.quizId, userId, score, JSON.stringify(dto.answers), dto.timeSpentSeconds],
      );

      const attempt = result.rows[0];

      // Update application with quiz score
      await client.query(
        `UPDATE offer.applications SET quiz_score = $1 WHERE id = $2`,
        [score, application.rows[0].id],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'QUIZ_ATTEMPT_SUBMITTED', 'quiz_attempt', attempt.id, JSON.stringify({ score, quizId: dto.quizId })],
      );

      return {
        id: attempt.id,
        quizId: dto.quizId,
        score: attempt.score,
        createdAt: attempt.created_at,
      };
    });
  }

  async getQuizAttempts(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT qa.id, qa.quiz_id, qa.collaborator_id, qa.score, qa.created_at,
              q.id as quiz_internal_id, t.name as task_name
       FROM offer.quiz_attempts qa
       JOIN offer.quizzes q ON qa.quiz_id = q.id
       JOIN offer.tasks t ON q.task_id = t.id
       WHERE qa.collaborator_id = $1
       ORDER BY qa.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM offer.quiz_attempts WHERE collaborator_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        quizId: row.quiz_id,
        taskName: row.task_name,
        score: row.score,
        createdAt: row.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
