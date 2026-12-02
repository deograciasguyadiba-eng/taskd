-- Migration 001: Initial schema for identity-service
-- Creates all tables for the identity domain

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Users table
CREATE TABLE IF NOT EXISTS identity.users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  phone VARCHAR(20),
  profession VARCHAR(100),
  is_active BOOLEAN DEFAULT TRUE,
  is_suspended BOOLEAN DEFAULT FALSE,
  is_verified BOOLEAN DEFAULT FALSE,
  email_verified BOOLEAN DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON identity.users(email);
CREATE INDEX IF NOT EXISTS idx_users_is_active ON identity.users(is_active);
CREATE INDEX IF NOT EXISTS idx_users_is_suspended ON identity.users(is_suspended);

-- User roles table (supports multiple roles per user)
CREATE TABLE IF NOT EXISTS identity.user_roles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('DELEGUER', 'COLLABORATEUR', 'ADMIN')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uk_user_roles UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON identity.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON identity.user_roles(role);

-- Profiles table (professional profiles)
CREATE TABLE IF NOT EXISTS identity.profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  title VARCHAR(80) NOT NULL CHECK (length(title) >= 3 AND length(title) <= 80),
  is_primary BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON identity.profiles(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_primary_per_user ON identity.profiles(user_id) WHERE is_primary = TRUE;

-- Experiences table (CV experiences)
CREATE TABLE IF NOT EXISTS identity.experiences (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  start_month INT CHECK (start_month BETWEEN 1 AND 12),
  start_year INT CHECK (start_year >= 1900),
  end_month INT CHECK (end_month BETWEEN 1 AND 12),
  end_year INT CHECK (end_year >= 1900),
  activity TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_experiences_user_id ON identity.experiences(user_id);

-- Skills table (referentiel de competences)
CREATE TABLE IF NOT EXISTS identity.skills (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(100) UNIQUE NOT NULL,
  category VARCHAR(50) NOT NULL CHECK (category IN ('Developpement', 'Design', 'Marketing', 'Data', 'Autre')),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_skills_category ON identity.skills(category);
CREATE INDEX IF NOT EXISTS idx_skills_is_active ON identity.skills(is_active);

-- User skills (linking users to skills)
CREATE TABLE IF NOT EXISTS identity.user_skills (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  skill_id UUID NOT NULL REFERENCES identity.skills(id) ON DELETE CASCADE,
  context TEXT,
  CONSTRAINT uk_user_skills UNIQUE (user_id, skill_id)
);

CREATE INDEX IF NOT EXISTS idx_user_skills_user_id ON identity.user_skills(user_id);

-- Sessions table
CREATE TABLE IF NOT EXISTS identity.sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  is_2fa_verified BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON identity.sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON identity.sessions(expires_at);

-- Login attempts (for brute force protection)
CREATE TABLE IF NOT EXISTS identity.login_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) NOT NULL,
  ip_address INET NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_email_created ON identity.login_attempts(email, created_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_created ON identity.login_attempts(ip_address, created_at);

-- Password reset tokens
CREATE TABLE IF NOT EXISTS identity.password_resets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON identity.password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_expires_at ON identity.password_resets(expires_at);

-- Email verification tokens
CREATE TABLE IF NOT EXISTS identity.email_verifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_user_id ON identity.email_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_email_verifications_expires_at ON identity.email_verifications(expires_at);

-- Two-factor authentication
CREATE TABLE IF NOT EXISTS identity.two_factor_secrets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE UNIQUE,
  encrypted_secret TEXT NOT NULL,
  backup_codes JSONB NOT NULL DEFAULT '[]',
  is_enabled BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Identity verification requests
CREATE TABLE IF NOT EXISTS identity.identity_verifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  document_type VARCHAR(20) NOT NULL,
  document_url TEXT,
  decision_made_by UUID REFERENCES identity.users(id),
  decision_made_at TIMESTAMPTZ,
  decision_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_verifications_user_id ON identity.identity_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_status ON identity.identity_verifications(status);

-- Audit log
CREATE TABLE IF NOT EXISTS identity.audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_id UUID REFERENCES identity.users(id),
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(50) NOT NULL,
  target_id UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON identity.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON identity.audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON identity.audit_logs(target_type, target_id);

-- Outbox table for inter-service events
CREATE TABLE IF NOT EXISTS identity.outbox (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  aggregate_type VARCHAR(50) NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type VARCHAR(100) NOT NULL,
  event_payload JSONB NOT NULL,
  idempotency_key VARCHAR(255) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outbox_created_at ON identity.outbox(created_at);
CREATE INDEX IF NOT EXISTS idx_outbox_processed ON identity.outbox(processed_at);

-- Update trigger function for updated_at columns
CREATE OR REPLACE FUNCTION identity.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply triggers to tables with updated_at
CREATE TRIGGER trigger_profiles_updated_at
  BEFORE UPDATE ON identity.profiles
  FOR EACH ROW
  EXECUTE FUNCTION identity.update_updated_at_column();

CREATE TRIGGER trigger_users_updated_at
  BEFORE UPDATE ON identity.users
  FOR EACH ROW
  EXECUTE FUNCTION identity.update_updated_at_column();

CREATE TRIGGER trigger_identity_verifications_updated_at
  BEFORE UPDATE ON identity.identity_verifications
  FOR EACH ROW
  EXECUTE FUNCTION identity.update_updated_at_column();

CREATE TRIGGER trigger_two_factor_secrets_updated_at
  BEFORE UPDATE ON identity.two_factor_secrets
  FOR EACH ROW
  EXECUTE FUNCTION identity.update_updated_at_column();
