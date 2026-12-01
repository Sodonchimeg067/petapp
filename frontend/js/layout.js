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
      <a href="/profile.html" title="${escapeHtml(user.name)}">👤 <span class="user-name">${escapeHtml(user.name)}</span></a>
      <a href="#" id="logout-link">Гарах</a>`;
  } else if (user && user.role === 'org') {
    // Байгууллагын бүртгэл: өөрийн газраа удирдана
    right = `
      <a href="/org.html">🏥 Миний байгууллага</a>
      <a href="/profile.html" title="${escapeHtml(user.name)}">👤 <span class="user-name">${escapeHtml(user.name)}</span></a>
      <a href="#" id="logout-link">Гарах</a>`;
  } else if (user) {
    // Мэргэжилтэн нь энгийн хэрэглэгчийн бүх эрхтэй + нийтлэл бичих
    right = `
      ${user.role === 'expert' ? '<a href="/my-articles.html">✍ Бичих</a>' : ''}
      <a href="/pets.html">Миний амьтад</a>
      <a href="/notifications.html" class="bell" title="Сануулга" aria-label="Сануулга">🔔<span id="bell-count" class="bell-count hidden"></span><span class="bell-label"> Сануулга</span></a>
      <a href="/my-listings.html">Миний зарууд</a>
      <a href="/profile.html" title="${escapeHtml(user.name)}">👤 <span class="user-name">${escapeHtml(user.name)}</span></a>
      <a href="#" id="logout-link">Гарах</a>`;
  } else {
    right = `<a href="/login.html">Нэвтрэх</a>
             <a href="/register.html" class="btn btn-small">Бүртгүүлэх</a>`;
  }

  header.innerHTML = `
    <div class="container header-inner">
      <a href="/" class="logo">🐾 <span class="logo-text">Pet<b>App</b></span></a>
      <!-- Утсанд цэсийг нээх/хаах товч (компьютер дээр CSS нууна) -->
      <button type="button" class="menu-toggle" aria-label="Цэс" aria-expanded="false" aria-controls="main-nav">☰</button>
      <nav class="nav" id="main-nav">${left}${right}</nav>
    </div>`;

  // Одоо байгаа хуудсын холбоосыг тодруулна (жишээ нь /services.html дээр "Үйлчилгээ").
  // Дэлгэрэнгүй хуудсууд жагсаалтынхаа цэсийг тодруулна (service.html → services.html).
  const SECTION_OF = {
    '/listing-form.html': '/listings.html', '/poster.html': '/listings.html',
    '/service.html': '/services.html', '/article.html': '/articles.html',
    '/pet.html': '/pets.html', '/pet-form.html': '/pets.html', '/pet-card.html': '/pets.html',
    '/my-articles.html': '/my-articles.html',
  };
  const path = location.pathname.startsWith('/listing/') ? '/listings.html' : (SECTION_OF[location.pathname] || location.pathname);
  header.querySelectorAll('.nav a').forEach((a) => {
    if (a.getAttribute('href') === path) {
      a.classList.add('current');
      a.setAttribute('aria-current', 'page'); // дэлгэц уншигчид "одоогийн хуудас" гэж хэлнэ
    }
  });

  // ☰ товч: цэсийг нээх / хаах
  const toggle = header.querySelector('.menu-toggle');
  const nav = header.querySelector('.nav');
  function setMenu(open) {
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '✕' : '☰';
  }
  toggle.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
  // Esc дарах эсвэл цэсний гадна дарахад хаана
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  document.addEventListener('click', (e) => { if (!header.contains(e.target)) setMenu(false); });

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
  if (user && !isAdmin && user.role !== 'org') refreshBell();
})();

// Бүх хуудасны хөл хэсэг. HTML файл бүрт <footer></footer> байхад хангалттай —
// агуулгыг энд нэг газар бичсэн тул өөрчлөхөд бүх хуудсанд нэгэн зэрэг шинэчлэгдэнэ.
(function renderFooter() {
  const footer = document.querySelector('body > footer');
  if (!footer) return;
  footer.innerHTML = `
    <div class="container footer-inner">
      <div>
        <strong style="color:var(--text)">🐾 PetApp</strong><br>
        © 2026 Тэжээвэр амьтны үйлчилгээний нэгдсэн веб программ
      </div>
      <nav class="footer-links" aria-label="Хөл хэсгийн холбоос">
        <a href="/listings.html">Алдсан / олдсон</a>
        <a href="/services.html">Үйлчилгээний газар</a>
        <a href="/articles.html">Зөвлөгөө</a>
        <a href="/privacy.html">Хувийн мэдээллийн бодлого</a>
      </nav>
    </div>`;
})();

// Хонхны тоог серверээс авч шинэчлэх. Мэдэгдэл уншсаны дараа ч дуудна.
async function refreshBell() {
  const el = document.getElementById('bell-count');
  if (!el) return;
  try {
    const { count } = await api('/api/notifications/unread-count'); // сануулга + зарын хариу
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
