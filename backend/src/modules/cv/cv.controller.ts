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
import { CvService } from './cv.service.js';
import {
  CreateExperienceSchema,
  UpdateExperienceSchema,
  AddSkillSchema,
} from './dto/cv.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type {
  CreateExperienceDto,
  UpdateExperienceDto,
  AddSkillDto,
} from './dto/cv.dto.js';

@Controller('api/v1/cv')
export class CvController {
  constructor(private readonly cvService: CvService) {}

  // Experiences
  @Get('experiences')
  @Auth()
  async getExperiences(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.cvService.getExperiences(userId);
  }

  @Post('experiences')
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async createExperience(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateExperienceSchema)) dto: CreateExperienceDto,
  ) {
    const userId = (req as any).user.id;
    return this.cvService.createExperience(userId, dto);
  }

  @Patch('experiences/:id')
  @Auth()
  async updateExperience(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateExperienceSchema)) dto: UpdateExperienceDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.cvService.updateExperience(userId, id, dto);
  }

  @Delete('experiences/:id')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async deleteExperience(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.cvService.deleteExperience(userId, id);
  }

  // Skills
  @Get('skills')
  @Auth()
  async getSkills(
    @Query('category') category?: string,
    @Query('isActive') isActive?: string,
  ) {
    return this.cvService.getSkills(
      category,
      isActive === 'true' ? true : isActive === 'false' ? false : undefined,
    );
  }

  @Get('skills/mine')
  @Auth()
  async getUserSkills(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.cvService.getUserSkills(userId);
  }

  @Post('skills')
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async addUserSkill(
    @Req() req: Request,
    @Body(new ZodValidationPipe(AddSkillSchema)) dto: AddSkillDto,
  ) {
    const userId = (req as any).user.id;
    return this.cvService.addUserSkill(userId, dto);
  }

  @Delete('skills/:skillId')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async removeUserSkill(
    @Param('skillId') skillId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.cvService.removeUserSkill(userId, skillId);
  }
}
