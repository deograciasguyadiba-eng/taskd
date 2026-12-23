import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  All,
  Req,
  Res,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthGuard } from './auth.guard.js';
import { Public } from './auth.guard.js';
import { AppService } from './app.service.js';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';

function buildBackendUrl(path: string): string {
  return `${BACKEND_URL}${path}`;
}

function extractBody(request: Request): any {
  return request.body;
}

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @Public()
  @SkipThrottle()
  async getHealth(@Res() res: Response) {
    try {
      const response = await fetch(`${BACKEND_URL}/health`);
      const body = await response.text();
      res.status(response.status).type(response.headers.get('content-type') ?? 'text/plain').send(body);
    } catch (error) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        status: 'error',
        service: 'taskd-api-gateway',
        error: 'Backend unavailable',
        timestamp: new Date().toISOString(),
      });
    }
  }

  @Get()
  @Public()
  getHello() {
    return this.appService.getHello();
  }

  // Catch-all proxy pour toutes les routes API
  @All('api/v1/*')
  @UseGuards(AuthGuard)
  async proxy(@Req() request: Request, @Res() response: Response) {
    const path = request.url;
    const targetUrl = buildBackendUrl(path);

    try {
      const headers: Record<string, string> = {};
      if (request.headers['content-type']) {
        headers['Content-Type'] = Array.isArray(request.headers['content-type'])
          ? request.headers['content-type'][0]
          : request.headers['content-type'];
      }
      if (request.headers['authorization']) {
        headers['Authorization'] = Array.isArray(request.headers['authorization'])
          ? request.headers['authorization'][0]
          : request.headers['authorization'];
      }
      if (request.headers['x-correlation-id']) {
        headers['x-correlation-id'] = Array.isArray(request.headers['x-correlation-id'])
          ? request.headers['x-correlation-id'][0]
          : request.headers['x-correlation-id'];
      }
      if (request.headers['cookie']) {
        headers['Cookie'] = Array.isArray(request.headers['cookie'])
          ? request.headers['cookie'][0]
          : request.headers['cookie'];
      }

      const backendResponse = await fetch(targetUrl, {
        method: request.method,
        headers,
        body: request.method !== 'GET' && request.method !== 'HEAD' ? JSON.stringify(extractBody(request)) : undefined,
        redirect: 'manual',
      });

      // Copier les en-têtes de réponse
      const responseHeaders: Record<string, string> = {};
      backendResponse.headers.forEach((value, key) => {
        if (key !== 'connection' && key !== 'transfer-encoding') {
          responseHeaders[key] = value;
        }
      });

      // Ajouter l'ID de corrélation
      const correlationId = (request as any).correlationId;
      if (correlationId) {
        responseHeaders['x-correlation-id'] = correlationId;
      }

      const body = await backendResponse.arrayBuffer();
      response.status(backendResponse.status).set(responseHeaders).send(Buffer.from(body));
    } catch (error) {
      response.status(HttpStatus.BAD_GATEWAY).json({
        status: 'error',
        error: 'Backend error',
        message: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString(),
      });
    }
  }
}
