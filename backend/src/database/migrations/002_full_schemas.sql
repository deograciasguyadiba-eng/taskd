-- Migration 002: Complete schemas for all domains (offer, execution, payments, communication)
-- This migration adds all tables referenced by the codebase but missing from 001_init.sql
-- Existing migration 001_init.sql is preserved unchanged.

-- Enable UUID extension for all schemas
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- SCHEMA: offer
-- ============================================================
CREATE SCHEMA IF NOT EXISTS offer;

-- Offres
CREATE TABLE IF NOT EXISTS offer.offers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  delegueur_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  budget_min INTEGER NOT NULL CHECK (budget_min >= 0),
  budget_max INTEGER NOT NULL CHECK (budget_max > budget_min),
  currency VARCHAR(3) DEFAULT 'XOF',
  deadline TIMESTAMPTZ NOT NULL,
  visibility VARCHAR(20) DEFAULT 'public' CHECK (visibility IN ('public', 'invitation')),
  status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'in_selection', 'assigned', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offers_delegueur_id ON offer.offers(delegueur_id);
CREATE INDEX IF NOT EXISTS idx_offers_status ON offer.offers(status);
CREATE INDEX IF NOT EXISTS idx_offers_visibility ON offer.offers(visibility);
CREATE INDEX IF NOT EXISTS idx_offers_created_at ON offer.offers(created_at);

-- Tâches liées aux offres
CREATE TABLE IF NOT EXISTS offer.tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  offer_id UUID NOT NULL REFERENCES offer.offers(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  budget_min INTEGER NOT NULL CHECK (budget_min >= 0),
  budget_max INTEGER NOT NULL CHECK (budget_max > budget_min),
  deadline TIMESTAMPTZ NOT NULL,
  status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'in_selection', 'assigned', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_offer_id ON offer.tasks(offer_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON offer.tasks(status);

-- Liens tâche-compétence
CREATE TABLE IF NOT EXISTS offer.task_skills (
  task_id UUID NOT NULL REFERENCES offer.tasks(id) ON DELETE CASCADE,
  skill_id UUID NOT NULL REFERENCES identity.skills(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, skill_id)
);

CREATE INDEX IF NOT EXISTS idx_task_skills_skill_id ON offer.task_skills(skill_id);

-- Compétences requises pour une offre (niveaux)
CREATE TABLE IF NOT EXISTS offer.offer_skills (
  offer_id UUID NOT NULL REFERENCES offer.offers(id) ON DELETE CASCADE,
  skill_id UUID NOT NULL REFERENCES identity.skills(id) ON DELETE CASCADE,
  level_required VARCHAR(20) NOT NULL CHECK (level_required IN ('débutant', 'intermédiaire', 'avancé', 'expert')),
  is_required BOOLEAN DEFAULT TRUE,
  PRIMARY KEY (offer_id, skill_id)
);

CREATE INDEX IF NOT EXISTS idx_offer_skills_skill_id ON offer.offer_skills(skill_id);

-- Candidatures
CREATE TABLE IF NOT EXISTS offer.applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES offer.tasks(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  message TEXT,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'shortlisted', 'rejected', 'hired')),
  quiz_score INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uk_application UNIQUE (task_id, collaborator_id)
);

