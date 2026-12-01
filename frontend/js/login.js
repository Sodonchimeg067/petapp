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
    // Нэвтрэхээс өмнө орох гэж байсан хуудас руу буцна. Тийм хуудас байхгүй бол
    // байгууллага → "Миний байгууллага", админ → удирдлага руу.
    const next = nextUrl();
    location.href = next !== '/' ? next
      : data.user.role === 'org' ? '/org.html'
      : data.user.role === 'admin' ? '/admin.html' : '/';
  } catch (err) {
    showMessage(msg, err.message);
  }
});
