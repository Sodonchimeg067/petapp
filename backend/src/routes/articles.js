// =====================================================================
// UC-03: Зөвлөгөө, нийтлэл
//   Нийтэд:   жагсаалт, сэдвээр шүүх, хайх, дэлгэрэнгүй (зохиогч, "Баталгаажсан малын эмч")
//   Мэргэжилтэн (expert) ба админ: нийтлэл бичих, засах, устгах
//     - Эрхийг СЕРВЕР дээр requireRole('expert', 'admin')-аар шалгана (товч нуух хангалтгүй)
//     - Мэргэжилтний эхний TRUSTED_AFTER нийтлэлийг админ шалгаад нийтэлнэ ('pending')
//   Нэвтэрсэн хэрэглэгч: сэтгэгдэл бичих, асуулт асуух
// published_at нь ирээдүйд байвал (админы төлөвлөсөн нийтлэл) хараахан харуулахгүй.
// =====================================================================
const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { upload, saveImage, deleteImage } = require('../utils/upload');
const { isText } = require('../utils/validate');
const { sendEmail } = require('../utils/mailer');

const router = express.Router();

const TOPICS = ['care', 'vaccine', 'deworming', 'nutrition', 'training', 'safety'];
const PAGE_SIZE = 9;
// Мэргэжилтэн хэдэн нийтлэл нийтлэгдсэний дараа админы шалгалтгүйгээр шууд нийтлэх вэ
const TRUSTED_AFTER = 2;

// Нийтэд харагдах нөхцөл
const PUBLIC_WHERE = "a.status = 'published' AND a.published_at <= NOW()";

// Зохиогчийн мэдээлэл (зохиогчгүй бол "PetApp редакц")
const AUTHOR_JOIN = `
  LEFT JOIN users au ON au.id = a.author_id`;
const AUTHOR_COLS = `au.name AS author_name, au.role AS author_role,
  au.expert_clinic AS author_clinic, au.expert_provider_id AS author_provider_id,
  (au.expert_verified_at IS NOT NULL) AS author_verified`;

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

// Зохиогчийн нийтэд харагдах мэдээлэл
function author(row) {
  if (!row.author_name) return { name: 'PetApp редакц', expert: false };
  return {
    name: row.author_name,
    // Зөвхөн баталгаажсан мэргэжилтэнд "Баталгаажсан малын эмч" тэмдэг
    expert: row.author_role === 'expert' && row.author_verified,
    clinic: row.author_role === 'expert' ? row.author_clinic : null,
    clinic_id: row.author_role === 'expert' ? row.author_provider_id : null,
  };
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
    author: author(row),
  };
}

// ===================================================================
// Нийтэд
// ===================================================================

// GET /api/articles?topic=vaccine&q=галзуу&page=1 — Нийтлэлийн жагсаалт (шинэ нь эхэнд)
router.get('/', async (req, res, next) => {
  try {
    const where = [PUBLIC_WHERE];
    const params = [];
    if (TOPICS.includes(req.query.topic)) {
      params.push(req.query.topic);
      where.push(`a.topic = $${params.length}`);
    }
    const q = String(req.query.q || '').trim();
    if (q) {
      params.push('%' + q + '%');
      where.push(`(a.title ILIKE $${params.length} OR a.content ILIKE $${params.length})`);
    }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const total = await pool.query(`SELECT COUNT(*)::int AS n FROM articles a ${whereSql}`, params);
    const r = await pool.query(
      `SELECT a.*, ${AUTHOR_COLS} FROM articles a ${AUTHOR_JOIN} ${whereSql}
       ORDER BY a.published_at DESC, a.id DESC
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
    const r = await pool.query(`SELECT a.topic, COUNT(*)::int AS count FROM articles a WHERE ${PUBLIC_WHERE} GROUP BY a.topic`);
    const counts = {};
    r.rows.forEach((x) => { counts[x.topic] = x.count; });
    res.json(counts);
  } catch (err) {
    next(err);
  }
});

// ===================================================================
// Мэргэжилтэн / админ — өөрийн нийтлэл (/:id-аас ӨМНӨ байх ёстой)
// ===================================================================
const canWrite = [requireAuth, requireRole('expert', 'admin')];

// Шалгалтгүй нийтлэх эрхтэй эсэх: админ, эсвэл TRUSTED_AFTER-аас олон нийтлэл нийтлэгдсэн мэргэжилтэн
async function isTrusted(user) {
  if (user.role === 'admin') return true;
  const r = await pool.query("SELECT COUNT(*)::int AS n FROM articles WHERE author_id = $1 AND status = 'published'", [user.id]);
  return r.rows[0].n >= TRUSTED_AFTER;
}

function readArticle(body) {
  const f = {
    title: String(body.title ?? '').trim(),
    topic: body.topic,
    content: String(body.content ?? '').trim(),
  };
  if (!isText(f.title, 200)) return { error: 'Гарчгийг оруулна уу (200 тэмдэгт хүртэл).' };
  if (!TOPICS.includes(f.topic)) return { error: 'Сэдвийг сонгоно уу.' };
  if (f.content.length < 100 || f.content.length > 20000) return { error: 'Агуулга 100-20000 тэмдэгт байна.' };
  return { data: f };
}

// GET /api/articles/mine — Миний нийтлэлүүд (бүх төлөвтэй)
router.get('/mine', ...canWrite, async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT id, title, topic, status, review_note, published_at, updated_at,
              (SELECT COUNT(*)::int FROM article_comments c WHERE c.article_id = a.id) AS comment_count
       FROM articles a WHERE author_id = $1 ORDER BY id DESC`,
      [req.user.id]
    );
    res.json({ items: r.rows, trusted: await isTrusted(req.user), trusted_after: TRUSTED_AFTER });
  } catch (err) {
    next(err);
  }
});

