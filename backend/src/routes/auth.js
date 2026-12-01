// UC-04: Бүртгүүлэх, нэвтрэх, нууц үг сэргээх
// Бүх SQL асуулга параметржүүлсэн ($1, $2 ...) тул SQL injection-оос хамгаалагдана (NFR-17).
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const pool = require('../db');
const { isEmail, isStrongPassword, isText, isPhone } = require('../utils/validate');
const { sendEmail } = require('../utils/mailer');
const { CATEGORIES } = require('../utils/providerForm');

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
    // Бүртгэлийн төрөл: хувь хүн ('user') эсвэл байгууллага ('org' — эмнэлэг, салон...).
    // 'admin'-ыг энд хэзээ ч өгөхгүй — зөвхөн эдгээр хоёроос сонгоно.
    const role = req.body.account_type === 'org' ? 'org' : 'user';
    const isOrg = role === 'org';
    // Байгууллага: name = байгууллагын нэр, email/phone = байгууллагынх,
    // contact_name = бүртгэлийг хариуцах хүн
    const contactName = isOrg && typeof req.body.contact_name === 'string' ? req.body.contact_name.trim() : '';
    // Байгууллагын төрөл: мал эмнэлэг / салон / өдөр өнжүүлэх / дэлгүүр
    const orgCategory = isOrg ? req.body.org_category : null;

    // 1) Оролтыг шалгах (NFR-17). Хөтөч дээр шалгасан ч сервер дээр заавал дахин шалгана.
    if (!isText(name, 100) || name.length < 2) {
      return res.status(400).json({ error: isOrg ? 'Байгууллагын нэрийг оруулна уу (2-100 тэмдэгт).' : 'Нэрээ оруулна уу (2-100 тэмдэгт).', field: 'name' });
    }
    if (!isEmail(email) || email.length > 255) return res.status(400).json({ error: 'Имэйл хаяг буруу байна.', field: 'email' });
    if (isOrg && !phone) return res.status(400).json({ error: 'Байгууллагын утсыг оруулна уу.', field: 'phone' });
    if (phone && !isPhone(phone)) return res.status(400).json({ error: 'Утасны дугаар буруу байна.', field: 'phone' });
    if (isOrg && !CATEGORIES.includes(orgCategory)) {
      return res.status(400).json({ error: 'Байгууллагын төрлийг сонгоно уу.', field: 'org_category' });
    }
    if (isOrg && (!isText(contactName, 100) || contactName.length < 2)) {
      return res.status(400).json({ error: 'Хариуцах хүний нэрийг оруулна уу.', field: 'contact_name' });
    }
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
        `INSERT INTO users (name, email, phone, password_hash, consent_given, role, contact_name, org_category)
         VALUES ($1, $2, $3, $4, TRUE, $5, $6, $7)
         RETURNING id, name, email, phone, role, contact_name, org_category`,
        [name, email, phone || null, passwordHash, role, contactName || null, orgCategory]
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

    // is_locked-ийг SQL дотор тооцно. locked_until нь цагийн бүсгүй (TIMESTAMP) тул
    // JavaScript-ийн Date-тэй харьцуулбал серверийн цагийн бүсээр (Монголд +8 цаг)
    // буруу уншигдаж түгжээ ажиллахгүй болдог — өгөгдлийн сангийн NOW()-той харьцуулна.
    const result = await pool.query(
      'SELECT *, (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked FROM users WHERE email = $1',
      [email.toLowerCase()]
    );
    const user = result.rows[0];
    // Имэйл эсвэл нууц үгийн аль нь буруу болохыг хэлэхгүй (аюулгүй байдлын үүднээс)
    const wrong = { error: 'Имэйл эсвэл нууц үг буруу байна.' };
    if (!user) return res.status(401).json(wrong);

    if (!user.is_active) {
      return res.status(403).json({ error: 'Таны бүртгэл идэвхгүй болсон байна. Админд хандана уу.' });
    }

    // Түгжигдсэн эсэх (NFR-19)
    if (user.is_locked) {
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
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, org_category: user.org_category },
    });
  } catch (err) {
    next(err);
  }
});

