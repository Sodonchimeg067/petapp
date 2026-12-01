// =====================================================================
// "Мэргэжилтэн болох" хүсэлт (UC-03 өргөтгөл)
//   Энгийн хэрэглэгч профайлаасаа малын эмчийн үнэмлэх/дипломын зураг, дугаар,
//   ажилладаг эмнэлгээ хавсаргаж хүсэлт гаргана. Админ шалгаж зөвшөөрвөл
//   role = 'expert' болж зөвлөгөө, нийтлэл бичих эрхтэй болно.
//   Бичиг баримтын зургийг ХААЛТТАЙ хавтсанд хадгална (зөвхөн админ харна).
// =====================================================================
const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, savePrivateImage } = require('../utils/upload');
const { isText } = require('../utils/validate');

const router = express.Router();
router.use(requireAuth);

// GET /api/experts/me — Миний мэргэжилтний төлөв: { role, expert, request }
router.get('/me', async (req, res, next) => {
  try {
    const u = await pool.query(
      `SELECT u.role, u.expert_clinic, u.expert_provider_id, u.expert_verified_at
       FROM users u WHERE u.id = $1`,
      [req.user.id]
    );
    const r = await pool.query(
      `SELECT er.id, er.license_no, er.clinic_name, er.provider_id, er.status, er.review_note,
              er.endorsed_at, er.created_at, er.decided_at
       FROM expert_requests er WHERE er.user_id = $1 ORDER BY er.id DESC LIMIT 1`,
      [req.user.id]
    );
    res.json({ ...u.rows[0], request: r.rows[0] || null });
  } catch (err) {
    next(err);
  }
});

// POST /api/experts/request — Хүсэлт гаргах (multipart):
//   license_no, clinic_name, provider_id (заавал биш), note, document (зураг, заавал)
router.post('/request', upload.single('document'), async (req, res, next) => {
  try {
    // Зөвхөн энгийн хэрэглэгч (байгууллага, админ, аль хэдийн мэргэжилтэн бол хэрэггүй)
    if (req.user.role !== 'user') {
      return res.status(403).json({ error: req.user.role === 'expert' ? 'Та аль хэдийн мэргэжилтэн байна.' : 'Энэ бүртгэлээр хүсэлт гаргах боломжгүй.' });
    }
    const licenseNo = String(req.body.license_no ?? '').trim();
    const clinicName = String(req.body.clinic_name ?? '').trim();
    const note = String(req.body.note ?? '').trim() || null;
    let providerId = req.body.provider_id ? Number(req.body.provider_id) : null;

    if (!isText(licenseNo, 100) || licenseNo.length < 3) return res.status(400).json({ error: 'Үнэмлэх эсвэл дипломын дугаараа оруулна уу.', field: 'license_no' });
    if (!isText(clinicName, 150) || clinicName.length < 2) return res.status(400).json({ error: 'Ажилладаг эмнэлгийн нэрийг оруулна уу.', field: 'clinic_name' });
    if (note && note.length > 500) return res.status(400).json({ error: 'Тайлбар 500 тэмдэгтээс ихгүй.', field: 'note' });
    if (!req.file) return res.status(400).json({ error: 'Үнэмлэх эсвэл дипломын зургийг хавсаргана уу.', field: 'document' });

    // Сайт дээрх эмнэлгийг сонгосон бол нийтлэгдсэн мал эмнэлэг эсэхийг шалгана
    if (providerId) {
      const p = await pool.query("SELECT id FROM service_providers WHERE id = $1 AND status = 'approved' AND category = 'clinic'", [providerId]);
      if (!p.rows[0]) providerId = null;
    }

    const document = await savePrivateImage(req.file);
    try {
      await pool.query(
        `INSERT INTO expert_requests (user_id, license_no, clinic_name, provider_id, document, note)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [req.user.id, licenseNo, clinicName, providerId, document, note]
      );
    } catch (err) {
      // uq_expert_request_pending: шийдвэрлэгдээгүй хүсэлт аль хэдийн байна
      if (err.code === '23505') return res.status(409).json({ error: 'Таны өмнөх хүсэлт шалгагдаж байна.' });
      throw err;
    }
    res.status(201).json({ message: 'Хүсэлт илгээгдлээ. Админ бичиг баримтыг шалгаж баталгаажуулсны дараа нийтлэл бичих боломжтой болно.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
