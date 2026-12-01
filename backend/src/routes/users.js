// UC-04.3, UC-04.4: Өөрийн бүртгэл удирдах
// Бүх маршрут нэвтэрсэн хэрэглэгчид зориулагдсан (requireAuth).
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { isText, isPhone, isStrongPassword } = require('../utils/validate');

const router = express.Router();
router.use(requireAuth);

// GET /api/users/me — Өөрийн мэдээлэл харах (FR-15, FR-18)
router.get('/me', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, phone, role, consent_given, created_at, contact_name, org_category,
              expert_clinic, (expert_verified_at IS NOT NULL) AS expert_verified
       FROM users WHERE id = $1`,
      [req.user.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Хэрэглэгч олдсонгүй.' });
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/me — Нэр, утас шинэчлэх (FR-16)
router.put('/me', async (req, res, next) => {
  try {
    const { name, phone } = req.body;
    if (!isText(name, 100)) return res.status(400).json({ error: 'Нэрээ оруулна уу.' });
    if (phone && !isPhone(phone)) return res.status(400).json({ error: 'Утасны дугаар буруу байна.' });
    // Байгууллагын бүртгэлд хариуцах хүн заавал (хувь хүнд хэрэглэхгүй)
    const isOrg = req.user.role === 'org';
    const contactName = isOrg ? String(req.body.contact_name ?? '').trim() : null;
    if (isOrg && !isText(contactName, 100)) return res.status(400).json({ error: 'Хариуцах хүний нэрийг оруулна уу.' });
    if (isOrg && !phone) return res.status(400).json({ error: 'Байгууллагын утсыг оруулна уу.' });

    const result = await pool.query(
      `UPDATE users SET name = $2, phone = $3, contact_name = $4 WHERE id = $1
       RETURNING id, name, email, phone, role, consent_given, contact_name, org_category`,
      [req.user.id, name.trim(), phone || null, contactName]
    );
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/me/password — Нууц үг солих (FR-17)
router.put('/me/password', async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ error: 'Шинэ нууц үг 8-аас дээш тэмдэгттэй, үсэг болон тоо агуулсан байх ёстой.' });
    }
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const ok = await bcrypt.compare(currentPassword || '', result.rows[0].password_hash);
    if (!ok) return res.status(400).json({ error: 'Одоогийн нууц үг буруу байна.' });

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, hash]);
    res.json({ message: 'Нууц үг солигдлоо.' });
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/me/consent — Зөвшөөрөл өгөх / цуцлах (FR-18, UC-04.4)
// Зөвшөөрлөө цуцалсан хэрэглэгч зар нийтлэх боломжгүй болно (1-р шатанд шалгана).
router.put('/me/consent', async (req, res, next) => {
  try {
    const consent = req.body.consent === true;
    await pool.query('UPDATE users SET consent_given = $2 WHERE id = $1', [req.user.id, consent]);
    res.json({ consent_given: consent });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/users/me — Бүртгэл болон хувийн мэдээллээ устгах (FR-20, NFR-23)
// ON DELETE CASCADE тул амьтан, зар, сэтгэгдэл зэрэг холбоотой бүх мэдээлэл хамт устна.
router.delete('/me', async (req, res, next) => {
  try {
    const { password } = req.body;
    const result = await pool.query('SELECT password_hash, role FROM users WHERE id = $1', [req.user.id]);
    const user = result.rows[0];
    const ok = await bcrypt.compare(password || '', user.password_hash);
    if (!ok) return res.status(400).json({ error: 'Нууц үг буруу байна.' });
    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Админ бүртгэлийг энэ замаар устгах боломжгүй.' });
    }
    await pool.query('DELETE FROM users WHERE id = $1', [req.user.id]);
    res.json({ message: 'Таны бүртгэл болон хувийн мэдээлэл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
