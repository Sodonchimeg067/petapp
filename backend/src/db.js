// PostgreSQL-тэй холбогдох "pool" (холболтын сан).
// Бусад файлууд үүнийг require хийгээд pool.query(...) гэж ашиглана.
const { Pool, types } = require('pg');

// DATE төрлийг "2026-11-30" гэсэн текстээр нь буцаана.
// (Үгүй бол JS Date болж, цагийн бүсээс болоод өдөр нэгээр зөрөх эрсдэлтэй.)
types.setTypeParser(1082, (value) => value);

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

module.exports = pool;
