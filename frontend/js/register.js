// Бүртгүүлэх хуудас (UC-04.1, FR-12)
//   - Талбар бүрийг хөтөч дээр шалгаж, алдааг тухайн талбарын доор харуулна (NFR-28)
//   - Нууц үгийн шаардлагыг бичих явцад харуулна
//   - Амжилттай бол шууд нэвтэрч, өмнө орох гэж байсан хуудас руу шилжинэ

// Аль хэдийн нэвтэрсэн хэрэглэгч дахин бүртгүүлэх шаардлагагүй
if (Auth.isLoggedIn()) location.replace(nextUrl());

const form = document.getElementById('register-form');
const msg = document.getElementById('msg');
const submitBtn = document.getElementById('submit-btn');

// "Нэвтрэх" холбоос ?next-ийг дамжуулна (нэвтэрсний дараа зөв хуудас руу буцахын тулд)
document.getElementById('login-link').href = '/login.html' + location.search;

// Талбарын утгыг авах товч функц
const val = (id) => document.getElementById(id).value;

// ----- Талбар бүрийн шалгалт. Алдаа байвал мэдэгдлийг, үгүй бол '' буцаана. -----
const validators = {
  name: () => {
    const v = val('name').trim();
    if (!v) return isOrgType() ? 'Байгууллагын нэрийг оруулна уу.' : 'Нэрээ оруулна уу.';
    if (v.length < 2) return 'Нэр хамгийн багадаа 2 тэмдэгт.';
    return '';
  },
  // Зөвхөн байгууллагад заавал
  org_category: () => {
    if (!isOrgType()) return '';
    return document.querySelector('input[name="org_category"]:checked') ? '' : 'Байгууллагын төрлийг сонгоно уу.';
  },
  contact_name: () => {
    if (!isOrgType()) return '';
    return val('contact_name').trim().length >= 2 ? '' : 'Хариуцах хүний нэрийг оруулна уу.';
  },
  email: () => (isValidEmail(val('email').trim()) ? '' : 'Имэйл хаягаа зөв оруулна уу. Жишээ: bat@gmail.com'),
  // Утас заавал биш: хоосон бол алдаагүй
  phone: () => {
    const v = val('phone').trim();
    if (!v && isOrgType()) return 'Байгууллагын утсыг оруулна уу.';
    return !v || isValidPhone(v) ? '' : 'Утасны дугаар зөвхөн тоо, +, - агуулна (6-20 тэмдэгт).';
  },
  password: () => {
    if (!isStrongPassword(val('password'))) return 'Нууц үг доорх шаардлагыг хангахгүй байна.';
    if (val('password').length > 72) return 'Нууц үг 72 тэмдэгтээс ихгүй байна.';
    return '';
  },
  password2: () => (val('password2') === val('password') ? '' : 'Нууц үг таарахгүй байна.'),
  consent: () => (document.getElementById('consent').checked ? '' : 'Бүртгүүлэхийн тулд зөвшөөрөл өгөх шаардлагатай.'),
};

// Нэг талбарын алдааг харуулах / арилгах
function setFieldError(field, text) {
  document.getElementById(field + '-error').textContent = text;
  const input = document.getElementById(field);
  input.classList.toggle('invalid', !!text);
  input.setAttribute('aria-invalid', text ? 'true' : 'false');
}

// Нэг талбарыг шалгаад үр дүнг харуулна. Зөв бол true.
function checkField(field) {
  const error = validators[field]();
  setFieldError(field, error);
  return !error;
}

// Хэрэглэгч талбараас гарахад (blur) шалгана. Алдаатай байсан талбарыг бичих
// явцад дахин шалгаж, засагдмагц улаан мэдэгдлийг арилгана.
Object.keys(validators).forEach((field) => {
  const input = document.getElementById(field);
  input.addEventListener('blur', () => { if (input.value) checkField(field); });
  input.addEventListener(field === 'consent' ? 'change' : 'input', () => {
    if (input.classList.contains('invalid')) checkField(field);
  });
});

