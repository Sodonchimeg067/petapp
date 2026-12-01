// Зохисгүй зар, сэтгэгдлийг админд мэдээлэх (FR-43, FR-46, UC-01.5, UC-07.3)
const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { isText } = require('../utils/validate');

const router = express.Router();

const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => 'user-' + req.user.id,
  message: { error: 'Хэт олон мэдээлэл илгээсэн байна. Түр хүлээнэ үү.' },
});

// POST /api/reports  { target_type: 'listing' | 'review', target_id, reason }
router.post('/', requireAuth, reportLimiter, async (req, res, next) => {
  try {
    const { target_type, target_id, reason } = req.body;
    if (!['listing', 'review'].includes(target_type)) return res.status(400).json({ error: 'Төрөл буруу.' });
    // target_id нь эерэг бүхэл тоо байх ёстой ("abc", 1.5, -3 гэх мэтийг 400-аар татгалзана)
    const targetId = Number(target_id);
    if (!Number.isInteger(targetId) || targetId <= 0) return res.status(400).json({ error: 'Мэдээлэх зүйлийн дугаар буруу байна.' });
    if (!isText(reason, 255)) return res.status(400).json({ error: 'Шалтгаанаа бичнэ үү (255 тэмдэгт хүртэл).' });

    // Мэдээлж буй зүйл байгаа эсэхийг шалгана
    const table = target_type === 'listing' ? 'listings' : 'reviews';
    const t = await pool.query(`SELECT id, user_id FROM ${table} WHERE id = $1`, [targetId]);
    if (!t.rows[0]) return res.status(404).json({ error: 'Олдсонгүй.' });
    // Өөрийн зар, сэтгэгдлийг өөрөө мэдээлэх шаардлагагүй (засах, устгах боломжтой)
    if (t.rows[0].user_id === req.user.id) {
      return res.status(400).json({ error: 'Өөрийн бичсэн зүйлийг мэдээлэх боломжгүй.' });
    }

    // Нэг хүн нэг зүйлийг давхар мэдээлэхгүй
    const dup = await pool.query(
      `SELECT id FROM reports WHERE reporter_id=$1 AND target_type=$2 AND target_id=$3 AND status='open'`,
      [req.user.id, target_type, t.rows[0].id]
    );
    if (dup.rows[0]) return res.status(409).json({ error: 'Та үүнийг аль хэдийн мэдээлсэн байна.' });

    await pool.query(
      'INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES ($1, $2, $3, $4)',
      [req.user.id, target_type, t.rows[0].id, reason.trim()]
    );
    res.status(201).json({ message: 'Мэдээлэл админд илгээгдлээ. Баярлалаа.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
