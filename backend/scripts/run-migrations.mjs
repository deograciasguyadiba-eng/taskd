#!/usr/bin/env node
/**
 * Script de migration de base de données pour TaskD
 * Exécute les fichiers SQL de migration dans l'ordre de version
 */

import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';

const { Client } = pg;

const MIGRATIONS_DIR = path.join(process.cwd(), 'src', 'database', 'migrations');

async function getDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL environment variable is required');
  }
  return url;
}

async function ensureMigrationTable(client) {
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS identity;
    CREATE TABLE IF NOT EXISTS identity.schema_migrations (
      version VARCHAR(50) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      executed_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
}

async function getExecutedMigrations(client) {
  const result = await client.query('SELECT version FROM identity.schema_migrations ORDER BY version');
  return new Set(result.rows.map((row) => row.version));
}

async function getMigrationFiles() {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  return files;
}

function extractVersion(filename) {
  // Extract version number from filename like "001_init.sql" or "002_full_schemas.sql"
  const match = filename.match(/^(\d+)_/);
  return match ? match[1] : null;
}

function extractName(filename) {
  // Extract name from filename like "001_init.sql" -> "init"
  const match = filename.match(/^\d+_(.+)\.sql$/);
  return match ? match[1] : filename;
}

async function runMigration(client, filename) {
  const filePath = path.join(MIGRATIONS_DIR, filename);
  const sql = fs.readFileSync(filePath, 'utf8');

  const version = extractVersion(filename);
  const name = extractName(filename);

  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query(
      'INSERT INTO identity.schema_migrations (version, name, executed_at) VALUES ($1, $2, NOW())',
      [version, name]
    );
    await client.query('COMMIT');
    console.log(`[OK] Migration ${filename} appliquée`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(`[ERREUR] Échec de la migration ${filename}:`, error.message);
    throw error;
  }
}

async function main() {
  const databaseUrl = await getDatabaseUrl();
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await ensureMigrationTable(client);
    const executed = await getExecutedMigrations(client);
    const files = await getMigrationFiles();

    let pendingCount = 0;
    for (const filename of files) {
      const version = extractVersion(filename);
      if (executed.has(version)) {
        console.log(`[SKIP] Migration ${filename} déjà appliquée`);
        continue;
      }
      await runMigration(client, filename);
      pendingCount++;
    }

    if (pendingCount === 0) {
      console.log('Aucune migration en attente.');
    } else {
      console.log(`${pendingCount} migration(s) appliquée(s) avec succès.`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error('Erreur fatale lors de la migration:', error);
  process.exit(1);
});
