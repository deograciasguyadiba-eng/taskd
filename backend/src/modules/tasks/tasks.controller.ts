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
import { TasksService } from './tasks.service.js';
import { CreateTaskSchema, UpdateTaskSchema } from './dto/tasks.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { CreateTaskDto, UpdateTaskDto } from './dto/tasks.dto.js';

@Controller('api/v1/tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createTask(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateTaskSchema)) dto: CreateTaskDto,
  ) {
    const userId = (req as any).user.id;
    return this.tasksService.createTask(userId, dto);
  }

  @Get()
  @Auth()
  async getTasks(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
    @Query('offerId') offerId?: string,
    @Query('skillId') skillId?: string,
  ) {
    return this.tasksService.getTasks(
      parseInt(page, 10),
      parseInt(limit, 10),
      { status, offerId, skillId },
    );
  }

  @Get(':id')
  @Auth()
  async getTaskById(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.tasksService.getTaskById(id, userId);
  }

  @Get(':id/skills')
  @Auth()
  async getTaskSkills(@Param('id') id: string) {
    return this.tasksService.getTaskSkills(id);
  }

  @Patch(':id')
  @Auth()
  async updateTask(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateTaskSchema)) dto: UpdateTaskDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.tasksService.updateTask(id, userId, dto);
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async deleteTask(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.tasksService.deleteTask(id, userId);
  }

  @Post(':id/publish')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async publishTask(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.tasksService.publishTask(id, userId);
  }
}
