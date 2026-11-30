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
    <div class="meta">${formatDate(a.published_at)} · ${a.read_minutes} мин унших</div>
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

  if (a.related.length) {
    document.getElementById('related').innerHTML = a.related.map(relatedCard).join('');
    document.getElementById('related-section').classList.remove('hidden');
  }
}

load();
