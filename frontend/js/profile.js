// Миний бүртгэл хуудас (UC-04.3, UC-04.4)
requireLogin();

let consentGiven = false;

// 1) Хуудас ачаалахад өөрийн мэдээллийг авч маягтад бөглөнө (FR-15)
async function loadProfile() {
  const me = await api('/api/users/me');
  document.getElementById('email').value = me.email;
  document.getElementById('name').value = me.name;
  // Байгууллагын бүртгэл: нэр нь байгууллагын нэр, хариуцах хүн тусдаа
  if (me.role === 'org') {
    document.getElementById('name-label').textContent = 'Байгууллагын нэр';
    document.getElementById('contact-group').classList.remove('hidden');
    document.getElementById('contact_name').value = me.contact_name || '';
  }
  document.getElementById('phone').value = me.phone || '';
  renderConsent(me.consent_given);
  // Админ эрх өөрчилсөн байж болох тул (жишээ нь мэргэжилтэн болсон) хадгалсан мэдээллийг шинэчилнэ
  const stored = Auth.getUser();
  if (stored && stored.role !== me.role) {
    Auth.save(Auth.getToken(), { ...stored, role: me.role });
    location.reload(); // цэсийг шинэ эрхээр зурна
    return;
  }
  if (me.role === 'user' || me.role === 'expert') loadExpert();
}

// ----- Мэргэжилтэн (малын эмч) болох -----
async function loadExpert() {
  const ex = await api('/api/experts/me');
  const box = document.getElementById('expert-status');
  const form = document.getElementById('expert-form');
  document.getElementById('expert-card').classList.remove('hidden');
  form.classList.add('hidden');
  const r = ex.request;

  if (ex.role === 'expert') {
    box.innerHTML = `
      <div class="status-box status-approved">
        <h3>✔ Баталгаажсан малын эмч</h3>
        <p>${escapeHtml(ex.expert_clinic || '')}</p>
      </div>
      <a class="btn" href="/my-articles.html">✍ Нийтлэл бичих</a>`;
    return;
  }
  if (r && r.status === 'pending') {
    box.innerHTML = `
      <div class="status-box status-pending">
        <h3>⏳ Хүсэлт шалгагдаж байна</h3>
        <p>${escapeHtml(r.clinic_name)} · ${formatDate(r.created_at)}${r.endorsed_at ? ' · ✔ Эмнэлэг тань баталсан' : ''}</p>
      </div>`;
    return;
  }
  box.innerHTML = r && r.status === 'rejected'
    ? `<div class="status-box status-rejected"><h3>Өмнөх хүсэлт татгалзсан</h3><p>Шалтгаан: ${escapeHtml(r.review_note || '')}</p></div>`
    : '';
  form.classList.remove('hidden');

  // Мал эмнэлгүүдийн жагсаалт (нийтлэгдсэн)
  const clinics = await api('/api/providers?category=clinic&sort=name');
  document.getElementById('ex-provider').innerHTML = '<option value="">— Жагсаалтаас сонгох —</option>' +
    clinics.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
}

// Жагсаалтаас сонговол нэрийг нь бөглөнө
document.getElementById('ex-provider').addEventListener('change', (e) => {
  const opt = e.target.selectedOptions[0];
  document.getElementById('ex-clinic').value = e.target.value ? opt.textContent : '';
});

document.getElementById('expert-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('expert-msg');
  const license = document.getElementById('ex-license').value.trim();
  const clinic = document.getElementById('ex-clinic').value.trim();
  const file = document.getElementById('ex-doc').files[0];
  if (!license) return showMessage(msg, 'Үнэмлэх эсвэл дипломын дугаараа оруулна уу.');
  if (!clinic) return showMessage(msg, 'Ажилладаг эмнэлгээ сонгох эсвэл бичнэ үү.');
  if (!file) return showMessage(msg, 'Үнэмлэх эсвэл дипломын зургийг хавсаргана уу.');
  if (file.size > 5 * 1024 * 1024) return showMessage(msg, 'Зургийн хэмжээ 5 MB-аас ихгүй байна.');

  const fd = new FormData();
  fd.append('license_no', license);
  fd.append('clinic_name', clinic);
  fd.append('provider_id', document.getElementById('ex-provider').value);
  fd.append('note', document.getElementById('ex-note').value.trim());
  fd.append('document', file);
  try {
    const data = await apiForm('/api/experts/request', 'POST', fd);
    showMessage(msg, data.message, 'success');
    await loadExpert();
  } catch (err) {
    showMessage(msg, err.message);
  }
});

function renderConsent(given) {
  consentGiven = given;
  document.getElementById('consent-status').textContent = given ? 'Зөвшөөрсөн' : 'Цуцалсан';
  document.getElementById('consent-btn').textContent = given ? 'Зөвшөөрөл цуцлах' : 'Зөвшөөрөл өгөх';
}

// 2) Нэр, утас шинэчлэх (FR-16)
document.getElementById('profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('profile-msg');
  try {
    const user = await api('/api/users/me', 'PUT', {
      name: document.getElementById('name').value,
      phone: document.getElementById('phone').value || undefined,
      contact_name: document.getElementById('contact_name').value.trim() || undefined,
    });
    Auth.save(Auth.getToken(), user); // header дээрх нэрийг шинэчлэх
    showMessage(msg, 'Хадгалагдлаа.', 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// 3) Нууц үг солих (FR-17)
document.getElementById('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('password-msg');
  try {
    const data = await api('/api/users/me/password', 'PUT', {
      currentPassword: document.getElementById('current').value,
      newPassword: document.getElementById('new').value,
    });
    e.target.reset();
    showMessage(msg, data.message, 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// 4) Зөвшөөрөл өгөх / цуцлах (FR-18)
document.getElementById('consent-btn').addEventListener('click', async () => {
  const msg = document.getElementById('consent-msg');
  try {
    const data = await api('/api/users/me/consent', 'PUT', { consent: !consentGiven });
    renderConsent(data.consent_given);
    showMessage(msg, 'Шинэчлэгдлээ.', 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// 5) Бүртгэл устгах (FR-20)
document.getElementById('delete-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('delete-msg');
  try {
    await api('/api/users/me', 'DELETE', {
      password: document.getElementById('delete-password').value,
    });
    Auth.logout();
    location.href = '/';
  } catch (err) {
    showMessage(msg, err.message);
  }
});

loadProfile().catch((err) => showMessage(document.getElementById('profile-msg'), err.message));
