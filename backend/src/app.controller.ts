import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AppService } from './app.service.js';
import { Public } from './common/decorators/auth.decorator.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @Public()
  @SkipThrottle()
  getHealth() {
    return { status: 'ok', service: 'taskd-identity-service', timestamp: new Date().toISOString() };
  }

  @Get()
  @Public()
  getHello(): string {
    return this.appService.getHello();
  }
}
