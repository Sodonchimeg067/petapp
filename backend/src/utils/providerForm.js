// Үйлчилгээний газрын маягтын шалгалт — админ (routes/admin.js) болон
// байгууллага өөрөө (routes/org.js) хоёулаа ашиглана.
const { isText, isPhone } = require('./validate');

const CATEGORIES = ['clinic', 'grooming', 'boarding', 'shop'];

// options.org = true бол байгууллагын бүртгэл: улсын бүртгэлийн дугаар заавал,
// тусгай зөвшөөрөл, тайлбар нэмэлтээр.
// Алдаа байвал { error }, үгүй бол { data }.
function readProviderForm(body, options = {}) {
  const str = (v) => String(v ?? '').trim();
  const f = {
    name: str(body.name),
    category: body.category,
    address: str(body.address),
    phone: str(body.phone) || null,
    work_hours: str(body.work_hours) || null,
    description: str(body.description) || null,
    lat: Number(body.lat),
    lng: Number(body.lng),
  };
  if (!isText(f.name, 150)) return { error: 'Байгууллагын нэрийг оруулна уу (150 тэмдэгт хүртэл).' };
  if (!CATEGORIES.includes(f.category)) return { error: 'Ангиллыг сонгоно уу.' };
  if (!isText(f.address, 255)) return { error: 'Хаягийг оруулна уу.' };
  if (f.phone && !isPhone(f.phone)) return { error: 'Утасны дугаар буруу байна.' };
  if (f.work_hours && f.work_hours.length > 100) return { error: 'Цагийн хуваарь 100 тэмдэгтээс ихгүй.' };
  if (f.description && f.description.length > 1000) return { error: 'Тайлбар 1000 тэмдэгтээс ихгүй.' };
  if (body.lat === '' || body.lng === '' || body.lat == null || body.lng == null ||
      !Number.isFinite(f.lat) || !Number.isFinite(f.lng) ||
      Math.abs(f.lat) > 90 || Math.abs(f.lng) > 180) {
    return { error: 'Газрын зураг дээр байршлыг тэмдэглэнэ үү.' };
  }

  if (options.org) {
    const reg = readRegistration(body, f.category);
    if (reg.error) return reg;
    Object.assign(f, reg.data);
    if (!f.phone) return { error: 'Холбоо барих утсаа оруулна уу.' };
  }
  return { data: f };
}

// Баталгаажуулах мэдээлэл (шинэ бүртгэл болон "Энэ миний байгууллага" хүсэлтэд).
// category === 'clinic' бол тусгай зөвшөөрлийн дугаар заавал: мал эмнэлгийн үйл
// ажиллагаа тусгай зөвшөөрөлтэй байх ёстой. Салон, өдөр өнжүүлэх, дэлгүүрт заавал биш.
function readRegistration(body, category) {
  const registration_no = String(body.registration_no ?? '').trim();
  const license_no = String(body.license_no ?? '').trim() || null;
  // Улсын бүртгэлийн дугаар: үсэг, тоо, зураас (5-20 тэмдэгт)
  if (!/^[0-9A-Za-zА-Яа-яӨөҮүЁё-]{5,20}$/.test(registration_no)) {
    return { error: 'Улсын бүртгэлийн дугаараа зөв оруулна уу (5-20 тэмдэгт, үсэг/тоо).' };
  }
  if (category === 'clinic' && !license_no) return { error: 'Мал эмнэлгийн тусгай зөвшөөрлийн дугаарыг оруулна уу.' };
  if (license_no && license_no.length > 100) return { error: 'Тусгай зөвшөөрлийн дугаар 100 тэмдэгтээс ихгүй.' };
  return { data: { registration_no, license_no } };
}

module.exports = { readProviderForm, readRegistration, CATEGORIES };
