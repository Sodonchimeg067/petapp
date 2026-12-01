// Зураг хүлээн авах, шахах (NFR-04)
// - 5 MB-аас ихгүй, JPG / PNG / WebP формат
// - Сервер дээр 1200px хүртэл багасгаж, WebP болгон шахаж хадгална
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');

// Зураг хадгалах хавтас. Автомат тест .env-ээс тусдаа хавтас өгч, үндсэн сайтын
// зургуудад хүрэхгүй байна.
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ХААЛТТАЙ хавтас: мэргэжилтний үнэмлэх, диплом зэрэг хувийн бичиг баримт.
// express.static-аар үйлчлэхгүй — зөвхөн админы API (privateFilePath-аар) уншина.
const PRIVATE_DIR = process.env.PRIVATE_UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads-private');
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

// multer: файлыг түр санах ойд (memory) хүлээн авна
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    if (ALLOWED.includes(file.mimetype)) cb(null, true);
    else cb(new Error('INVALID_IMAGE'));
  },
});

// Санах ойд байгаа зургийг шахаж, файлд бичээд "/uploads/xxx.webp" хаягийг буцаана
async function saveImage(file) {
  if (!file) return null;
  const name = crypto.randomBytes(12).toString('hex') + '.webp';
  await sharp(file.buffer)
    .rotate() // утасны зургийн эргэлтийг засна
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(UPLOAD_DIR, name));
  return '/uploads/' + name;
}

// Хуучин зургийг устгах (зар засах, устгах үед)
function deleteImage(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  fs.unlink(path.join(UPLOAD_DIR, path.basename(url)), () => {});
}

// Хувийн бичиг баримтын зургийг хаалттай хавтсанд хадгална. Файлын НЭРИЙГ буцаана
// (хаяг биш — хөтчөөс шууд нээгдэхгүй). Уншихад тод байхаар 2000px хүртэл.
async function savePrivateImage(file) {
  if (!file) return null;
  const name = crypto.randomBytes(16).toString('hex') + '.webp';
  await sharp(file.buffer)
    .rotate()
    .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 })
    .toFile(path.join(PRIVATE_DIR, name));
  return name;
}

// Хаалттай файлын бүтэн зам. path.basename — "../" зэргээр өөр файл уншихаас хамгаална.
function privateFilePath(name) {
  return path.join(PRIVATE_DIR, path.basename(String(name || '')));
}

module.exports = { upload, saveImage, deleteImage, savePrivateImage, privateFilePath, UPLOAD_DIR };
