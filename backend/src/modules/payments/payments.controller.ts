import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { PaymentsService } from './payments.service.js';
import {
  CreateEscrowSchema,
  ReleaseEscrowSchema,
  RefundEscrowSchema,
  RequestWithdrawalSchema,
  GenerateInvoiceSchema,
} from './dto/payments.dto.js';
import { Auth, Roles, Skip2FA } from '../../common/decorators/auth.decorator.js';
import type {
  CreateEscrowDto,
  ReleaseEscrowDto,
  RefundEscrowDto,
  RequestWithdrawalDto,
  GenerateInvoiceDto,
} from './dto/payments.dto.js';

@Controller('api/v1/payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  // --- Séquestre ---

  @Post('escrow')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.CREATED)
  async createEscrow(
    @Req() req: Request,
    @Body(new ZodValidationPipe(CreateEscrowSchema)) dto: CreateEscrowDto,
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.createEscrow(dto.missionId, userId, dto.missionId, dto.amount);
  }

  @Post('escrow/release')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.OK)
  async releaseEscrow(
    @Req() req: Request,
    @Body(new ZodValidationPipe(ReleaseEscrowSchema)) dto: ReleaseEscrowDto,
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.releaseEscrow(dto.missionId, userId);
  }

  @Post('escrow/refund')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.OK)
  async refundEscrow(
    @Req() req: Request,
    @Body(new ZodValidationPipe(RefundEscrowSchema)) dto: RefundEscrowDto,
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.refundEscrow(dto.missionId, userId, dto.reason);
  }

  // --- Portefeuille ---

  @Get('wallet/balance')
  @Auth()
  @Skip2FA()
  async getWalletBalance(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.paymentsService.getWalletBalance(userId);
  }

  @Get('wallet/transactions')
  @Auth()
  @Skip2FA()
  async getWalletTransactions(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.getWalletTransactions(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  // --- Retraits ---

  @Post('withdrawals')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.CREATED)
  async requestWithdrawal(
    @Req() req: Request,
    @Body(new ZodValidationPipe(RequestWithdrawalSchema)) dto: RequestWithdrawalDto,
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.requestWithdrawal(userId, dto.amount, dto.provider, dto.phoneNumber);
  }

  @Get('withdrawals')
  @Auth()
  @Skip2FA()
  async getWithdrawals(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.getWithdrawals(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  // --- Factures ---

  @Get('invoices')
  @Auth()
  @Skip2FA()
  async getInvoices(
    @Req() req: Request,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.getInvoices(userId, parseInt(page, 10), parseInt(limit, 10));
  }

  @Post('invoices/generate')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.CREATED)
  async generateInvoice(
    @Req() req: Request,
    @Body(new ZodValidationPipe(GenerateInvoiceSchema)) dto: GenerateInvoiceDto,
  ) {
    const userId = (req as any).user.id;
    return this.paymentsService.generateInvoice(dto.missionId, userId);
  }

  // --- Fournisseurs de paiement ---

  @Get('providers')
  @Auth()
  @Skip2FA()
  async getPaymentProviders() {
    return this.paymentsService.getPaymentProviders();
  }

  // --- Webhook (public, pas d'authentification session) ---

  @Post('webhooks/:provider')
  @HttpCode(HttpStatus.OK)
  async paymentWebhook(
    @Param('provider') provider: string,
    @Body() payload: any,
    @Req() req: Request,
  ) {
    const signature = req.headers['x-signature'] as string;
    if (!signature) {
      throw new NotFoundException('Signature manquante');
    }

    // Vérifier la signature (en sandbox, toujours valide)
    // En production, utiliser la méthode verifyWebhookSignature du provider approprié

    return { received: true, provider, timestamp: new Date().toISOString() };
  }
}