// ----- Нууц үгийн шаардлагыг бичих явцад ✓ болгох -----
const pwRules = {
  length: (v) => v.length >= 8,
  letter: (v) => /[A-Za-zА-Яа-яӨөҮүЁё]/.test(v),
  digit: (v) => /[0-9]/.test(v),
};
document.getElementById('password').addEventListener('input', () => {
  const v = val('password');
  document.querySelectorAll('#pw-rules li').forEach((li) => {
    li.classList.toggle('ok', pwRules[li.dataset.rule](v));
  });
  // Давтсан нууц үгийг аль хэдийн бичсэн бол дахин тулгана
  if (val('password2')) checkField('password2');
});

// ----- Нууц үг харуулах / нуух 👁 -----
document.querySelectorAll('.toggle-password').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-label', show ? 'Нууц үг нуух' : 'Нууц үг харуулах');
  });
});

// ----- Илгээх -----
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.className = 'message'; // өмнөх мэдэгдлийг нуух

  // Бүх талбарыг шалгаж, эхний алдаатай талбар руу курсорыг шилжүүлнэ
  const fields = Object.keys(validators);
  const results = fields.map(checkField);
  const firstBad = fields[results.indexOf(false)];
  if (firstBad) {
    document.getElementById(firstBad).focus();
    return;
  }

  submitBtn.disabled = true; // давхар дарахаас сэргийлнэ
  submitBtn.textContent = 'Бүртгэж байна...';
  try {
    const data = await api('/api/auth/register', 'POST', {
      name: val('name').trim(),
      email: val('email').trim(),
      phone: val('phone').trim() || undefined,
      password: val('password'),
      consent: document.getElementById('consent').checked,
      account_type: accountType(),
      contact_name: isOrgType() ? val('contact_name').trim() : undefined,
      org_category: isOrgType() ? (document.querySelector('input[name="org_category"]:checked') || {}).value : undefined,
    });
    Auth.save(data.token, data.user); // бүртгүүлмэгц шууд нэвтэрнэ (NFR-27)
    // Байгууллага бол шууд байгууллагаа бүртгэх хуудас руу
    location.href = data.user.role === 'org' && nextUrl() === '/' ? '/org.html' : nextUrl();
  } catch (err) {
    // Сервер аль талбар буруу болохыг (field) хэлсэн бол тэр талбарын доор харуулна
    const field = err.data && err.data.field;
    if (field && validators[field]) {
      setFieldError(field, err.message);
      document.getElementById(field).focus();
    } else {
      showMessage(msg, err.message);
    }
    submitBtn.disabled = false;
    submitBtn.textContent = 'Бүртгүүлэх';
  }
});

// ----- Бүртгэлийн төрөл -----
// /register.html?type=org — "Энэ миний байгууллага" товчноос ирвэл байгууллагыг сонгосон байна
function accountType() {
  return document.querySelector('input[name="account_type"]:checked').value;
}
function isOrgType() {
  return accountType() === 'org';
}
// Төрлөөс хамаарч шошго, тусламж, байгууллагын нэмэлт талбарыг солино
function updateTypeLabels() {
  const org = isOrgType();
  document.getElementById('name-label').textContent = org ? 'Байгууллагын нэр *' : 'Нэр *';
  document.getElementById('name').placeholder = org ? 'Жишээ: Сарвуу мал эмнэлэг' : '';
  document.getElementById('name').autocomplete = org ? 'organization' : 'name';
  document.getElementById('email-label').textContent = org ? 'Байгууллагын имэйл *' : 'Имэйл *';
  document.getElementById('phone-label').textContent = org ? 'Байгууллагын утас *' : 'Утас';
  document.getElementById('phone-hint').textContent = org
    ? 'Үйлчлүүлэгчид холбогдох дугаар.'
    : 'Заавал биш. Зар нийтлэхэд холбоо барих дугаар болно.';
  document.querySelectorAll('.org-only').forEach((el) => el.classList.toggle('hidden', !org));
  // Төрөл солиход өмнөх алдааны мэдэгдлийг арилгана
  ['name', 'phone', 'contact_name', 'org_category'].forEach((f) => setFieldError(f, ''));
}
if (new URLSearchParams(location.search).get('type') === 'org') {
  document.querySelector('input[name="account_type"][value="org"]').checked = true;
}
document.querySelectorAll('input[name="account_type"]').forEach((r) => r.addEventListener('change', updateTypeLabels));
updateTypeLabels();
