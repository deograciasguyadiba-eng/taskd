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
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { SkillsService } from './skills.service.js';
import { CreateSkillSchema, UpdateSkillSchema } from './dto/skills.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { CreateSkillDto, UpdateSkillDto } from './dto/skills.dto.js';

@Controller('api/v1/skills')
export class SkillsController {
  constructor(private readonly skillsService: SkillsService) {}

  @Get()
  @Auth()
  async getSkills(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('category') category?: string,
    @Query('isActive') isActive?: string,
  ) {
    return this.skillsService.getSkills(
      parseInt(page, 10),
      parseInt(limit, 10),
      category,
      isActive === 'true' ? true : isActive === 'false' ? false : undefined,
    );
  }

  @Get('categories')
  @Auth()
  async getCategories() {
    return this.skillsService.getCategories();
  }

  @Get(':id')
  @Auth()
  async getSkillById(@Param('id') id: string) {
    return this.skillsService.getSkillById(id);
  }

  @Post()
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  async createSkill(
    @Body(new ZodValidationPipe(CreateSkillSchema)) dto: CreateSkillDto,
  ) {
    return this.skillsService.createSkill(dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  async updateSkill(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateSkillSchema)) dto: UpdateSkillDto,
  ) {
    return this.skillsService.updateSkill(id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async deleteSkill(@Param('id') id: string) {
    return this.skillsService.deleteSkill(id);
  }
}
