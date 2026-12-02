#!/usr/bin/env node
/**
 * Script de seed de base de données pour TaskD
 * Insère des données de démonstration pour le développement et les tests
 */

import { createClient } from 'pg';

async function getDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL environment variable is required');
  }
  return url;
}

async function main() {
  const databaseUrl = await getDatabaseUrl();
  const client = await createClient({ connectionString: databaseUrl }).connect();

  try {
    // Récupérer un skill existant
    const skills = await client.query('SELECT id, name, category FROM identity.skills WHERE is_active = TRUE LIMIT 5');
    if (skills.rows.length === 0) {
      throw new Error('Aucune compétence trouvée. Veuillez exécuter les migrations d\'abord.');
    }

    console.log(`Compétences trouvées: ${skills.rows.length}`);

    // Vérifier s'il existe déjà des utilisateurs de seed
    const existingUsers = await client.query("SELECT id FROM identity.users WHERE email = 'delegueur@taskd.test' OR email = 'collaborateur@taskd.test'");
    if (existingUsers.rows.length > 0) {
      console.log('Les données de seed existent déjà. Annulation.');
      return;
    }

    const saltRounds = 12;
    const { hash } = await import('bcryptjs');

    // Créer un utilisateur délégueur
    const delegueurPasswordHash = await hash('DelegueurPass123!', saltRounds);
    const delegueurResult = await client.query(
      `INSERT INTO identity.users (email, password_hash, first_name, last_name, phone, profession, is_active, is_suspended, is_verified, email_verified, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, FALSE, TRUE, TRUE, NOW(), NOW())
       RETURNING id, email`,
      ['delegueur@taskd.test', delegueurPasswordHash, 'Alice', 'Delegueur', '+225 01 02 03 04', 'Entrepreneur']
    );
    const delegueurId = delegueurResult.rows[0].id;

    // Créer un utilisateur collaborateur
    const collaborateurPasswordHash = await hash('CollaborateurPass123!', saltRounds);
    const collaborateurResult = await client.query(
      `INSERT INTO identity.users (email, password_hash, first_name, last_name, phone, profession, is_active, is_suspended, is_verified, email_verified, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, FALSE, TRUE, TRUE, NOW(), NOW())
       RETURNING id, email`,
      ['collaborateur@taskd.test', collaborateurPasswordHash, 'Kofi', 'Collaborateur', '+225 05 06 07 08', 'Développeur Web']
    );
    const collaborateurId = collaborateurResult.rows[0].id;

    // Créer un utilisateur admin
    const adminPasswordHash = await hash('AdminPass123!', saltRounds);
    const adminResult = await client.query(
      `INSERT INTO identity.users (email, password_hash, first_name, last_name, phone, profession, is_active, is_suspended, is_verified, email_verified, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, FALSE, TRUE, TRUE, NOW(), NOW())
       RETURNING id, email`,
      ['admin@taskd.test', adminPasswordHash, 'Admin', 'System', '+225 10 11 12 13', 'Administrateur']
    );
    const adminId = adminResult.rows[0].id;

    // Assigner les rôles
    await client.query("INSERT INTO identity.user_roles (user_id, role, created_at) VALUES ($1, 'DELEGUER', NOW())", [delegueurId]);
    await client.query("INSERT INTO identity.user_roles (user_id, role, created_at) VALUES ($1, 'COLLABORATEUR', NOW())", [collaborateurId]);
    await client.query("INSERT INTO identity.user_roles (user_id, role, created_at) VALUES ($1, 'ADMIN', NOW())", [adminId]);
    await client.query("INSERT INTO identity.user_roles (user_id, role, created_at) VALUES ($1, 'DELEGUER', NOW())", [adminId]);

    console.log('Utilisateurs de seed créés:');
    console.log(`  - Délégueur: delegueur@taskd.test (${delegueurId})`);
    console.log(`  - Collaborateur: collaborateur@taskd.test (${collaborateurId})`);
    console.log(`  - Admin: admin@taskd.test (${adminId})`);

    // Créer un portefeuille pour chaque utilisateur
    await client.query(
      `INSERT INTO payments.wallets (user_id, balance, currency, created_at, updated_at) VALUES ($1, 0, 'XOF', NOW(), NOW())`,
      [delegueurId]
    );
    await client.query(
      `INSERT INTO payments.wallets (user_id, balance, currency, created_at, updated_at) VALUES ($1, 0, 'XOF', NOW(), NOW())`,
      [collaborateurId]
    );
    await client.query(
      `INSERT INTO payments.wallets (user_id, balance, currency, created_at, updated_at) VALUES ($1, 0, 'XOF', NOW(), NOW())`,
      [adminId]
    );

    console.log('Portefeuilles créés pour tous les utilisateurs.');

    // Créer une offre de démonstration
    const webDevSkill = skills.rows.find((s) => s.name === 'Développement Web');
    const designSkill = skills.rows.find((s) => s.name === 'Design Graphique');

    const offerResult = await client.query(
      `INSERT INTO offer.offers (delegueur_id, title, description, budget_min, budget_max, currency, deadline, visibility, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
       RETURNING id`,
      [
        delegueurId,
        'Développement site vitrine PME',
        'Création dun site vitrine responsive pour une PME avec 5 pages, formulaire de contact et optimisation SEO.',
        150000,
        300000,
        'XOF',
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        'public',
        'published'
      ]
    );
    const offerId = offerResult.rows[0].id;

    // Lier des compétences à l'offre
    if (webDevSkill) {
      await client.query(
        `INSERT INTO offer.offer_skills (offer_id, skill_id, level_required, is_required) VALUES ($1, $2, $3, TRUE)`,
        [offerId, webDevSkill.id, 'intermédiaire']
      );
    }
    if (designSkill) {
      await client.query(
        `INSERT INTO offer.offer_skills (offer_id, skill_id, level_required, is_required) VALUES ($1, $2, $3, TRUE)`,
        [offerId, designSkill.id, 'débutant']
      );
    }

    // Créer une tâche liée à l'offre
    const taskResult = await client.query(
      `INSERT INTO offer.tasks (offer_id, name, description, budget_min, budget_max, deadline, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
       RETURNING id`,
      [
        offerId,
        'Intégration HTML/CSS du site vitrine',
        'Intégration des maquettes en HTML/CSS responsive avec Bootstrap/Tailwind.',
        80000,
        150000,
        new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        'published'
      ]
    );
    const taskId = taskResult.rows[0].id;

    // Lier des compétences à la tâche
    if (webDevSkill) {
      await client.query(
        `INSERT INTO offer.task_skills (task_id, skill_id) VALUES ($1, $2)`,
        [taskId, webDevSkill.id]
      );
    }

    console.log(`Offre de démonstration créée: ${offerId}`);
    console.log(`Tâche de démonstration créée: ${taskId}`);

    // Créer un quiz pour la tâche
    const quizResult = await client.query(
      `INSERT INTO offer.quizzes (task_id, title, passing_score, time_limit_minutes, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING id`,
      [taskId, 'Quiz de compétences techniques', 70, 30]
    );
    const quizId = quizResult.rows[0].id;

    // Créer des questions et options pour le quiz
    const q1Result = await client.query(
      `INSERT INTO offer.quiz_questions (quiz_id, question_text, question_order, points, created_at)
       VALUES ($1, $2, $3, $4, NOW()) RETURNING id`,
      [quizId, 'Quelle est la balise HTML5 pour définir un en-tête de page ?', 1, 2]
    );
    const q1Id = q1Result.rows[0].id;
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q1Id, '<header>', TRUE, 1]);
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q1Id, '<head>', FALSE, 2]);
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q1Id, '<top>', FALSE, 3]);
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q1Id, '<title>', FALSE, 4]);

    const q2Result = await client.query(
      `INSERT INTO offer.quiz_questions (quiz_id, question_text, question_order, points, created_at)
       VALUES ($1, $2, $3, $4, NOW()) RETURNING id`,
      [quizId, 'Quel langage est utilisé pour le styling des pages web ?', 2, 2]
    );
    const q2Id = q2Result.rows[0].id;
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q2Id, 'HTML', FALSE, 1]);
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q2Id, 'CSS', TRUE, 2]);
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q2Id, 'JavaScript', FALSE, 3]);
    await client.query(`INSERT INTO offer.quiz_options (question_id, option_text, is_correct, option_order, created_at) VALUES ($1, $2, $3, $4, NOW())`, [q2Id, 'PHP', FALSE, 4]);

    console.log(`Quiz de démonstration créé: ${quizId}`);

    console.log('\nSeed terminé avec succès !');
    console.log('\nComptes de test :');
    console.log('  delegueur@taskd.test / DelegueurPass123!');
    console.log('  collaborateur@taskd.test / CollaborateurPass123!');
    console.log('  admin@taskd.test / AdminPass123!');

  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error('Erreur fatale lors du seed:', error);
  process.exit(1);
});
