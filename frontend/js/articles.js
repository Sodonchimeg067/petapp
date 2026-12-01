// Зөвлөгөө, нийтлэлийн жагсаалт (UC-03)
// Сэдвээр шүүх, хайх, хуудаслах. Төлөвийг хаягт (?topic=&q=&page=) хадгалдаг тул
// "Буцах" дарахад эсвэл холбоос хуваалцахад ижил жагсаалт нээгдэнэ.

const params = new URLSearchParams(location.search);
const state = {
  topic: TOPICS[params.get('topic')] ? params.get('topic') : '',
  q: params.get('q') || '',
  page: Math.max(1, Number(params.get('page')) || 1),
};
document.getElementById('q').value = state.q;

// Сэдвийн табууд (тоотой нь). Тоог серверээс авна.
async function renderTabs() {
  let counts = {};
  try { counts = await api('/api/articles/topics'); } catch (e) { /* тоогүй харуулна */ }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tab = (key, label, n) =>
    `<button class="tab ${state.topic === key ? 'active' : ''}" data-topic="${key}">${label}${n ? ` <span class="meta">${n}</span>` : ''}</button>`;
  document.getElementById('topic-tabs').innerHTML =
    tab('', 'Бүгд', total) +
    Object.entries(TOPICS).map(([key, t]) => tab(key, `${t.icon} ${t.label}`, counts[key])).join('');
}

// Нэг нийтлэлийн карт
function cardHtml(a) {
  const t = TOPICS[a.topic] || { label: a.topic, icon: '📄' };
  return `
    <a class="card article-card" href="/article.html?id=${a.id}">
      ${a.photo
        ? `<img src="${escapeHtml(a.photo)}" alt="" loading="lazy">`
        : `<div class="article-cover topic-${escapeHtml(a.topic)}">${t.icon}</div>`}
      <div class="body">
        <span class="tag tag-status">${t.icon} ${escapeHtml(t.label)}</span>
        <h3>${escapeHtml(a.title)}</h3>
        <p class="meta">${escapeHtml(a.excerpt)}</p>
        <div class="meta">${authorLine(a.author)}</div>
        <div class="meta">${formatDate(a.published_at)} · ${a.read_minutes} мин унших</div>
      </div>
    </a>`;
}

// Хаягийг одоогийн шүүлтүүрээр шинэчлэх (хуудсыг дахин ачаалахгүй)
function syncUrl() {
  const p = new URLSearchParams();
  if (state.topic) p.set('topic', state.topic);
  if (state.q) p.set('q', state.q);
  if (state.page > 1) p.set('page', state.page);
  history.replaceState(null, '', p.toString() ? '?' + p : location.pathname);
}

async function load() {
  syncUrl();
  const p = new URLSearchParams({ page: state.page });
  if (state.topic) p.set('topic', state.topic);
  if (state.q) p.set('q', state.q);

  const list = document.getElementById('list');
  try {
    const data = await api('/api/articles?' + p);
    document.getElementById('count').textContent = state.q || state.topic ? `${data.total} нийтлэл олдлоо` : '';
    list.innerHTML = data.items.length
      ? data.items.map(cardHtml).join('')
      : '<p class="empty">Нийтлэл олдсонгүй.</p>';
    // Хуудаслалт
    document.getElementById('pager').innerHTML = data.pages > 1 ? `
      <button class="btn btn-outline btn-small" ${data.page <= 1 ? 'disabled' : ''} data-go="${data.page - 1}">← Өмнөх</button>
      <span>${data.page} / ${data.pages}</span>
      <button class="btn btn-outline btn-small" ${data.page >= data.pages ? 'disabled' : ''} data-go="${data.page + 1}">Дараах →</button>` : '';
  } catch (err) {
    list.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
  }
}

// ----- Үйл явдлууд -----
document.getElementById('topic-tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  document.querySelectorAll('#topic-tabs .tab').forEach((t) => t.classList.toggle('active', t === tab));
  state.topic = tab.dataset.topic;
  state.page = 1;
  load();
});

let timer;
document.getElementById('q').addEventListener('input', (e) => {
  clearTimeout(timer);
  timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 400);
});

document.getElementById('pager').addEventListener('click', (e) => {
  const go = e.target.dataset.go;
  if (!go) return;
  state.page = Number(go);
  load();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

renderTabs();
load();

// Мэргэжилтэн, админд "Нийтлэл бичих" товч (сервер мөн эрхийг шалгадаг)
(function showWriteButton() {
  const u = Auth.getUser();
  const canWrite = u && (u.role === 'expert' || u.role === 'admin');
  document.getElementById('write-btn').classList.toggle('hidden', !canWrite);
  document.getElementById('expert-hint').classList.toggle('hidden', !!canWrite || (u && u.role === 'org'));
})();
