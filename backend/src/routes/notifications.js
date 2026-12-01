// =====================================================================
// Систем доторх мэдэгдэл (🔔 хонх) — Push notification-ыг орлоно
// Хоёр төрлийн мэдэгдлийг нэг жагсаалтад нэгтгэнэ:
//   reminder — вакцин/туулгын хугацааны сануулга (reminders хүснэгт, channel='system')
//   reply    — миний зарт бусад хэрэглэгчийн бичсэн хариу (listing_replies)
// =====================================================================
const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Хоёр эх сурвалжийг UNION ALL-аар нэгтгэх SQL. $1 = хэрэглэгчийн ID.
// Багана бүр ижил нэр, төрөлтэй байх ёстой.
const NOTIFICATIONS_SQL = `
  SELECT 'reminder' AS kind, r.id, r.sent_at AS created_at, r.read_at,
         p.name AS pet_name, hr.name AS item, hr.type AS item_type,
         r.due_date, (r.due_date - CURRENT_DATE) AS days_left,
         NULL::text AS author, NULL::text AS message,
         '/pet.html?id=' || p.id AS link
  FROM reminders r
  JOIN health_records hr ON hr.id = r.record_id
  JOIN pets p ON p.id = hr.pet_id
  WHERE p.owner_id = $1 AND r.channel = 'system'
  UNION ALL
  SELECT 'reply', lr.id, lr.created_at, lr.read_at,
         NULL, l.species, l.type,
         NULL, NULL,
         u.name, LEFT(lr.message, 140),
         '/listing/' || l.id
  FROM listing_replies lr
  JOIN listings l ON l.id = lr.listing_id
  JOIN users u ON u.id = lr.user_id
  WHERE l.user_id = $1 AND lr.user_id <> $1`;

// GET /api/notifications — Сүүлийн 50 мэдэгдэл (уншаагүй нь эхэнд)
router.get('/', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT * FROM (${NOTIFICATIONS_SQL}) n
       ORDER BY (read_at IS NOT NULL), created_at DESC
       LIMIT 50`,
      [req.user.id]
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/notifications/unread-count — Хонх дээрх тоо
router.get('/unread-count', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT COUNT(*)::int AS count FROM (${NOTIFICATIONS_SQL}) n WHERE read_at IS NULL`,
      [req.user.id]
    );
    res.json(r.rows[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/:kind/:id/read — Нэг мэдэгдлийг уншсан болгох.
// Зөвхөн өөрт ирсэн мэдэгдлийг өөрчилнө (WHERE нөхцөлд эзэмшигчийг шалгана).
router.patch('/:kind/:id/read', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'Мэдэгдэл олдсонгүй.' });
    let r;
    if (req.params.kind === 'reminder') {
      r = await pool.query(
        `UPDATE reminders rm SET read_at = COALESCE(rm.read_at, NOW())
         FROM health_records hr, pets p
         WHERE rm.id = $1 AND rm.channel = 'system' AND hr.id = rm.record_id AND p.id = hr.pet_id AND p.owner_id = $2
         RETURNING rm.id`,
        [id, req.user.id]
      );
    } else if (req.params.kind === 'reply') {
      r = await pool.query(
        `UPDATE listing_replies lr SET read_at = COALESCE(lr.read_at, NOW())
         FROM listings l
         WHERE lr.id = $1 AND l.id = lr.listing_id AND l.user_id = $2
         RETURNING lr.id`,
        [id, req.user.id]
      );
    } else {
      return res.status(404).json({ error: 'Мэдэгдэл олдсонгүй.' });
    }
    if (!r.rows[0]) return res.status(404).json({ error: 'Мэдэгдэл олдсонгүй.' });
    res.json({ id });
  } catch (err) {
    next(err);
  }
});

// POST /api/notifications/read-all — Бүгдийг уншсан болгох
router.post('/read-all', async (req, res, next) => {
  try {
    await pool.query(
      `UPDATE reminders rm SET read_at = NOW()
       FROM health_records hr, pets p
       WHERE rm.read_at IS NULL AND rm.channel = 'system'
         AND hr.id = rm.record_id AND p.id = hr.pet_id AND p.owner_id = $1`,
      [req.user.id]
    );
    await pool.query(
      `UPDATE listing_replies lr SET read_at = NOW()
       FROM listings l
       WHERE lr.read_at IS NULL AND l.id = lr.listing_id AND l.user_id = $1`,
      [req.user.id]
    );
    res.json({ message: 'Бүгдийг уншсан болголоо.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
