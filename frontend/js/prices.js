// Үнэ харьцуулах (UC-02)
// Үйлчилгээний нэрээр хайж, газар бүрийн үнийг хямдаас нь эрэмбэлж харуулна.
// /prices.html?q=Галзуу гэж холбоосоор шууд хайлт хийж болно.

const input = document.getElementById('q');
const result = document.getElementById('result');

// Олон хүний хайдаг үйлчилгээнүүд — нэг дарж хайх товчнууд
const QUICK = ['Галзуугийн вакцин', 'Иж бүрэн вакцин', 'Үзлэг', 'Дотрын туулга', 'Үс засах', 'Өдөр өнжүүлэх'];
document.getElementById('quick').innerHTML = QUICK
  .map((s) => `<button type="button" class="tab" data-q="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('');

// Хайлтын санал болгох жагсаалтыг (datalist) серверээс бөглөнө
api('/api/providers/services')
  .then((names) => {
    document.getElementById('service-names').innerHTML =
      names.map((n) => `<option value="${escapeHtml(n)}">`).join('');
  })
  .catch(() => { /* санал болгох жагсаалтгүй ч хайлт ажиллана */ });

// Хайлт хийх
async function search(q) {
  q = q.trim();
  // Хаягийг шинэчилснээр хуудсыг дахин ачаалах, хуваалцахад хайлт хадгалагдана
  history.replaceState(null, '', q ? '?q=' + encodeURIComponent(q) : location.pathname);
  document.querySelectorAll('#quick .tab').forEach((t) => t.classList.toggle('active', t.dataset.q === q));
  if (!q) { result.innerHTML = ''; return; }

  try {
    const rows = await api('/api/providers/prices?q=' + encodeURIComponent(q));
    if (!rows.length) {
      result.innerHTML = `<p class="empty">"${escapeHtml(q)}" үйлчилгээний үнийн мэдээлэл олдсонгүй.</p>`;
      return;
    }
    // Мөрүүд хямдаас нь ирдэг. Хамгийн хямд, хамгийн үнэтэйг тодруулна.
    const min = rows[0].price;
    const max = rows[rows.length - 1].price;
    result.innerHTML = `
      <div class="card">
        <p class="meta" style="margin-top:0">
          ${rows.length} үнэ олдлоо · ${formatPrice(min)}${max !== min ? ' – ' + formatPrice(max) : ''}
        </p>
        <div class="table-wrap">
          <table class="records">
            <thead><tr><th>Газар</th><th>Үйлчилгээ</th><th>Үнэ</th><th>Эх сурвалж</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td>
                    <a href="/service.html?id=${r.provider_id}">${escapeHtml(r.provider_name)}</a>${r.verified ? ' <span class="badge-verified" title="Баталгаажсан байгууллага">✔</span>' : ''}
                    <div class="meta">${CATEGORY_ICON[r.category] || ''} ${escapeHtml(r.address)}</div>
                  </td>
                  <td>${escapeHtml(r.service_name)}</td>
                  <td>
                    <b>${formatPrice(r.price)}</b>
                    ${r.price === min && max !== min ? '<span class="tag tag-ok">Хамгийн хямд</span>' : ''}
                  </td>
                  <td class="meta">${escapeHtml(r.source || '—')}<br>${formatDate(r.updated_at)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <p class="hint meta">Үнэ өөрчлөгдсөн байж болзошгүй тул очихоосоо өмнө утсаар лавлахыг зөвлөж байна.</p>
      </div>`;
  } catch (err) {
    showMessage(document.getElementById('msg'), err.message);
  }
}

// Бичиж дуусаад 400мс хүлээгээд хайна
let timer;
input.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => search(input.value), 400);
});
// Enter дарахад хуудас дахин ачаалахгүй, шууд хайна
document.getElementById('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(timer);
  search(input.value);
});
// Түргэн товч
document.getElementById('quick').addEventListener('click', (e) => {
  if (!e.target.dataset.q) return;
  input.value = e.target.dataset.q;
  search(input.value);
});

// Хаягаар ирсэн хайлт (жишээ нь газрын хуудаснаас "Харьцуулах" дарсан)
const initial = new URLSearchParams(location.search).get('q');
if (initial) {
  input.value = initial;
  search(initial);
}
