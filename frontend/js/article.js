// Нийтлэлийн дэлгэрэнгүй (UC-03)
// Агуулгыг renderArticle()-ээр (api.js) аюулгүйгээр HTML болгоно.
const articleId = Number(new URLSearchParams(location.search).get('id'));
if (!articleId) location.href = '/articles.html';

const msg = document.getElementById('msg');

// Нийтлэлийн сэдвээс хамаарч PetApp-ын холбогдох хэсэг рүү чиглүүлэх товч
const CTA = {
  vaccine: { href: '/pets.html', text: '💉 Амьтныхаа вакциныг бүртгэж сануулга авах' },
  deworming: { href: '/pets.html', text: '🐛 Туулгын бүртгэл хөтөлж сануулга авах' },
  safety: { href: '/listings.html', text: '🔍 Алдсан / олдсон зар үзэх' },
};

function relatedCard(a) {
  const t = TOPICS[a.topic] || { label: a.topic, icon: '📄' };
  return `
    <a class="card article-card" href="/article.html?id=${a.id}">
      <div class="article-cover small topic-${escapeHtml(a.topic)}">${t.icon}</div>
      <div class="body">
        <h3>${escapeHtml(a.title)}</h3>
        <div class="meta">${a.read_minutes} мин унших</div>
      </div>
    </a>`;
}

async function load() {
  let a;
  try {
    a = await api('/api/articles/' + articleId);
  } catch (err) {
    document.getElementById('article').innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
    return;
  }
  const t = TOPICS[a.topic] || { label: a.topic, icon: '📄' };
  document.title = a.title + ' — PetApp';
  // "Буцах" нь тухайн сэдвийн жагсаалт руу
  document.getElementById('back-link').href = '/articles.html?topic=' + encodeURIComponent(a.topic);

  const cta = CTA[a.topic];
  document.getElementById('article').innerHTML = `
    <a class="tag tag-status" href="/articles.html?topic=${encodeURIComponent(a.topic)}">${t.icon} ${escapeHtml(t.label)}</a>
    <h1>${escapeHtml(a.title)}</h1>
    <div class="article-author">${authorLine(a.author)}</div>
    <div class="meta">${formatDate(a.published_at)} · ${a.read_minutes} мин унших${a.updated_at ? ' · зассан' : ''}</div>
    ${a.photo ? `<img class="detail-photo" src="${escapeHtml(a.photo)}" alt="" style="margin-top:16px">` : ''}
    <div class="article-content">${renderArticle(a.content)}</div>
    ${cta ? `<p class="no-print"><a class="btn" href="${cta.href}">${cta.text}</a></p>` : ''}
    <div class="actions no-print">
      <button type="button" class="btn btn-outline btn-small" id="copy-btn">🔗 Холбоос хуулах</button>
      <a class="btn btn-outline btn-small" target="_blank" rel="noopener"
         href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(location.href)}">Facebook-д хуваалцах</a>
      <button type="button" class="btn btn-outline btn-small" id="print-btn">🖨 Хэвлэх</button>
    </div>`;

  document.getElementById('copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      showMessage(msg, 'Холбоос хуулагдлаа.', 'success');
    } catch (e) {
      prompt('Холбоосыг хуулна уу:', location.href);
    }
  });
  document.getElementById('print-btn').addEventListener('click', () => window.print());

  articleAuthorId = a.author_id;
  loadComments();

  if (a.related.length) {
    document.getElementById('related').innerHTML = a.related.map(relatedCard).join('');
    document.getElementById('related-section').classList.remove('hidden');
  }
}

load();

// =====================================================================
// Сэтгэгдэл, асуулт — нэвтэрсэн хэрэглэгч бүр бичнэ, зохиогч эмч хариулна
// =====================================================================
let articleAuthorId = null;

async function loadComments() {
  const items = await api(`/api/articles/${articleId}/comments`);
  const me = Auth.getUser();
  document.getElementById('comments-title').textContent = `💬 Сэтгэгдэл, асуулт (${items.length})`;
  document.getElementById('comment-list').innerHTML = items.length
    ? items.map((c) => `
        <div class="reply ${c.is_author ? 'from-author' : ''}">
          <div>
            <strong>${escapeHtml(c.name)}</strong>
            ${c.is_author ? '<span class="tag tag-ok">Зохиогч</span>' : ''}
            ${c.expert ? '<span class="badge-expert">✔ Малын эмч</span>' : ''}
            <span class="meta"> · ${formatDate(c.created_at)}</span>
          </div>
          <div style="white-space:pre-line">${escapeHtml(c.body)}</div>
          ${me && (me.id === c.user_id || me.role === 'admin') ? `<button type="button" class="link-btn danger" data-del="${c.id}">Устгах</button>` : ''}
        </div>`).join('')
    : '<p class="meta">Одоогоор сэтгэгдэл алга. Асуух зүйл байвал эхэлж бичээрэй.</p>';

  const box = document.getElementById('comment-form-box');
  box.innerHTML = me
    ? `<form id="comment-form" novalidate>
         <div class="form-group"><textarea id="comment-body" rows="3" maxlength="1000" placeholder="Сэтгэгдэл эсвэл асуултаа бичнэ үү..."></textarea></div>
         <button class="btn btn-small" type="submit">Илгээх</button>
       </form>`
    : `<p><a href="/login.html?next=${encodeURIComponent(location.pathname + location.search)}">Нэвтэрч</a> сэтгэгдэл бичих, асуулт асуух боломжтой.</p>`;
  const form = document.getElementById('comment-form');
  if (form) form.addEventListener('submit', submitComment);
}

async function submitComment(e) {
  e.preventDefault();
  const body = document.getElementById('comment-body').value.trim();
  if (body.length < 2) return showMessage(msg, 'Сэтгэгдлээ бичнэ үү.');
  try {
    await api(`/api/articles/${articleId}/comments`, 'POST', { body });
    msg.className = 'message';
    await loadComments();
  } catch (err) {
    showMessage(msg, err.message);
  }
}

document.getElementById('comment-list').addEventListener('click', async (e) => {
  const id = e.target.dataset.del;
  if (!id || !confirm('Сэтгэгдлийг устгах уу?')) return;
  try {
    await api(`/api/articles/${articleId}/comments/${id}`, 'DELETE');
    await loadComments();
  } catch (err) {
    showMessage(msg, err.message);
  }
});
