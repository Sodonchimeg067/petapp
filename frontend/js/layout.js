// Бүх хуудасны дээд цэс (header). Нэвтэрсэн эсэхээс хамаарч цэс өөрчлөгдөнө.
(function renderHeader() {
  const header = document.getElementById('site-header');
  if (!header) return;
  const user = Auth.getUser();

  // Бүх хүнд харагдах цэс
  const left = `<a href="/listings.html">Алдсан / олдсон</a>
                <a href="/services.html">Үйлчилгээ</a>
                <a href="/prices.html">Үнэ харьцуулах</a>
                <a href="/articles.html">Зөвлөгөө</a>`;

  const isAdmin = user && user.role === 'admin';
  let right;
  if (isAdmin) {
    // Админ бүртгэлийг зөвхөн удирдлагад ашиглана: хувийн хэсгүүд (амьтан, зар,
    // сануулга) цэсэнд харагдахгүй. Нийтийн цэс үлдэнэ — контент сайт дээр хэрхэн
    // харагдахыг шалгахад хэрэгтэй. (Энэ нь эрхийн хамгаалалт биш, зөвхөн цэс.)
    right = `
      <a href="/admin.html">⚙ Удирдлага</a>
      <a href="/profile.html">👤 ${escapeHtml(user.name)}</a>
      <a href="#" id="logout-link">Гарах</a>`;
  } else if (user) {
    right = `
      <a href="/pets.html">Миний амьтад</a>
      <a href="/pets.html#notifications" class="bell" title="Сануулга">🔔<span id="bell-count" class="bell-count hidden"></span></a>
      <a href="/my-listings.html">Миний зарууд</a>
      <a href="/profile.html">👤 ${escapeHtml(user.name)}</a>
      <a href="#" id="logout-link">Гарах</a>`;
  } else {
    right = `<a href="/login.html">Нэвтрэх</a>
             <a href="/register.html" class="btn btn-small">Бүртгүүлэх</a>`;
  }

  header.innerHTML = `
    <div class="container header-inner">
      <a href="/" class="logo">🐾 PetApp</a>
      <nav class="nav">${left}${right}</nav>
    </div>`;

  // FR-19: Бүртгэлээс гарах
  const logout = document.getElementById('logout-link');
  if (logout) {
    logout.addEventListener('click', (e) => {
      e.preventDefault();
      Auth.logout();
      location.href = '/';
    });
  }

  // UC-05.4: Уншаагүй сануулгын тоог хонх дээр харуулна
  // Админы цэсэнд хонх байхгүй тул серверээс тоо асуухгүй
  if (user && !isAdmin) refreshBell();
})();

// Хонхны тоог серверээс авч шинэчлэх. Мэдэгдэл уншсаны дараа ч дуудна.
async function refreshBell() {
  const el = document.getElementById('bell-count');
  if (!el) return;
  try {
    const { count } = await api('/api/reminders/unread-count');
    el.textContent = count > 9 ? '9+' : count;
    el.classList.toggle('hidden', count === 0);
  } catch (e) { /* алдаа гарвал хонхыг тоогүй үлдээнэ */ }
}

// Хэрэглэгчийн оруулсан текстийг HTML болгон харуулахаас өмнө аюулгүй болгоно (XSS-ээс хамгаална)
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
