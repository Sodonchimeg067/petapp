// Вакцин, туулгын дүрмийн жагсаалт (UC-05.2).
// Бүртгэл нэмэх маягтын сонголтод ашиглана. Дүрмийг засах нь админы хэсэгт (UC-08.8).
const express = require('express');
const pool = require('../db');

const router = express.Router();

// GET /api/vaccine-rules — Бүх дүрэм (нэвтрэх шаардлагагүй)
router.get('/', async (req, res, next) => {
  try {
    const r = await pool.query('SELECT id, type, name, interval_days FROM vaccine_rules ORDER BY type DESC, name');
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
