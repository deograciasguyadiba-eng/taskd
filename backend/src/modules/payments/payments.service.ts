import { Injectable, Logger, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { ConfigService } from '../../config/config.service.js';
import { PaymentProvider } from './providers/payment-provider.interface.js';
import { SandboxPaymentProvider } from './providers/sandbox-payment.provider.js';

/**
 * Service de paiement TaskD.
 * Gère le séquestre, les portefeuilles, les retraits, les factures et les commissions.
 * Aucune donnée de paiement réel n'est stockée (pas de numéros de carte, etc.)
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private provider: PaymentProvider;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
  ) {
    this.provider = new SandboxPaymentProvider();
  }

  // ============================================================
  // SÉQUESTRE (ESCROW)
  // ============================================================

  async createEscrow(missionId: string, payerId: string, payeeId: string, amount: number) {
    // Vérifier que la mission existe et est validée
    const mission = await this.databaseService.query(
      `SELECT m.id, m.status, o.delegueur_id, m.collaborator_id
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE m.id = $1`,
      [missionId],
    );

    if (mission.rows.length === 0) {
      throw new NotFoundException('Mission introuvable');
    }

    const m = mission.rows[0];
    if (m.status !== 'validated') {
      throw new ConflictException('La mission doit être validée avant de créer un séquestre');
    }

    // Vérifier que le payeur est le délégueur
    if (m.delegueur_id !== payerId) {
      throw new BadRequestException('Seul le délégueur peut créer un séquestre');
    }

    // Vérifier qu'il n'y a pas déjà un séquestre pour cette mission
    const existing = await this.databaseService.query(
      `SELECT id FROM payments.escrows WHERE mission_id = $1`,
      [missionId],
    );
    if (existing.rows.length > 0) {
      throw new ConflictException('Un séquestre existe déjà pour cette mission');
    }

    return this.databaseService.transaction(async (client) => {
      // Appeler le fournisseur de paiement
      const payerWallet = await this.databaseService.query(
        `SELECT phone FROM identity.users WHERE id = $1`,
        [payerId],
      );
      const phoneNumber = payerWallet.rows[0]?.phone;
      if (!phoneNumber) {
        throw new BadRequestException('Le payeur doit avoir un numéro de téléphone renseigné');
      }

      const providerResult = await this.provider.depositEscrow(amount, phoneNumber, `escrow_${missionId}`);

      // Créer le séquestre en base
      const escrowResult = await client.query(
        `INSERT INTO payments.escrows (mission_id, payer_id, payee_id, amount, status, deposited_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW(), NOW())
         RETURNING id, mission_id, payer_id, payee_id, amount, status, deposited_at, created_at, updated_at`,
        [missionId, payerId, payeeId, amount, 'held'],
      );

      // Créer la transaction associée
      await client.query(
        `INSERT INTO payments.transactions (type, amount, currency, from_user_id, to_user_id, mission_id, reference_id, status, provider_transaction_id, created_at, updated_at)
         VALUES ('escrow_deposit', $1, 'XOF', $2, $3, $4, $5, 'completed', $6, NOW(), NOW())`,
        [amount, payerId, payeeId, missionId, `escrow_${missionId}`, providerResult.providerTransactionId],
      );

      // Débiter le portefeuille du payeur
      await this.debitWallet(client, payerId, amount, `Séquestre mission ${missionId}`);

      // Créer l'audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [payerId, 'ESCROW_CREATED', 'escrow', escrowResult.rows[0].id, JSON.stringify({ missionId, amount })],
      );

      const escrow = escrowResult.rows[0];
      return {
        id: escrow.id,
        missionId: escrow.mission_id,
        payerId: escrow.payer_id,
        payeeId: escrow.payee_id,
        amount: escrow.amount,
        status: escrow.status,
        providerTransactionId: providerResult.providerTransactionId,
        createdAt: escrow.created_at,
      };
    });
  }

  async releaseEscrow(missionId: string, delegueurId: string) {
    const escrow = await this.databaseService.query(
      `SELECT id, payer_id, payee_id, amount, status FROM payments.escrows WHERE mission_id = $1`,
      [missionId],
    );

    if (escrow.rows.length === 0) {
      throw new NotFoundException('Séquestre introuvable pour cette mission');
    }

    const e = escrow.rows[0];
    if (e.payer_id !== delegueurId) {
      throw new BadRequestException('Seul le délégueur peut libérer les fonds');
    }
    if (e.status !== 'held') {
      throw new ConflictException('Le séquestre est déjà traité');
    }

    // Vérifier que la mission est validée
    const mission = await this.databaseService.query(
      `SELECT status FROM execution.missions WHERE id = $1`,
      [missionId],
    );
    if (mission.rows[0].status !== 'validated') {
      throw new ConflictException('La mission doit être validée avant de libérer les fonds');
    }

    return this.databaseService.transaction(async (client) => {
      const payeeWallet = await this.databaseService.query(
        `SELECT phone FROM identity.users WHERE id = $1`,
        [e.payee_id],
      );
      const phoneNumber = payeeWallet.rows[0]?.phone;
      if (!phoneNumber) {
        throw new BadRequestException('Le bénéficiaire doit avoir un numéro de téléphone renseigné');
      }

      const providerResult = await this.provider.releaseEscrow(e.amount, phoneNumber, `release_${missionId}`);

      await client.query(
        `UPDATE payments.escrows SET status = 'released', released_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [e.id],
      );

      // Créditer le portefeuille du bénéficiaire
      await this.creditWallet(client, e.payee_id, e.amount, `Libération séquestre mission ${missionId}`);

      // Créer la transaction
      await client.query(
        `INSERT INTO payments.transactions (type, amount, currency, from_user_id, to_user_id, mission_id, reference_id, status, provider_transaction_id, created_at, updated_at)
         VALUES ('escrow_release', $1, 'XOF', $2, $3, $4, $5, 'completed', $6, NOW(), NOW())`,
        [e.amount, e.payer_id, e.payee_id, missionId, `release_${missionId}`, providerResult.providerTransactionId],
      );

      // Calculer et enregistrer la commission (10%)
      const commissionAmount = Math.round(e.amount * 0.10);
      if (commissionAmount > 0) {
        const txResult = await client.query(
          `SELECT id FROM payments.transactions WHERE mission_id = $1 AND type = 'escrow_release' ORDER BY created_at DESC LIMIT 1`,
          [missionId],
        );
        if (txResult.rows.length > 0) {
          await client.query(
            `INSERT INTO payments.commissions (transaction_id, amount, rate, currency, created_at)
             VALUES ($1, $2, 10, 'XOF', NOW())`,
            [txResult.rows[0].id, commissionAmount],
          );
        }
      }

      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [delegueurId, 'ESCROW_RELEASED', 'escrow', e.id, JSON.stringify({ missionId, amount: e.amount })],
      );

      return {
        id: e.id,
        missionId,
        status: 'released',
        amount: e.amount,
        payeeId: e.payee_id,
        releasedAt: new Date(),
      };
    });
  }

  async refundEscrow(missionId: string, delegueurId: string, reason: string) {
    const escrow = await this.databaseService.query(
      `SELECT id, payer_id, payee_id, amount, status FROM payments.escrows WHERE mission_id = $1`,
      [missionId],
    );

    if (escrow.rows.length === 0) {
      throw new NotFoundException('Séquestre introuvable pour cette mission');
    }

    const e = escrow.rows[0];
    if (e.payer_id !== delegueurId) {
      throw new BadRequestException('Seul le délégueur peut demander un remboursement');
    }
    if (e.status !== 'held') {
      throw new ConflictException('Le séquestre ne peut pas être remboursé dans son état actuel');
    }

    return this.databaseService.transaction(async (client) => {
      const payerWallet = await this.databaseService.query(
        `SELECT phone FROM identity.users WHERE id = $1`,
        [e.payer_id],
      );
      const phoneNumber = payerWallet.rows[0]?.phone;
      if (!phoneNumber) {
        throw new BadRequestException('Le payeur doit avoir un numéro de téléphone renseigné');
      }

      const providerResult = await this.provider.refundEscrow(e.amount, phoneNumber, `refund_${missionId}`);

      await client.query(
        `UPDATE payments.escrows SET status = 'refunded', refunded_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [e.id],
      );

      // Recréditer le portefeuille du payeur
      await this.creditWallet(client, e.payer_id, e.amount, `Remboursement séquestre mission ${missionId}: ${reason}`);

      // Créer la transaction
      await client.query(
        `INSERT INTO payments.transactions (type, amount, currency, from_user_id, to_user_id, mission_id, reference_id, status, provider_transaction_id, created_at, updated_at)
         VALUES ('refund', $1, 'XOF', $2, $3, $4, $5, 'completed', $6, NOW(), NOW())`,
        [e.amount, e.payer_id, e.payer_id, missionId, `refund_${missionId}`, providerResult.providerTransactionId],
      );

      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [delegueurId, 'ESCROW_REFUNDED', 'escrow', e.id, JSON.stringify({ missionId, amount: e.amount, reason })],
      );

      return {
        id: e.id,
        missionId,
        status: 'refunded',
        amount: e.amount,
        refundedAt: new Date(),
      };
    });
  }

  // ============================================================
  // PORTEFEUILLE (WALLET)
  // ============================================================

  async getWalletBalance(userId: string) {
    let wallet = await this.databaseService.query(
      `SELECT id, balance, currency, created_at, updated_at FROM payments.wallets WHERE user_id = $1`,
      [userId],
    );

    if (wallet.rows.length === 0) {
      // Créer le portefeuille s'il n'existe pas
      const created = await this.databaseService.query(
        `INSERT INTO payments.wallets (user_id, balance, currency, created_at, updated_at)
         VALUES ($1, 0, 'XOF', NOW(), NOW())
         RETURNING id, balance, currency, created_at, updated_at`,
        [userId],
      );
      return { userId, balance: 0, currency: 'XOF', createdAt: created.rows[0].created_at, updatedAt: created.rows[0].updated_at };
    }

    const w = wallet.rows[0];
    return { userId, balance: w.balance, currency: w.currency, createdAt: w.created_at, updatedAt: w.updated_at };
  }

  async getWalletTransactions(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const result = await this.databaseService.query(
      `SELECT id, type, amount, currency, from_user_id, to_user_id, mission_id, reference_id, status, provider_transaction_id, created_at
       FROM payments.transactions
       WHERE from_user_id = $1 OR to_user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM payments.transactions WHERE from_user_id = $1 OR to_user_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        type: row.type,
        amount: row.amount,
        currency: row.currency,
        fromUserId: row.from_user_id,
        toUserId: row.to_user_id,
        missionId: row.mission_id,
        referenceId: row.reference_id,
        status: row.status,
        providerTransactionId: row.provider_transaction_id,
        createdAt: row.created_at,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private async creditWallet(client: any, userId: string, amount: number, description: string) {
    await client.query(
      `UPDATE payments.wallets SET balance = balance + $1, updated_at = NOW() WHERE user_id = $2`,
      [amount, userId],
    );
  }

  private async debitWallet(client: any, userId: string, amount: number, description: string) {
    const wallet = await client.query(
      `SELECT balance FROM payments.wallets WHERE user_id = $1`,
      [userId],
    );
    if (wallet.rows.length === 0 || wallet.rows[0].balance < amount) {
      throw new BadRequestException('Solde insuffisant');
    }
    await client.query(
      `UPDATE payments.wallets SET balance = balance - $1, updated_at = NOW() WHERE user_id = $2`,
      [amount, userId],
    );
  }

  // ============================================================
  // RETRAITS (WITHDRAWALS)
  // ============================================================

  async requestWithdrawal(userId: string, amount: number, provider: string, phoneNumber: string) {
    // Vérifier le solde
    const wallet = await this.databaseService.query(
      `SELECT balance FROM payments.wallets WHERE user_id = $1`,
      [userId],
    );
    if (wallet.rows.length === 0 || wallet.rows[0].balance < amount) {
      throw new BadRequestException('Solde insuffisant pour ce retrait');
    }

    return this.databaseService.transaction(async (client) => {
      const withdrawalResult = await client.query(
        `INSERT INTO payments.withdrawals (user_id, amount, currency, provider, phone_number, status, created_at, updated_at)
         VALUES ($1, $2, 'XOF', $3, $4, 'pending', NOW(), NOW())
         RETURNING id, user_id, amount, provider, phone_number, status, created_at, updated_at`,
        [userId, amount, provider, phoneNumber],
      );

      // Déduire du portefeuille (le retrait passe en "processing" quand le fournisseur confirme)
      await client.query(
        `UPDATE payments.wallets SET balance = balance - $1, updated_at = NOW() WHERE user_id = $2`,
        [amount, userId],
      );

      // Appeler le fournisseur
      const providerResult = await this.provider.withdraw(amount, phoneNumber, `withdraw_${withdrawalResult.rows[0].id}`);

      await client.query(
        `UPDATE payments.withdrawals SET status = $1, provider_reference = $2, updated_at = NOW() WHERE id = $3`,
        ['processing', providerResult.providerTransactionId, withdrawalResult.rows[0].id],
      );

      // Créer la transaction
      await client.query(
        `INSERT INTO payments.transactions (type, amount, currency, from_user_id, reference_id, status, provider_transaction_id, created_at, updated_at)
         VALUES ('withdrawal', $1, 'XOF', $2, $3, 'completed', $4, NOW(), NOW())`,
        [amount, userId, `withdraw_${withdrawalResult.rows[0].id}`, providerResult.providerTransactionId],
      );

      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'WITHDRAWAL_REQUESTED', 'withdrawal', withdrawalResult.rows[0].id, JSON.stringify({ amount, provider, phoneNumber })],
      );

      const w = withdrawalResult.rows[0];
      return {
        id: w.id,
        userId: w.user_id,
        amount: w.amount,
        provider: w.provider,
        phoneNumber: w.phone_number,
        status: 'processing',
        providerReference: providerResult.providerTransactionId,
        createdAt: w.created_at,
      };
    });
  }

  async getWithdrawals(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const result = await this.databaseService.query(
      `SELECT id, amount, currency, provider, phone_number, status, provider_reference, created_at, updated_at
       FROM payments.withdrawals
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM payments.withdrawals WHERE user_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        amount: row.amount,
        currency: row.currency,
        provider: row.provider,
        phoneNumber: row.phone_number,
        status: row.status,
        providerReference: row.provider_reference,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  // ============================================================
  // FACTURES (INVOICES)
  // ============================================================

  async getInvoices(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const result = await this.databaseService.query(
      `SELECT id, invoice_number, user_id, mission_id, amount_ht, amount_ttc, tax_rate, currency, status, issued_at, paid_at, created_at, updated_at
       FROM payments.invoices
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM payments.invoices WHERE user_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        invoiceNumber: row.invoice_number,
        userId: row.user_id,
        missionId: row.mission_id,
        amountHt: row.amount_ht,
        amountTtc: row.amount_ttc,
        taxRate: row.tax_rate,
        currency: row.currency,
        status: row.status,
        issuedAt: row.issued_at,
        paidAt: row.paid_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async generateInvoice(missionId: string, userId: string) {
    const mission = await this.databaseService.query(
      `SELECT m.id, o.delegueur_id, m.collaborator_id
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE m.id = $1`,
      [missionId],
    );

    if (mission.rows.length === 0) {
      throw new NotFoundException('Mission introuvable');
    }

    const m = mission.rows[0];
    const invoiceUserId = m.delegueur_id === userId ? m.delegueur_id : m.collaborator_id;
    if (invoiceUserId !== userId) {
      throw new BadRequestException('Vous ne pouvez générer une facture que pour vos propres missions');
    }

    // Récupérer le montant du séquestre
    const escrow = await this.databaseService.query(
      `SELECT amount FROM payments.escrows WHERE mission_id = $1 AND status = 'released'`,
      [missionId],
    );

    if (escrow.rows.length === 0) {
      throw new NotFoundException('Aucun séquestre libéré trouvé pour cette mission');
    }

    const amount = escrow.rows[0].amount;
    const taxRate = 18;
    const amountHt = Math.round(amount / (1 + taxRate / 100));
    const amountTtc = amount;

    const invoiceNumber = `INV-${missionId.substring(0, 8)}-${Date.now()}`;

    const result = await this.databaseService.query(
      `INSERT INTO payments.invoices (invoice_number, user_id, mission_id, amount_ht, amount_ttc, tax_rate, currency, status, issued_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'XOF', 'issued', NOW(), NOW(), NOW())
       RETURNING id, invoice_number, user_id, mission_id, amount_ht, amount_ttc, tax_rate, currency, status, issued_at, created_at, updated_at`,
      [invoiceNumber, invoiceUserId, missionId, amountHt, amountTtc, taxRate],
    );

    const inv = result.rows[0];
    return {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      userId: inv.user_id,
      missionId: inv.mission_id,
      amountHt: inv.amount_ht,
      amountTtc: inv.amount_ttc,
      taxRate: inv.tax_rate,
      currency: inv.currency,
      status: inv.status,
      issuedAt: inv.issued_at,
      createdAt: inv.created_at,
    };
  }

  // ============================================================
  // CONFIGURATION FOURNISSEURS
  // ============================================================

  async getPaymentProviders() {
    const result = await this.databaseService.query(
      `SELECT id, name, is_active, is_sandbox, config, created_at, updated_at FROM payments.payment_providers ORDER BY name`,
    );
    return result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      isActive: row.is_active,
      isSandbox: row.is_sandbox,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }
}
