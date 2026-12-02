import { Injectable, Logger } from '@nestjs/common';
import { PaymentProvider } from './payment-provider.interface.js';

/**
 * Implémentation sandbox du fournisseur de paiement.
 * Aucune transaction financière réelle n'est effectuée.
 * Prête pour intégration avec de vrais identifiants fournisseur (MTN, Orange, Moov).
 */
@Injectable()
export class SandboxPaymentProvider implements PaymentProvider {
  private readonly logger = new Logger(SandboxPaymentProvider.name);
  readonly name = 'SANDBOX';
  readonly isSandbox = true;

  private transactions = new Map<string, { status: string; amount: number; phoneNumber: string }>();

  async depositEscrow(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }> {
    const providerTransactionId = `sandbox_escrow_${referenceId}`;
    this.transactions.set(providerTransactionId, { status: 'completed', amount, phoneNumber });
    this.logger.log(`[SANDBOX] Dépôt séquestre: ${amount} XOF vers ${phoneNumber} (ref: ${referenceId})`);
    return { providerTransactionId, status: 'completed' };
  }

  async confirmPayment(providerTransactionId: string): Promise<{ status: string; amount: number }> {
    const tx = this.transactions.get(providerTransactionId);
    if (!tx) {
      throw new Error('Transaction fournisseur introuvable');
    }
    this.logger.log(`[SANDBOX] Confirmation paiement: ${providerTransactionId}`);
    return { status: tx.status, amount: tx.amount };
  }

  async releaseEscrow(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }> {
    const providerTransactionId = `sandbox_release_${referenceId}`;
    this.transactions.set(providerTransactionId, { status: 'completed', amount, phoneNumber });
    this.logger.log(`[SANDBOX] Libération séquestre: ${amount} XOF vers ${phoneNumber} (ref: ${referenceId})`);
    return { providerTransactionId, status: 'completed' };
  }

  async refundEscrow(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }> {
    const providerTransactionId = `sandbox_refund_${referenceId}`;
    this.transactions.set(providerTransactionId, { status: 'completed', amount, phoneNumber });
    this.logger.log(`[SANDBOX] Remboursement séquestre: ${amount} XOF vers ${phoneNumber} (ref: ${referenceId})`);
    return { providerTransactionId, status: 'completed' };
  }

  async withdraw(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }> {
    const providerTransactionId = `sandbox_withdraw_${referenceId}`;
    this.transactions.set(providerTransactionId, { status: 'completed', amount, phoneNumber });
    this.logger.log(`[SANDBOX] Retrait: ${amount} XOF vers ${phoneNumber} (ref: ${referenceId})`);
    return { providerTransactionId, status: 'completed' };
  }

  async getBalance(phoneNumber: string): Promise<{ balance: number; currency: string }> {
    this.logger.log(`[SANDBOX] Solde demandé pour ${phoneNumber}`);
    return { balance: 0, currency: 'XOF' };
  }

  verifyWebhookSignature(payload: string, signature: string): boolean {
    // En sandbox, toute signature est acceptée (à remplacer en production par une vraie vérification)
    this.logger.warn('[SANDBOX] Vérification signature webhook - mode sandbox, signature acceptée');
    return true;
  }
}
