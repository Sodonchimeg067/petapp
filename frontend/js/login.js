// Нэвтрэх хуудас (FR-13)

// Аль хэдийн нэвтэрсэн бол энэ хуудас хэрэггүй
if (Auth.isLoggedIn()) location.replace(nextUrl());

// "Бүртгүүлэх" холбоос ч мөн ?next-ийг дамжуулна
document.querySelector('a[href="/register.html"]').href = '/register.html' + location.search;
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  try {
    const data = await api('/api/auth/login', 'POST', {
      email: document.getElementById('email').value,
      password: document.getElementById('password').value,
    });
    Auth.save(data.token, data.user);
    location.href = nextUrl(); // нэвтрэхээс өмнө орох гэж байсан хуудас руу буцна
  } catch (err) {
    showMessage(msg, err.message);
  }
});
