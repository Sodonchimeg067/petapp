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
}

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
