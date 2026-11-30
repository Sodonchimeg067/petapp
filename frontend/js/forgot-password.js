// Нууц үг сэргээх холбоос авах (UC-04.2)
document.getElementById('forgot-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  try {
    const data = await api('/api/auth/forgot-password', 'POST', {
      email: document.getElementById('email').value,
    });
    showMessage(msg, data.message, 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});