// ===============================================================
// Нууц үг сэргээх — 6 оронтой баталгаажуулах код (FR-14, UC-04.2)
//   1) POST /forgot-password     { email }                  → имэйлээр код илгээнэ
//   2) POST /verify-reset-code   { email, code }            → код зөв эсэхийг шалгана
//   3) POST /reset-password      { email, code, password }  → шинэ нууц үг тохируулна
//
// Хамгаалалт:
//   - Код 10 минут хүчинтэй, нэг удаа ашиглагдана
//   - Нэг кодыг 5-аас олон удаа буруу оруулбал хүчингүй болно
//     (1,000,000 хувилбараас 5 оролдлогоор таах магадлал ~0.0005%)
//   - Нэг имэйл рүү 1 минутад нэгээс олон код илгээхгүй
//   - Кодыг өөрийг нь биш, нууц түлхүүртэй HMAC хэшийг хадгална
//   - Бүртгэлтэй эсэхээс үл хамааран хариу нь ижил (хэн бүртгэлтэйг задруулахгүй)
// ===============================================================
const CODE_TTL_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;

// Кодын хэш. Зөвхөн sha256 хийвэл 6 оронтой тоог (1 сая хувилбар) хэдхэн секундэд
// бүгдийг нь туршиж олох боломжтой тул серверийн нууц түлхүүрээр HMAC хийнэ.
function hashCode(userId, code) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${code}`).digest('hex');
}

// Хэрэглэгчийн оруулсан кодоос зай, зураас зэргийг арилгаж зөвхөн 6 цифрийг авна
function normalizeCode(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length === 6 ? digits : null;
}

const BAD_CODE = 'Код буруу эсвэл хугацаа нь дууссан байна. Шаардлагатай бол шинэ код авна уу.';

// Имэйл + кодыг шалгана. Амжилттай бол { user, reset }, үгүй бол { error }.
// consume = false (2-р алхам) үед зөв кодыг "хэрэглэсэн" болгохгүй — 3-р алхамд дахин шалгана.
async function checkResetCode(emailValue, codeValue, consume) {
  const email = typeof emailValue === 'string' ? emailValue.trim().toLowerCase() : '';
  const code = normalizeCode(codeValue);
  if (!isEmail(email) || !code) return { error: BAD_CODE };

  const u = await pool.query('SELECT id FROM users WHERE email = $1 AND is_active', [email]);
  const user = u.rows[0];
  if (!user) return { error: BAD_CODE };

  // Оролдлогыг ЭХЛЭЭД тоолно (attempts + 1). Зэрэг олон хүсэлт илгээж хязгаарыг
  // тойрохоос сэргийлж шалгалт, нэмэгдүүлэлтийг нэг UPDATE-д хийнэ.
  const r = await pool.query(
    `UPDATE password_resets SET attempts = attempts + 1
     WHERE id = (SELECT id FROM password_resets
                 WHERE user_id = $1 AND used = FALSE
                 ORDER BY created_at DESC LIMIT 1)
       AND expires_at > NOW() AND attempts < $2
     RETURNING *`,
    [user.id, CODE_MAX_ATTEMPTS]
  );
  const reset = r.rows[0];
  if (!reset) return { error: BAD_CODE };

  // Хугацаа тогтмол харьцуулалт (timingSafeEqual) — хариу өгөх хугацаагаар таахаас сэргийлнэ
  const ok = crypto.timingSafeEqual(Buffer.from(hashCode(user.id, code)), Buffer.from(reset.code_hash));
  if (!ok) return { error: BAD_CODE };

  // Зөв код: оролдлогыг буцааж хасна (зөв оруулсан нь оролдлогод тооцогдохгүй)
  await pool.query('UPDATE password_resets SET attempts = attempts - 1 WHERE id = $1', [reset.id]);
  if (consume) {
    // Энэ хэрэглэгчийн бүх ашиглаагүй кодыг хүчингүй болгоно
    await pool.query('UPDATE password_resets SET used = TRUE WHERE user_id = $1 AND used = FALSE', [user.id]);
  }
  return { user, reset };
}

// ---------------------------------------------------------------
// POST /api/auth/forgot-password — Баталгаажуулах код имэйлээр авах
// ---------------------------------------------------------------
router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const message = { message: 'Хэрэв энэ имэйл бүртгэлтэй бол 6 оронтой код илгээгдлээ.' };
    if (!isEmail(email)) {
      return res.status(400).json({ error: 'Имэйл хаягаа зөв оруулна уу.' });
    }

    // Идэвхгүй болгосон бүртгэлд код илгээхгүй (нэвтэрч чадахгүй тул утгагүй)
    const result = await pool.query('SELECT id, name, email FROM users WHERE email = $1 AND is_active', [email]);
    const user = result.rows[0];
    if (!user) return res.json(message);

    // Нэг хүний имэйл рүү дахин дахин илгээж "спамдахаас" сэргийлнэ
    const recent = await pool.query(
      `SELECT 1 FROM password_resets
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 minute' LIMIT 1`,
      [user.id]
    );
    if (recent.rows[0]) return res.json(message);

    // Өмнөх ашиглаагүй кодуудыг хүчингүй болгоно — зөвхөн хамгийн сүүлийн код ажиллана
    await pool.query('UPDATE password_resets SET used = TRUE WHERE user_id = $1 AND used = FALSE', [user.id]);

    // Криптографийн хувьд найдвартай санамсаргүй 6 оронтой тоо (000000–999999).
    // Math.random() таамаглах боломжтой тул ашиглахгүй.
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await pool.query(
      `INSERT INTO password_resets (user_id, code_hash, expires_at)
       VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval)`,
      [user.id, hashCode(user.id, code), String(CODE_TTL_MINUTES)]
    );

    try {
      await sendEmail(
        user.email,
        `PetApp — баталгаажуулах код: ${code}`,
        `Сайн байна уу, ${user.name}!\n\n` +
          'Таны PetApp бүртгэлийн нууц үгийг сэргээх хүсэлт ирлээ. Доорх кодыг сайт дээр оруулна уу.\n' +
          `Код ${CODE_TTL_MINUTES} минутын дотор, зөвхөн нэг удаа хүчинтэй.\n\n` +
          'Энэ кодыг хэнд ч, PetApp-ын ажилтан гэсэн хүнд ч бүү хэлээрэй.\n' +
          'Хэрэв та энэ хүсэлтийг илгээгээгүй бол энэ имэйлийг үл тоомсорлоно уу — нууц үг тань өөрчлөгдөхгүй.',
        { code }
      );
    } catch (mailErr) {
      // Илгээж чадаагүй ч хэрэглэгчид ижил хариу өгнө — өөр хариу өгвөл
      // "энэ имэйл бүртгэлтэй" гэдэг нь задарна. Алдааг серверийн логт бичнэ.
      console.error('Баталгаажуулах код илгээж чадсангүй:', mailErr.message);
    }
    res.json(message);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/auth/verify-reset-code — Код зөв эсэхийг шалгах (2-р алхам)
