/**
 * Interface pour les fournisseurs de paiement (MTN Mobile Money, Orange Money, etc.)
 * Implémentation sandbox par défaut - prête pour intégration réelle avec vrais identifiants.
 */
export interface PaymentProvider {
  name: string;
  isSandbox: boolean;

  /** Déposer des fonds en séquestre */
  depositEscrow(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }>;

  /** Confirmer un paiement (webhook ou vérification) */
  confirmPayment(providerTransactionId: string): Promise<{ status: string; amount: number }>;

  /** Libérer des fonds du séquestre vers le bénéficiaire */
  releaseEscrow(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }>;

  /** Rembourser un séquestre */
  refundEscrow(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }>;

  /** Retirer des fonds vers Mobile Money */
  withdraw(amount: number, phoneNumber: string, referenceId: string): Promise<{ providerTransactionId: string; status: string }>;

  /** Vérifier le solde d'un compte fournisseur */
  getBalance(phoneNumber: string): Promise<{ balance: number; currency: string }>;

  /** Vérifier la signature d'un webhook */
  verifyWebhookSignature(payload: string, signature: string): boolean;
}