// GET /api/articles/mine/:id — Засах маягтад
router.get('/mine/:id', ...canWrite, async (req, res, next) => {
  try {
    const r = await pool.query('SELECT * FROM articles WHERE id = $1 AND author_id = $2', [Number(req.params.id) || 0, req.user.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });
    res.json(r.rows[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/articles — Нийтлэл бичих (multipart: title, topic, content, photo)
router.post('/', ...canWrite, upload.single('photo'), async (req, res, next) => {
  try {
    const { data, error } = readArticle(req.body);
    if (error) return res.status(400).json({ error });
    const status = (await isTrusted(req.user)) ? 'published' : 'pending';
    const photo = await saveImage(req.file);
    const r = await pool.query(
      `INSERT INTO articles (title, topic, content, photo, author_id, status)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [data.title, data.topic, data.content, photo, req.user.id, status]
    );
    res.status(201).json({
      id: r.rows[0].id,
      status,
      message: status === 'published'
        ? 'Нийтлэл нийтлэгдлээ.'
        : `Нийтлэл админд шалгуулахаар илгээгдлээ. Эхний ${TRUSTED_AFTER} нийтлэлийг админ шалгаад нийтэлдэг.`,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/articles/:id — Өөрийн нийтлэлийг засах.
// Итгэмжлэгдээгүй мэргэжилтний зассан нийтлэл дахин шалгалтад очно.
router.put('/:id', ...canWrite, upload.single('photo'), async (req, res, next) => {
  try {
    const cur = await pool.query('SELECT * FROM articles WHERE id = $1 AND author_id = $2', [Number(req.params.id) || 0, req.user.id]);
    const a = cur.rows[0];
    if (!a) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });
    const { data, error } = readArticle(req.body);
    if (error) return res.status(400).json({ error });

    const trusted = await isTrusted(req.user);
    const status = trusted && a.status !== 'rejected' ? a.status : 'pending';
    let photo = a.photo;
    if (req.file) photo = await saveImage(req.file);
    else if (req.body.remove_photo === '1') photo = null;

    await pool.query(
      `UPDATE articles SET title=$2, topic=$3, content=$4, photo=$5, status=$6,
         review_note = CASE WHEN $6::varchar = 'pending' THEN NULL ELSE review_note END, updated_at = NOW()
       WHERE id = $1`,
      [a.id, data.title, data.topic, data.content, photo, status]
    );
    if (photo !== a.photo) deleteImage(a.photo);
    res.json({ id: a.id, status, message: status === 'pending' ? 'Хадгалагдаж, админд шалгуулахаар илгээгдлээ.' : 'Хадгалагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/articles/:id — Өөрийн нийтлэлийг устгах
router.delete('/:id', ...canWrite, async (req, res, next) => {
  try {
    const r = await pool.query('DELETE FROM articles WHERE id = $1 AND author_id = $2 RETURNING photo', [Number(req.params.id) || 0, req.user.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });
    deleteImage(r.rows[0].photo);
    res.json({ message: 'Нийтлэл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// ===================================================================
// Нийтлэлийн дэлгэрэнгүй
// ===================================================================

// GET /api/articles/:id — Бүтэн агуулга + ижил сэдвийн 3 нийтлэл
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });

    const r = await pool.query(`SELECT a.*, ${AUTHOR_COLS} FROM articles a ${AUTHOR_JOIN} WHERE a.id = $1 AND ${PUBLIC_WHERE}`, [id]);
    const a = r.rows[0];
    if (!a) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });

    const related = await pool.query(
      `SELECT a.*, ${AUTHOR_COLS} FROM articles a ${AUTHOR_JOIN}
       WHERE a.topic = $1 AND a.id <> $2 AND ${PUBLIC_WHERE}
       ORDER BY a.published_at DESC LIMIT 3`,
      [a.topic, a.id]
    );
    res.json({
      id: a.id,
      title: a.title,
      topic: a.topic,
      content: a.content, // энгийн текст; хөтөч дээр аюулгүйгээр HTML болгоно
      photo: a.photo,
      published_at: a.published_at,
      updated_at: a.updated_at,
      read_minutes: readMinutes(a.content),
      author: author(a),
      author_id: a.author_id,
      related: related.rows.map(toCard),
    });
  } catch (err) {
    next(err);
  }
});

// ===================================================================
// Сэтгэгдэл, асуулт — нэвтэрсэн хэрэглэгч бүр
// ===================================================================

// GET /api/articles/:id/comments — Сэтгэгдлүүд (хуучнаас нь)
router.get('/:id/comments', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT c.id, c.body, c.created_at, c.user_id, u.name, u.role, u.expert_clinic,
              (u.expert_verified_at IS NOT NULL) AS verified, (c.user_id = a.author_id) AS is_author
       FROM article_comments c
       JOIN users u ON u.id = c.user_id
       JOIN articles a ON a.id = c.article_id
       WHERE c.article_id = $1
       ORDER BY c.created_at`,
      [Number(req.params.id) || 0]
    );
    res.json(r.rows.map((c) => ({
      id: c.id,
      body: c.body,
      created_at: c.created_at,
      user_id: c.user_id,
      name: c.name,
      expert: c.role === 'expert' && c.verified,
      clinic: c.role === 'expert' ? c.expert_clinic : null,
      is_author: c.is_author,
    })));
  } catch (err) {
    next(err);
  }
});

// NFR-21: спамаас хамгаалах — 1 цагт 20-оос олон сэтгэгдэл бичихгүй
const commentLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => 'user-' + req.user.id,
  message: { error: 'Хэт олон сэтгэгдэл бичсэн байна. Түр хүлээнэ үү.' },
});

// POST /api/articles/:id/comments  { body }
router.post('/:id/comments', requireAuth, commentLimiter, async (req, res, next) => {
  try {
    const body = String(req.body.body ?? '').trim();
    if (body.length < 2 || body.length > 1000) return res.status(400).json({ error: 'Сэтгэгдэл 2-1000 тэмдэгт байна.' });
    const a = await pool.query(
      `SELECT a.id, a.title, a.author_id, au.email AS author_email, au.name AS author_name
       FROM articles a LEFT JOIN users au ON au.id = a.author_id
       WHERE a.id = $1 AND ${PUBLIC_WHERE}`,
      [Number(req.params.id) || 0]
    );
    const article = a.rows[0];
    if (!article) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });

    // UC-04.4: зөвшөөрлөө цуцалсан хэрэглэгч нийтэд харагдах контент оруулахгүй
    const u = await pool.query('SELECT name, consent_given FROM users WHERE id = $1', [req.user.id]);
    if (!u.rows[0].consent_given) {
      return res.status(403).json({ error: 'Сэтгэгдэл бичихийн тулд профайл хэсэгт хувийн мэдээллийн зөвшөөрөл өгнө үү.' });
    }

    const r = await pool.query(
      'INSERT INTO article_comments (article_id, user_id, body) VALUES ($1, $2, $3) RETURNING id',
      [article.id, req.user.id, body]
    );

    // Зохиогчид имэйлээр мэдэгдэнэ (асуултад хариулах боломж)
    if (article.author_id && article.author_id !== req.user.id) {
      sendEmail(
        article.author_email,
        `PetApp — "${article.title.slice(0, 60)}" нийтлэлд сэтгэгдэл ирлээ`,
        `Сайн байна уу, ${article.author_name}!\n\n${u.rows[0].name} таны нийтлэлд бичлээ:\n\n"${body.slice(0, 500)}"`,
        { button: { text: 'Хариулах', url: `${process.env.APP_URL}/article.html?id=${article.id}#comments` } }
      ).catch((err) => console.error('Сэтгэгдлийн имэйл илгээж чадсангүй:', err.message));
    }
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/articles/:id/comments/:commentId — Өөрийн (эсвэл админ бүхий л) сэтгэгдлийг устгах
router.delete('/:id/comments/:commentId', requireAuth, async (req, res, next) => {
  try {
    const r = await pool.query(
      `DELETE FROM article_comments
       WHERE id = $1 AND article_id = $2 AND (user_id = $3 OR $4)
       RETURNING id`,
      [Number(req.params.commentId) || 0, Number(req.params.id) || 0, req.user.id, req.user.role === 'admin']
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Сэтгэгдэл олдсонгүй.' });
    res.json({ message: 'Сэтгэгдэл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