// Кодыг "хэрэглэсэн" болгохгүй: 3-р алхамд шинэ нууц үгтэй хамт дахин илгээнэ.
// ---------------------------------------------------------------
router.post('/verify-reset-code', async (req, res, next) => {
  try {
    const { error } = await checkResetCode(req.body.email, req.body.code, false);
    if (error) return res.status(400).json({ error });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/auth/reset-password — Шинэ нууц үг тохируулах (3-р алхам)
// ---------------------------------------------------------------
router.post('/reset-password', async (req, res, next) => {
  try {
    const { password } = req.body;
    // Нууц үгийг эхэлж шалгана — сул нууц үгнээс болж кодын оролдлого үрэгдэхгүй
    if (!isStrongPassword(password) || password.length > 72) {
      return res.status(400).json({ error: 'Нууц үг 8-72 тэмдэгттэй, үсэг болон тоо агуулсан байх ёстой.', field: 'password' });
    }

    const { user, error } = await checkResetCode(req.body.email, req.body.code, true);
    if (error) return res.status(400).json({ error, field: 'code' });

    // Шинэ нууц үг хадгалж, буруу нэвтрэлтийн түгжээг арилгана
    const passwordHash = await bcrypt.hash(password, 10);
    await pool.query(
      'UPDATE users SET password_hash = $2, failed_attempts = 0, locked_until = NULL WHERE id = $1',
      [user.id, passwordHash]
    );
    res.json({ message: 'Нууц үг амжилттай солигдлоо. Одоо шинэ нууц үгээрээ нэвтэрнэ үү.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