CREATE INDEX IF NOT EXISTS idx_applications_task_id ON offer.applications(task_id);
CREATE INDEX IF NOT EXISTS idx_applications_collaborator_id ON offer.applications(collaborator_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON offer.applications(status);

-- Quiz
CREATE TABLE IF NOT EXISTS offer.quizzes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES offer.tasks(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  passing_score INTEGER DEFAULT 70 CHECK (passing_score >= 0 AND passing_score <= 100),
  time_limit_minutes INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quizzes_task_id ON offer.quizzes(task_id);

-- Questions de quiz
CREATE TABLE IF NOT EXISTS offer.quiz_questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  quiz_id UUID NOT NULL REFERENCES offer.quizzes(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_order INTEGER NOT NULL,
  points INTEGER DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_id ON offer.quiz_questions(quiz_id);

-- Options de réponse
CREATE TABLE IF NOT EXISTS offer.quiz_options (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  question_id UUID NOT NULL REFERENCES offer.quiz_questions(id) ON DELETE CASCADE,
  option_text TEXT NOT NULL,
  is_correct BOOLEAN DEFAULT FALSE,
  option_order INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quiz_options_question_id ON offer.quiz_options(question_id);

-- Tentatives de quiz
CREATE TABLE IF NOT EXISTS offer.quiz_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  quiz_id UUID NOT NULL REFERENCES offer.quizzes(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  answers JSONB NOT NULL DEFAULT '{}',
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_quiz_id ON offer.quiz_attempts(quiz_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_collaborator_id ON offer.quiz_attempts(collaborator_id);

-- Trigger for updated_at on offer tables
CREATE OR REPLACE FUNCTION offer.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER trigger_offers_updated_at
  BEFORE UPDATE ON offer.offers
  FOR EACH ROW
  EXECUTE FUNCTION offer.update_updated_at_column();

CREATE TRIGGER trigger_tasks_updated_at
  BEFORE UPDATE ON offer.tasks
  FOR EACH ROW
  EXECUTE FUNCTION offer.update_updated_at_column();

-- ============================================================
-- SCHEMA: execution
-- ============================================================
CREATE SCHEMA IF NOT EXISTS execution;

-- Missions
CREATE TABLE IF NOT EXISTS execution.missions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES offer.tasks(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  status VARCHAR(20) DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'delivered', 'under_revision', 'validated', 'closed', 'cancelled', 'disputed')),
  started_at TIMESTAMPTZ DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  validated_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_missions_task_id ON execution.missions(task_id);
CREATE INDEX IF NOT EXISTS idx_missions_collaborator_id ON execution.missions(collaborator_id);
CREATE INDEX IF NOT EXISTS idx_missions_status ON execution.missions(status);

-- Livraisons
CREATE TABLE IF NOT EXISTS execution.deliveries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  mission_id UUID NOT NULL REFERENCES execution.missions(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  files JSONB DEFAULT '[]',
  delivered_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deliveries_mission_id ON execution.deliveries(mission_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_collaborator_id ON execution.deliveries(collaborator_id);

-- Révisions
CREATE TABLE IF NOT EXISTS execution.revisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id UUID NOT NULL REFERENCES execution.deliveries(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revisions_delivery_id ON execution.revisions(delivery_id);
CREATE INDEX IF NOT EXISTS idx_revisions_requested_by ON execution.revisions(requested_by);

-- Avis
CREATE TABLE IF NOT EXISTS execution.reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  mission_id UUID NOT NULL REFERENCES execution.missions(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  target_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uk_review UNIQUE (mission_id, author_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_mission_id ON execution.reviews(mission_id);
CREATE INDEX IF NOT EXISTS idx_reviews_target_id ON execution.reviews(target_id);
CREATE INDEX IF NOT EXISTS idx_reviews_author_id ON execution.reviews(author_id);

-- Litiges
CREATE TABLE IF NOT EXISTS execution.disputes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  mission_id UUID NOT NULL REFERENCES execution.missions(id) ON DELETE CASCADE,
  opened_by UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status VARCHAR(20) DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'closed')),
  decision_made_by UUID REFERENCES identity.users(id),
  decision_made_at TIMESTAMPTZ,
  decision_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_disputes_mission_id ON execution.disputes(mission_id);
CREATE INDEX IF NOT EXISTS idx_disputes_opened_by ON execution.disputes(opened_by);
CREATE INDEX IF NOT EXISTS idx_disputes_status ON execution.disputes(status);

-- Signalements
CREATE TABLE IF NOT EXISTS execution.reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reporter_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('user', 'offer', 'task', 'mission', 'message')),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_reporter_id ON execution.reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_reports_target ON execution.reports(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON execution.reports(status);

-- Trigger for updated_at on execution tables
CREATE OR REPLACE FUNCTION execution.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER trigger_missions_updated_at
  BEFORE UPDATE ON execution.missions
  FOR EACH ROW
  EXECUTE FUNCTION execution.update_updated_at_column();

CREATE TRIGGER trigger_disputes_updated_at
  BEFORE UPDATE ON execution.disputes
  FOR EACH ROW
  EXECUTE FUNCTION execution.update_updated_at_column();

-- ============================================================
-- SCHEMA: payments
-- ============================================================
CREATE SCHEMA IF NOT EXISTS payments;

-- Transactions financières
CREATE TABLE IF NOT EXISTS payments.transactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  type VARCHAR(20) NOT NULL CHECK (type IN ('escrow_deposit', 'escrow_release', 'refund', 'commission', 'wallet_credit', 'wallet_debit', 'withdrawal')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) DEFAULT 'XOF',
  from_user_id UUID REFERENCES identity.users(id),
  to_user_id UUID REFERENCES identity.users(id),
  mission_id UUID REFERENCES execution.missions(id),
  reference_id UUID,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
  provider_transaction_id VARCHAR(255),
  provider_response JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_type ON payments.transactions(type);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON payments.transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_reference_id ON payments.transactions(reference_id);
CREATE INDEX IF NOT EXISTS idx_transactions_from_user ON payments.transactions(from_user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to_user ON payments.transactions(to_user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_mission ON payments.transactions(mission_id);

-- Séquestre
CREATE TABLE IF NOT EXISTS payments.escrows (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  mission_id UUID NOT NULL REFERENCES execution.missions(id) ON DELETE CASCADE,
  payer_id UUID NOT NULL REFERENCES identity.users(id),
  payee_id UUID NOT NULL REFERENCES identity.users(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) DEFAULT 'XOF',
  status VARCHAR(20) DEFAULT 'held' CHECK (status IN ('held', 'released', 'refunded', 'disputed')),
  deposited_at TIMESTAMPTZ DEFAULT NOW(),
  released_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_escrows_mission_id ON payments.escrows(mission_id);
CREATE INDEX IF NOT EXISTS idx_escrows_payer_id ON payments.escrows(payer_id);
CREATE INDEX IF NOT EXISTS idx_escrows_payee_id ON payments.escrows(payee_id);
CREATE INDEX IF NOT EXISTS idx_escrows_status ON payments.escrows(status);

-- Portefeuilles
CREATE TABLE IF NOT EXISTS payments.wallets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE UNIQUE,
  balance INTEGER DEFAULT 0 CHECK (balance >= 0),
  currency VARCHAR(3) DEFAULT 'XOF',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON payments.wallets(user_id);

-- Retraits
CREATE TABLE IF NOT EXISTS payments.withdrawals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) DEFAULT 'XOF',
  provider VARCHAR(50) NOT NULL,
  phone_number VARCHAR(20) NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')),
  provider_reference VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_withdrawals_user_id ON payments.withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON payments.withdrawals(status);

-- Factures
CREATE TABLE IF NOT EXISTS payments.invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_number VARCHAR(50) UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  mission_id UUID REFERENCES execution.missions(id),
  amount_ht INTEGER NOT NULL,
  amount_ttc INTEGER NOT NULL,
  tax_rate INTEGER DEFAULT 18,
  currency VARCHAR(3) DEFAULT 'XOF',
  status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'cancelled')),
  issued_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_user_id ON payments.invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_mission_id ON payments.invoices(mission_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON payments.invoices(status);

-- Commissions plateforme
CREATE TABLE IF NOT EXISTS payments.commissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  transaction_id UUID NOT NULL REFERENCES payments.transactions(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  rate INTEGER NOT NULL,
  currency VARCHAR(3) DEFAULT 'XOF',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commissions_transaction_id ON payments.commissions(transaction_id);

-- Configuration fournisseurs de paiement
CREATE TABLE IF NOT EXISTS payments.payment_providers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(50) NOT NULL UNIQUE,
  is_active BOOLEAN DEFAULT TRUE,
  is_sandbox BOOLEAN DEFAULT TRUE,
  config JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_providers_name ON payments.payment_providers(name);

-- Trigger for updated_at on payments tables
CREATE OR REPLACE FUNCTION payments.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER trigger_escrows_updated_at
  BEFORE UPDATE ON payments.escrows
  FOR EACH ROW
  EXECUTE FUNCTION payments.update_updated_at_column();

CREATE TRIGGER trigger_wallets_updated_at
  BEFORE UPDATE ON payments.wallets
  FOR EACH ROW
  EXECUTE FUNCTION payments.update_updated_at_column();

CREATE TRIGGER trigger_withdrawals_updated_at
  BEFORE UPDATE ON payments.withdrawals
  FOR EACH ROW
  EXECUTE FUNCTION payments.update_updated_at_column();

CREATE TRIGGER trigger_invoices_updated_at
  BEFORE UPDATE ON payments.invoices
  FOR EACH ROW
  EXECUTE FUNCTION payments.update_updated_at_column();

CREATE TRIGGER trigger_payment_providers_updated_at
  BEFORE UPDATE ON payments.payment_providers
  FOR EACH ROW
  EXECUTE FUNCTION payments.update_updated_at_column();

-- ============================================================
-- SCHEMA: communication
-- ============================================================
CREATE SCHEMA IF NOT EXISTS communication;

-- Conversations
CREATE TABLE IF NOT EXISTS communication.conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  type VARCHAR(20) DEFAULT 'direct' CHECK (type IN ('direct', 'group')),
  title VARCHAR(200),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_type ON communication.conversations(type);

-- Participants de conversation
CREATE TABLE IF NOT EXISTS communication.conversation_participants (
  conversation_id UUID NOT NULL REFERENCES communication.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  last_read_at TIMESTAMPTZ,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user_id ON communication.conversation_participants(user_id);

-- Messages
CREATE TABLE IF NOT EXISTS communication.messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id UUID NOT NULL REFERENCES communication.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  message_type VARCHAR(20) DEFAULT 'text' CHECK (message_type IN ('text', 'file', 'system')),
  files JSONB DEFAULT '[]',
  is_read BOOLEAN DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON communication.messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender_id ON communication.messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON communication.messages(created_at);
CREATE INDEX IF NOT EXISTS idx_messages_is_read ON communication.messages(is_read);

-- Pièces jointes de messages
CREATE TABLE IF NOT EXISTS communication.message_attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  message_id UUID NOT NULL REFERENCES communication.messages(id) ON DELETE CASCADE,
  file_url TEXT NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_type VARCHAR(100) NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_message_attachments_message_id ON communication.message_attachments(message_id);

-- Notifications
CREATE TABLE IF NOT EXISTS communication.notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  data JSONB DEFAULT '{}',
  is_read BOOLEAN DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON communication.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON communication.notifications(is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON communication.notifications(created_at);

-- Préférences de notification
CREATE TABLE IF NOT EXISTS communication.notification_preferences (
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE PRIMARY KEY,
  email_enabled BOOLEAN DEFAULT TRUE,
  sms_enabled BOOLEAN DEFAULT FALSE,
  push_enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Contenus pages statiques
CREATE TABLE IF NOT EXISTS communication.content_pages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug VARCHAR(100) UNIQUE NOT NULL,
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  is_published BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Témoignages
CREATE TABLE IF NOT EXISTS communication.testimonials (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES identity.users(id),
  content TEXT NOT NULL,
  rating INTEGER CHECK (rating >= 1 AND rating <= 5),
  is_approved BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_testimonials_user_id ON communication.testimonials(user_id);
CREATE INDEX IF NOT EXISTS idx_testimonials_is_approved ON communication.testimonials(is_approved);

-- Partenaires
CREATE TABLE IF NOT EXISTS communication.partners (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(200) NOT NULL,
  logo_url TEXT,
  website_url TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table de versioning des migrations
CREATE TABLE IF NOT EXISTS identity.schema_migrations (
  version VARCHAR(50) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  executed_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO identity.schema_migrations (version, name) VALUES ('001', 'initial_identity_schema') ON CONFLICT (version) DO NOTHING;
INSERT INTO identity.schema_migrations (version, name) VALUES ('002', 'full_schemas_all_domains') ON CONFLICT (version) DO NOTHING;

-- ============================================================
-- Données de démonstration (seed)
-- ============================================================

-- Compétences de référence
INSERT INTO identity.skills (name, category, is_active, created_at) VALUES
  ('Développement Web', 'Developpement', TRUE, NOW()),
  ('Développement Mobile', 'Developpement', TRUE, NOW()),
  ('Design Graphique', 'Design', TRUE, NOW()),
  ('Design UX/UI', 'Design', TRUE, NOW()),
  ('Marketing Digital', 'Marketing', TRUE, NOW()),
  ('Community Management', 'Marketing', TRUE, NOW()),
  ('Analyse de Données', 'Data', TRUE, NOW()),
  ('Science des Données', 'Data', TRUE, NOW()),
  ('Rédaction', 'Autre', TRUE, NOW()),
  ('Traduction', 'Autre', TRUE, NOW())
ON CONFLICT (name) DO NOTHING;

-- Fournisseurs de paiement (sandbox par défaut)
INSERT INTO payments.payment_providers (name, is_active, is_sandbox, config, created_at, updated_at) VALUES
  ('MTN_MOMO', TRUE, TRUE, '{"sandbox_url": "https://sandbox.mtnmomo.com/api", "callback_url": "/api/v1/webhooks/mtn"}', NOW(), NOW()),
  ('ORANGE_MONEY', TRUE, TRUE, '{"sandbox_url": "https://sandbox.orangemoney.com/api", "callback_url": "/api/v1/webhooks/orange"}', NOW(), NOW()),
  ('MOOV_MONEY', TRUE, TRUE, '{"sandbox_url": "https://sandbox.moovmoney.com/api", "callback_url": "/api/v1/webhooks/moov"}', NOW(), NOW())
ON CONFLICT (name) DO NOTHING;

-- Contenus de page d'accueil
INSERT INTO communication.content_pages (slug, title, content, is_published, created_at, updated_at) VALUES
  ('homepage', 'Accueil', 'Bienvenue sur TaskD - La plateforme de freelancing pour lAfrique de lOuest.', TRUE, NOW(), NOW()),
  ('terms', 'Conditions Générales dUtilisation', 'Les CGU de TaskD...', TRUE, NOW(), NOW()),
  ('privacy', 'Politique de Confidentialité', 'TaskD protège vos données personnelles...', TRUE, NOW(), NOW())
ON CONFLICT (slug) DO NOTHING;
