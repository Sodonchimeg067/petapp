// =====================================================================
// UC-03: Зөвлөгөө, нийтлэл унших
//   - Сэдвээр шүүх, гарчиг/агуулгаар хайх, хуудаслах
//   - Нийтлэлийн дэлгэрэнгүй + ижил сэдвийн бусад нийтлэл
// Нийтлэл нэмэх, засах нь админы хэсэгт (5-р шат, UC-08).
// published_at нь ирээдүйд байвал (төлөвлөсөн нийтлэл) хараахан харуулахгүй.
// =====================================================================
const express = require('express');
const pool = require('../db');

const router = express.Router();

const TOPICS = ['care', 'vaccine', 'deworming', 'nutrition', 'training', 'safety'];
const PAGE_SIZE = 9;

// Товч тайлбар (жагсаалтын картад): гарчиг, жагсаалт биш эхний догол мөрийг авч
// 180 тэмдэгтээр таслана. Тийм догол мөр байхгүй бол бүх текстээс авна.
function excerpt(content) {
  const blocks = content.split(/\r?\n\s*\r?\n/).map((b) => b.trim());
  const first = blocks.find((b) => b && !b.startsWith('#') && !b.startsWith('- ')) || content;
  const text = first.replace(/^#+\s*/gm, '').replace(/^-\s+/gm, '').replace(/\s+/g, ' ').trim();
  return text.length > 180 ? text.slice(0, 180).replace(/\s+\S*$/, '') + '…' : text;
}

// Унших хугацаа (минут): минутад ойролцоогоор 180 үг уншина гэж тооцов
function readMinutes(content) {
  return Math.max(1, Math.round(content.split(/\s+/).length / 180));
}

function toCard(row) {
  return {
    id: row.id,
    title: row.title,
    topic: row.topic,
    photo: row.photo,
    published_at: row.published_at,
    excerpt: excerpt(row.content),
    read_minutes: readMinutes(row.content),
  };
}

// GET /api/articles?topic=vaccine&q=галзуу&page=1 — Нийтлэлийн жагсаалт (шинэ нь эхэнд)
router.get('/', async (req, res, next) => {
  try {
    const where = ['published_at <= NOW()'];
    const params = [];
    if (TOPICS.includes(req.query.topic)) {
      params.push(req.query.topic);
      where.push(`topic = $${params.length}`);
    }
    const q = String(req.query.q || '').trim();
    if (q) {
      params.push('%' + q + '%');
      where.push(`(title ILIKE $${params.length} OR content ILIKE $${params.length})`);
    }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const total = await pool.query(`SELECT COUNT(*)::int AS n FROM articles ${whereSql}`, params);
    const r = await pool.query(
      `SELECT * FROM articles ${whereSql}
       ORDER BY published_at DESC, id DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
      params
    );
    res.json({
      items: r.rows.map(toCard),
      page,
      pages: Math.max(1, Math.ceil(total.rows[0].n / PAGE_SIZE)),
      total: total.rows[0].n,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/articles/topics — Сэдэв бүрт хэдэн нийтлэл байгааг (табын тоо)
router.get('/topics', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT topic, COUNT(*)::int AS count FROM articles
       WHERE published_at <= NOW() GROUP BY topic`
    );
    const counts = {};
    r.rows.forEach((x) => { counts[x.topic] = x.count; });
    res.json(counts);
  } catch (err) {
    next(err);
  }
});

// GET /api/articles/:id — Нийтлэлийн бүтэн агуулга + ижил сэдвийн 3 нийтлэл
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });

    const r = await pool.query('SELECT * FROM articles WHERE id = $1 AND published_at <= NOW()', [id]);
    const a = r.rows[0];
    if (!a) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });

    const related = await pool.query(
      `SELECT * FROM articles
       WHERE topic = $1 AND id <> $2 AND published_at <= NOW()
       ORDER BY published_at DESC LIMIT 3`,
      [a.topic, a.id]
    );
    res.json({
      id: a.id,
      title: a.title,
      topic: a.topic,
      content: a.content, // энгийн текст; хөтөч дээр аюулгүйгээр HTML болгоно
      photo: a.photo,
      published_at: a.published_at,
      read_minutes: readMinutes(a.content),
      related: related.rows.map(toCard),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
