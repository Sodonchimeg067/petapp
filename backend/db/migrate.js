// =====================================================================
// Өгөгдлийн сангийн migration (схемийн өөрчлөлт) — өгөгдөл УСТГАХГҮЙ
//   npm run db:migrate
// db/migrations/ доторх .sql файлуудыг нэрийн дарааллаар (001_, 002_ ...)
// ажиллуулна. Ажилласан файлыг schema_migrations хүснэгтэд бичих тул
// дахин ажиллуулахад алгасна. Файл бүр transaction дотор ажиллана —
// алдаа гарвал тэр файлын өөрчлөлт бүхэлдээ буцна.
// =====================================================================
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'migrations');

async function runMigrations(pool, log = console.log) {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`);
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    if (done.has(file)) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(fs.readFileSync(path.join(DIR, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      log(`Migration: ${file} ✓`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${file} амжилтгүй: ${err.message}`);
    } finally {
      client.release();
    }
  }
}

module.exports = { runMigrations };

// Шууд ажиллуулсан үед (npm run db:migrate)
if (require.main === module) {
  require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
  const pool = require('../src/db');
  runMigrations(pool)
    .then(() => console.log('Бүх migration хийгдсэн.'))
    .catch((err) => { console.error(err.message); process.exitCode = 1; })
    .finally(() => pool.end());
}
