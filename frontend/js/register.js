// Бүртгүүлэх хуудас (UC-04.1)
document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  try {
    const data = await api('/api/auth/register', 'POST', {
      name: document.getElementById('name').value,
      email: document.getElementById('email').value,
      phone: document.getElementById('phone').value || undefined,
      password: document.getElementById('password').value,
      consent: document.getElementById('consent').checked,
    });
    Auth.save(data.token, data.user); // бүртгүүлмэгц шууд нэвтэрнэ
    location.href = '/';
  } catch (err) {
    showMessage(msg, err.message);
  }
});
