// UC-04: Бүртгүүлэх, нэвтрэх, нууц үг сэргээх
// Бүх SQL асуулга параметржүүлсэн ($1, $2 ...) тул SQL injection-оос хамгаалагдана (NFR-17).
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const pool = require('../db');
const { isEmail, isStrongPassword, isText, isPhone } = require('../utils/validate');
const { sendEmail } = require('../utils/mailer');

const router = express.Router();

const MAX_FAILED_ATTEMPTS = 5; // NFR-19: 5 удаа алдвал түгжинэ
const LOCK_MINUTES = 15;       // түгжих хугацаа

// JWT токен үүсгэх туслах функц
function createToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '2h', // NFR-20
  });
}

// ---------------------------------------------------------------
// POST /api/auth/register  — Бүртгүүлэх (FR-12, UC-04.1)
// ---------------------------------------------------------------
router.post('/register', async (req, res, next) => {
  try {
    // Эхний, сүүлийн хоосон зайг арилгана. Имэйлийг жижиг үсгээр хадгална
    // (User@Mail.com, user@mail.com хоёрыг нэг бүртгэл гэж үзнэ).
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
    const { password, consent } = req.body;

    // 1) Оролтыг шалгах (NFR-17). Хөтөч дээр шалгасан ч сервер дээр заавал дахин шалгана.
    if (!isText(name, 100) || name.length < 2) return res.status(400).json({ error: 'Нэрээ оруулна уу (2-100 тэмдэгт).', field: 'name' });
    if (!isEmail(email) || email.length > 255) return res.status(400).json({ error: 'Имэйл хаяг буруу байна.', field: 'email' });
    if (phone && !isPhone(phone)) return res.status(400).json({ error: 'Утасны дугаар буруу байна.', field: 'phone' });
    if (!isStrongPassword(password)) {
      return res.status(400).json({ error: 'Нууц үг 8-аас дээш тэмдэгттэй, үсэг болон тоо агуулсан байх ёстой.', field: 'password' });
    }
    if (password.length > 72) {
      // bcrypt нь эхний 72 байтыг л ашигладаг тул түүнээс урт нууц үгийг хүлээж авахгүй
      return res.status(400).json({ error: 'Нууц үг 72 тэмдэгтээс ихгүй байна.', field: 'password' });
    }
    if (consent !== true) {
      return res.status(400).json({ error: 'Хувийн мэдээллийн зөвшөөрөл өгөх шаардлагатай.', field: 'consent' });
    }

    // 2) Имэйл давхардсан эсэх
    const exists = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (exists.rows.length > 0) {
      return res.status(409).json({ error: 'Энэ имэйлээр бүртгэл аль хэдийн үүссэн байна. Нэвтэрнэ үү.', field: 'email' });
    }

    // 3) Нууц үгийг хэшлээд хадгалах (NFR-14)
    const passwordHash = await bcrypt.hash(password, 10);
    let result;
    try {
      result = await pool.query(
        `INSERT INTO users (name, email, phone, password_hash, consent_given)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id, name, email, phone, role`,
        [name, email, phone || null, passwordHash]
      );
    } catch (err) {
      // Нэг имэйлээр зэрэг хоёр хүсэлт ирвэл 2-р алхмыг хоёулаа давж болно.
      // Тэр үед UNIQUE хязгаарлалт (23505) барина — 500 биш ойлгомжтой алдаа буцаана.
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Энэ имэйлээр бүртгэл аль хэдийн үүссэн байна. Нэвтэрнэ үү.', field: 'email' });
      }
      throw err;
    }
    const user = result.rows[0];

    // 4) Шууд нэвтрүүлэх (NFR-27: 3 алхмаас ихгүй)
    res.status(201).json({ token: createToken(user), user });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/auth/login  — Нэвтрэх (FR-13)
// ---------------------------------------------------------------
router.post('/login', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
    const { password } = req.body;
    if (!isEmail(email) || typeof password !== 'string') {
      return res.status(400).json({ error: 'Имэйл болон нууц үгээ оруулна уу.' });
    }

    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    const user = result.rows[0];
    // Имэйл эсвэл нууц үгийн аль нь буруу болохыг хэлэхгүй (аюулгүй байдлын үүднээс)
    const wrong = { error: 'Имэйл эсвэл нууц үг буруу байна.' };
    if (!user) return res.status(401).json(wrong);

    if (!user.is_active) {
      return res.status(403).json({ error: 'Таны бүртгэл идэвхгүй болсон байна. Админд хандана уу.' });
    }

    // Түгжигдсэн эсэх (NFR-19)
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      return res.status(423).json({ error: `Олон удаа буруу оролдсон тул бүртгэл түр түгжигдсэн. ${LOCK_MINUTES} минутын дараа дахин оролдоно уу.` });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      const attempts = user.failed_attempts + 1;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        // 5 дахь алдаа: түгжээд тоолуурыг тэглэнэ
        await pool.query(
          `UPDATE users SET failed_attempts = 0,
             locked_until = NOW() + ($2 || ' minutes')::interval WHERE id = $1`,
          [user.id, String(LOCK_MINUTES)]
        );
      } else {
        await pool.query('UPDATE users SET failed_attempts = $2 WHERE id = $1', [user.id, attempts]);
      }
      return res.status(401).json(wrong);
    }

    // Амжилттай: тоолуурыг тэглэнэ
    await pool.query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);

    res.json({
      token: createToken(user),
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/auth/forgot-password  — Нууц үг сэргээх холбоос авах (FR-14, UC-04.2)
// ---------------------------------------------------------------
router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
    // Имэйл бүртгэлтэй эсэхээс үл хамааран ижил хариу өгнө (хэн бүртгэлтэйг задруулахгүй)
    const message = { message: 'Хэрэв энэ имэйл бүртгэлтэй бол сэргээх холбоос илгээгдлээ.' };
    if (!isEmail(email)) return res.json(message);

    const result = await pool.query('SELECT id, email FROM users WHERE email = $1', [email.toLowerCase()]);
    const user = result.rows[0];
    if (!user) return res.json(message);

    // Санамсаргүй токен үүсгээд, өгөгдлийн санд зөвхөн хэшийг нь хадгална
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await pool.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
      [user.id, tokenHash]
    );

    const link = `${process.env.APP_URL}/reset-password.html?token=${token}`;
    await sendEmail(user.email, 'Нууц үг сэргээх', `Дараах холбоосоор орж шинэ нууц үг тохируулна уу (30 минут хүчинтэй):\n${link}`);
    res.json(message);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/auth/reset-password  — Шинэ нууц үг тохируулах
// ---------------------------------------------------------------
router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (typeof token !== 'string' || !token) return res.status(400).json({ error: 'Холбоос буруу байна.' });
    if (!isStrongPassword(password)) {
      return res.status(400).json({ error: 'Нууц үг 8-аас дээш тэмдэгттэй, үсэг болон тоо агуулсан байх ёстой.' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const result = await pool.query(
      `SELECT * FROM password_resets
       WHERE token_hash = $1 AND used = FALSE AND expires_at > NOW()`,
      [tokenHash]
    );
    const reset = result.rows[0];
    if (!reset) return res.status(400).json({ error: 'Холбоосын хугацаа дууссан эсвэл буруу байна.' });

    const passwordHash = await bcrypt.hash(password, 10);
    await pool.query(
      'UPDATE users SET password_hash = $2, failed_attempts = 0, locked_until = NULL WHERE id = $1',
      [reset.user_id, passwordHash]
    );
    await pool.query('UPDATE password_resets SET used = TRUE WHERE id = $1', [reset.id]);
    res.json({ message: 'Нууц үг амжилттай солигдлоо. Одоо нэвтэрнэ үү.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
