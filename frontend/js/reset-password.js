// Имэйлээр ирсэн холбоосоор шинэ нууц үг тохируулах (UC-04.2)
// Холбоос: /reset-password.html?token=XXXX
const token = new URLSearchParams(location.search).get('token');

document.getElementById('reset-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  try {
    const data = await api('/api/auth/reset-password', 'POST', {
      token,
      password: document.getElementById('password').value,
    });
    showMessage(msg, data.message + ' ', 'success');
    msg.insertAdjacentHTML('beforeend', '<a href="/login.html">Нэвтрэх</a>');
  } catch (err) {
    showMessage(msg, err.message);
  }
});
