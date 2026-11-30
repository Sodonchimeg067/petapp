// Нэвтрэх хуудас (FR-13)
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  try {
    const data = await api('/api/auth/login', 'POST', {
      email: document.getElementById('email').value,
      password: document.getElementById('password').value,
    });
    Auth.save(data.token, data.user);
    location.href = '/';
  } catch (err) {
    showMessage(msg, err.message);
  }
});
