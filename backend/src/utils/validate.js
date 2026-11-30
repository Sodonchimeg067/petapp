// Оролтын шалгалт (NFR-17: сервер талд бүх оролтыг шалгах).
// Энгийн туслах функцууд - гадны сан ашиглаагүй тул ойлгоход хялбар.

function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// NFR-19: нууц үг 8-аас дээш тэмдэгт, үсэг болон тоо агуулсан байна.
function isStrongPassword(value) {
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    /[A-Za-zА-Яа-яӨөҮүЁё]/.test(value) &&
    /[0-9]/.test(value)
  );
}

// Хоосон биш, хамгийн их уртаас хэтрээгүй текст эсэх
function isText(value, maxLen) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

function isPhone(value) {
  return typeof value === 'string' && /^[0-9+\-\s]{6,20}$/.test(value);
}

// "YYYY-MM-DD" хэлбэртэй, бодитоор оршин буй огноо эсэх (2026-02-30 гэх мэтийг хүлээж авахгүй)
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === value;
}

// Серверийн орон нутгийн цагаар өнөөдрийн огноо "YYYY-MM-DD".
// (toISOString() нь UTC тул Монголд өглөө 8-аас өмнө өчигдрийн огноо гарна.)
function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

module.exports = { isEmail, isStrongPassword, isText, isPhone, isDate, todayStr };
