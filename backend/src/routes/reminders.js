// =====================================================================
// UC-05.4 Сануулга — хэрэглэгчийн тал
//   - Систем доторх мэдэгдлүүд (🔔), уншсан гэж тэмдэглэх
//   - Удахгүй болох вакцин/туулгын жагсаалт
// Сануулгыг өөрөө үүсгэдэг хэсэг нь jobs/reminders.js-д бий.
// =====================================================================
const express = require('express');
const pool = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { runReminderCheck } = require('../jobs/reminders');

const router = express.Router();
router.use(requireAuth);

// GET /api/reminders — Миний систем доторх мэдэгдлүүд (сүүлийн 50)
router.get('/', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT r.id, r.due_date, r.sent_at, r.read_at,
              hr.type, hr.name, (r.due_date - CURRENT_DATE) AS days_left,
              p.id AS pet_id, p.name AS pet_name
       FROM reminders r
       JOIN health_records hr ON hr.id = r.record_id
       JOIN pets p            ON p.id  = hr.pet_id
       WHERE p.owner_id = $1 AND r.channel = 'system'
       ORDER BY r.read_at IS NOT NULL, r.sent_at DESC
       LIMIT 50`,
      [req.user.id]
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/reminders/unread-count — Цэсний хонх дээрх тоо
router.get('/unread-count', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM reminders r
       JOIN health_records hr ON hr.id = r.record_id
       JOIN pets p            ON p.id  = hr.pet_id
       WHERE p.owner_id = $1 AND r.channel = 'system' AND r.read_at IS NULL`,
      [req.user.id]
    );
    res.json(r.rows[0]);
  } catch (err) {
    next(err);
  }
});

// GET /api/reminders/upcoming?days=30 — Ойрын N хоногт (хэтэрснийг оруулаад)
// хийлгэх вакцин/туулгын жагсаалт. Хугацаагаар эрэмбэлнэ.
router.get('/upcoming', async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
    const r = await pool.query(
      `SELECT c.id, c.type, c.name, c.date, c.next_due_date,
              (c.next_due_date - CURRENT_DATE) AS days_left,
              p.id AS pet_id, p.name AS pet_name
       FROM current_health_records c
       JOIN pets p ON p.id = c.pet_id
       WHERE p.owner_id = $1
         AND c.next_due_date IS NOT NULL
         AND c.next_due_date <= CURRENT_DATE + $2::int
       ORDER BY c.next_due_date`,
      [req.user.id, days]
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/reminders/:id/read — Нэг мэдэгдлийг уншсан болгох
router.patch('/:id/read', async (req, res, next) => {
  try {
    // Зөвхөн өөрийн амьтны сануулгыг өөрчилнө (бусдынхыг өөрчлөхгүй)
    const r = await pool.query(
      `UPDATE reminders r SET read_at = COALESCE(r.read_at, NOW())
       FROM health_records hr, pets p
       WHERE r.id = $1 AND hr.id = r.record_id AND p.id = hr.pet_id AND p.owner_id = $2
       RETURNING r.id`,
      [Number(req.params.id) || 0, req.user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Мэдэгдэл олдсонгүй.' });
    res.json({ id: r.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// POST /api/reminders/read-all — Бүх мэдэгдлийг уншсан болгох
router.post('/read-all', async (req, res, next) => {
  try {
    await pool.query(
      `UPDATE reminders r SET read_at = NOW()
       FROM health_records hr, pets p
       WHERE r.read_at IS NULL AND r.channel = 'system'
         AND hr.id = r.record_id AND p.id = hr.pet_id AND p.owner_id = $1`,
      [req.user.id]
    );
    res.json({ message: 'Бүгдийг уншсан болголоо.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/reminders/run — Сануулгын шалгалтыг гараар ажиллуулах (зөвхөн админ).
// Туршилт, танилцуулгад цагийг хүлээлгүй шууд шалгахад хэрэгтэй.
router.post('/run', requireAdmin, async (req, res, next) => {
  try {
    const created = await runReminderCheck();
    res.json({ created });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
