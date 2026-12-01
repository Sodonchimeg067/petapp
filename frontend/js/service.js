// Үйлчилгээний газрын дэлгэрэнгүй (UC-02) ба сэтгэгдэл (UC-07)
//   - Хаяг, утас, цагийн хуваарь, газрын зураг, зам заах холбоос
//   - Үнийн жагсаалт (эх сурвалж, шинэчилсэн огноотой)
//   - Үнэлгээний тархалт (5★ ... 1★), сэтгэгдлийн жагсаалт
//   - Өөрийн сэтгэгдэл бичих / засах / устгах, бусдынхыг мэдээлэх
const providerId = Number(new URLSearchParams(location.search).get('id'));
if (!providerId) location.href = '/services.html';

const msg = document.getElementById('msg');
let reviewPage = 1;
let myReview = null;   // серверээс ирсэн өөрийн сэтгэгдэл (байхгүй бол null)
let editing = false;   // өөрийн сэтгэгдлийг засаж байгаа эсэх

// ----- Газрын мэдээлэл -----
function renderInfo(p) {
  document.title = p.name + ' — PetApp';
  document.getElementById('info').innerHTML = `
    ${p.photo ? `<img class="provider-photo" src="${escapeHtml(p.photo)}" alt="${escapeHtml(p.name)}">` : ''}
    <span class="tag tag-status">${CATEGORY_ICON[p.category] || ''} ${LABELS.category[p.category] || escapeHtml(p.category)}</span>
    ${p.verified ? '<span class="badge-verified" title="Админ улсын бүртгэл, тусгай зөвшөөрлийг шалгаж баталгаажуулсан">✔ Баталгаажсан</span>' : ''}
    <h2 style="margin:8px 0">${escapeHtml(p.name)}</h2>
    ${p.description ? `<p>${escapeHtml(p.description).replace(/\n/g, '<br>')}</p>` : ''}
    <dl class="info">
      <dt>Хаяг</dt><dd>${escapeHtml(p.address)}</dd>
      ${p.phone ? `<dt>Утас</dt><dd><a href="tel:${escapeHtml(p.phone)}">${escapeHtml(p.phone)}</a></dd>` : ''}
      ${p.work_hours ? `<dt>Цагийн хуваарь</dt><dd>${escapeHtml(p.work_hours)}</dd>` : ''}
    </dl>
    <div id="map" class="map map-small"></div>
    <div class="actions">
      <!-- OpenStreetMap дээр тухайн газар хүртэлх замыг харуулна -->
      <a class="btn btn-outline btn-small" target="_blank" rel="noopener"
         href="https://www.openstreetmap.org/directions?to=${p.lat},${p.lng}">🧭 Зам заах</a>
    </div>
    <p class="hint meta">Мэдээлэл шинэчилсэн: ${formatDate(p.updated_at)}</p>
    ${p.claimable ? claimBox(p) : ''}`;

  const map = createMap('map', [p.lat, p.lng], 15);
  L.marker([p.lat, p.lng]).addTo(map);
}

// "Энэ миний байгууллага уу?" — эзэнгүй (админы оруулсан) газрын эзэнд зориулсан
function claimBox(p) {
  const user = Auth.getUser();
  let action;
  if (user && user.role === 'org') {
    action = `<a class="link-btn" href="/org.html?claim=${p.id}">Эзэмших хүсэлт гаргах →</a>`;
  } else if (user) {
    action = '<span class="meta">Байгууллагын бүртгэлээр нэвтэрч хүсэлт гаргана.</span>';
  } else {
    action = `<a class="link-btn" href="/register.html?type=org&next=${encodeURIComponent('/org.html?claim=' + p.id)}">Байгууллагаар бүртгүүлэх →</a>`;
  }
  return `
    <div class="claim-box">
      🏢 <b>Энэ таны байгууллага уу?</b> Эзэмшлээ баталгаажуулж мэдээлэл, үнээ өөрөө шинэчилнэ үү. ${action}
    </div>`;
}

// ----- Үнийн жагсаалт -----
function renderPrices(prices) {
  const box = document.getElementById('prices');
  if (!prices.length) {
    box.innerHTML = '<p class="meta">Үнийн мэдээлэл оруулаагүй байна. Утсаар лавлана уу.</p>';
    return;
  }
  box.innerHTML = `
    <div class="table-wrap">
      <table class="records">
        <thead><tr><th>Үйлчилгээ</th><th>Үнэ</th><th>Эх сурвалж</th><th></th></tr></thead>
        <tbody>
          ${prices.map((x) => `
            <tr>
              <td>${escapeHtml(x.service_name)}</td>
              <td><b>${formatPrice(x.price)}</b></td>
              <td class="meta">${escapeHtml(x.source || '—')}<br>${formatDate(x.updated_at)}</td>
              <td><a class="link-btn" href="/prices.html?q=${encodeURIComponent(x.service_name)}">Харьцуулах</a></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <p class="hint meta">Үнэ өөрчлөгдсөн байж болзошгүй тул очихоосоо өмнө утсаар лавлахыг зөвлөж байна.</p>`;
}

// ----- Үнэлгээний тойм: дундаж + од тус бүрийн баганан график -----
function renderRatingSummary(p) {
  const box = document.getElementById('rating-summary');
  if (!p.review_count) {
    box.innerHTML = '<p class="meta">Одоогоор үнэлгээ алга. Анхны сэтгэгдлийг та бичээрэй!</p>';
    return;
  }
  const max = Math.max(...Object.values(p.distribution), 1);
  box.innerHTML = `
    <div class="rating-big">
      <span class="rating-number">${p.avg_rating}</span>
      <div>${stars(p.avg_rating)}<div class="meta">${p.review_count} сэтгэгдэл</div></div>
    </div>
    ${[5, 4, 3, 2, 1].map((n) => `
      <div class="rating-row">
        <span>${n}★</span>
        <div class="bar"><div style="width:${(p.distribution[n] / max) * 100}%"></div></div>
        <span class="meta">${p.distribution[n]}</span>
      </div>`).join('')}`;
}

// ----- Өөрийн сэтгэгдэл: маягт эсвэл харах горим -----
function renderMyReview() {
  const card = document.getElementById('my-review-card');
  if (!Auth.isLoggedIn()) {
    card.innerHTML = `<p style="margin:0"><a href="/login.html?next=${encodeURIComponent(location.pathname + location.search)}">Нэвтэрч</a> сэтгэгдэл үлдээнэ үү.</p>`;
    return;
  }

  // Сэтгэгдэл бичсэн, засахгүй байгаа үед — харуулах горим
  if (myReview && !editing) {
    card.innerHTML = `
      <h3 style="margin-top:0">Миний сэтгэгдэл</h3>
      ${myReview.status === 'hidden' ? '<p class="message error" style="display:block">Энэ сэтгэгдлийг админ нуусан тул бусдад харагдахгүй.</p>' : ''}
      <div>${stars(myReview.rating)}</div>
      <p>${escapeHtml(myReview.comment).replace(/\n/g, '<br>')}</p>
      <div class="actions">
        ${myReview.status === 'hidden' ? '' : '<button type="button" class="btn btn-outline btn-small" id="edit-review">✏ Засах</button>'}
        <button type="button" class="btn btn-danger btn-small" id="delete-review">🗑 Устгах</button>
      </div>`;
    const editBtn = document.getElementById('edit-review');
    if (editBtn) editBtn.addEventListener('click', () => { editing = true; renderMyReview(); });
    document.getElementById('delete-review').addEventListener('click', deleteReview);
    return;
  }

  // Шинээр бичих эсвэл засах маягт
  const current = editing ? myReview : { rating: 0, comment: '' };
  card.innerHTML = `
    <h3 style="margin-top:0">${editing ? 'Сэтгэгдэл засах' : 'Сэтгэгдэл үлдээх'}</h3>
    <form id="review-form" novalidate>
      <!-- Од сонгогч: radio товчлуурууд, CSS-ээр од хэлбэртэй харагдана -->
      <div class="star-input" role="radiogroup" aria-label="Үнэлгээ">
        ${[5, 4, 3, 2, 1].map((n) => `
          <input type="radio" name="rating" id="star${n}" value="${n}" ${current.rating === n ? 'checked' : ''}>
          <label for="star${n}" title="${n} од">★</label>`).join('')}
      </div>
      <div class="form-group">
        <textarea id="comment" rows="4" maxlength="1000" placeholder="Үйлчилгээ, үнэ, орчин ямар байсан бэ?">${escapeHtml(current.comment)}</textarea>
        <div class="hint"><span id="char-count">${current.comment.length}</span>/1000</div>
      </div>
      <div class="actions">
        <button class="btn btn-small" type="submit">${editing ? 'Хадгалах' : 'Илгээх'}</button>
        ${editing ? '<button class="btn btn-outline btn-small" type="button" id="cancel-edit">Болих</button>' : ''}
      </div>
      <div id="review-msg" class="message"></div>
    </form>`;

  const comment = document.getElementById('comment');
  comment.addEventListener('input', () => { document.getElementById('char-count').textContent = comment.value.length; });
  const cancel = document.getElementById('cancel-edit');
  if (cancel) cancel.addEventListener('click', () => { editing = false; renderMyReview(); });
  document.getElementById('review-form').addEventListener('submit', submitReview);
}

async function submitReview(e) {
  e.preventDefault();
  const reviewMsg = document.getElementById('review-msg');
  const checked = document.querySelector('input[name="rating"]:checked');
  const body = { rating: checked ? Number(checked.value) : 0, comment: document.getElementById('comment').value.trim() };

  // Хөтөч дээр урьдчилан шалгах (сервер дээр дахин шалгана)
  if (!body.rating) { showMessage(reviewMsg, 'Одоор үнэлгээ өгнө үү.'); return; }
  if (body.comment.length < 3) { showMessage(reviewMsg, 'Сэтгэгдэл хамгийн багадаа 3 тэмдэгт.'); return; }

  try {
    if (editing) await api(`/api/providers/${providerId}/reviews/mine`, 'PUT', body);
    else await api(`/api/providers/${providerId}/reviews`, 'POST', body);
    editing = false;
    showMessage(msg, 'Сэтгэгдэл хадгалагдлаа. Баярлалаа!', 'success');
    reviewPage = 1;
    await Promise.all([loadProvider(), loadReviews()]); // дундаж үнэлгээ өөрчлөгдсөн
  } catch (err) {
    showMessage(reviewMsg, err.message);
  }
}

async function deleteReview() {
  if (!confirm('Сэтгэгдлээ устгах уу?')) return;
  try {
    await api(`/api/providers/${providerId}/reviews/mine`, 'DELETE');
    showMessage(msg, 'Сэтгэгдэл устгагдлаа.', 'success');
    await Promise.all([loadProvider(), loadReviews()]);
  } catch (err) {
    showMessage(msg, err.message);
  }
}

// ----- Сэтгэгдлийн жагсаалт -----
async function loadReviews() {
  const data = await api(`/api/providers/${providerId}/reviews?page=${reviewPage}`);
  myReview = data.my_review;
  renderMyReview();

  const loggedIn = Auth.isLoggedIn();
  document.getElementById('reviews').innerHTML = data.items.length
    ? data.items.map((r) => `
        <div class="reply">
          <div>${stars(r.rating)} <strong>${escapeHtml(r.author_name)}</strong>${r.is_mine ? ' <span class="tag tag-status">Та</span>' : ''}</div>
          <div class="meta">${formatDate(r.created_at)}${r.edited ? ' · зассан' : ''}</div>
          <div>${escapeHtml(r.comment).replace(/\n/g, '<br>')}</div>
          ${loggedIn && !r.is_mine ? `<button type="button" class="link-btn danger" data-report="${r.id}">⚠ Мэдээлэх</button>` : ''}
        </div>`).join('')
    : '<p class="meta">Сэтгэгдэл алга.</p>';

  // Хуудаслалт
  document.getElementById('review-pager').innerHTML = data.pages > 1 ? `
    <button class="btn btn-outline btn-small" ${data.page <= 1 ? 'disabled' : ''} data-go="${data.page - 1}">← Өмнөх</button>
    <span>${data.page} / ${data.pages}</span>
    <button class="btn btn-outline btn-small" ${data.page >= data.pages ? 'disabled' : ''} data-go="${data.page + 1}">Дараах →</button>` : '';
}

document.getElementById('review-pager').addEventListener('click', (e) => {
  const go = e.target.dataset.go;
  if (go) { reviewPage = Number(go); loadReviews().catch((err) => showMessage(msg, err.message)); }
});

// Зохисгүй сэтгэгдэл мэдээлэх (UC-07.3) — админ хянаж нууна
document.getElementById('reviews').addEventListener('click', async (e) => {
  const id = e.target.dataset.report;
  if (!id) return;
  const reason = prompt('Энэ сэтгэгдлийг яагаад зохисгүй гэж үзэж байна вэ?');
  if (!reason || !reason.trim()) return;
  try {
    const data = await api('/api/reports', 'POST', { target_type: 'review', target_id: Number(id), reason: reason.trim() });
    showMessage(msg, data.message, 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// ----- Ачаалах -----
let infoRendered = false;
async function loadProvider() {
  const p = await api('/api/providers/' + providerId);
  // Газрын зургийг нэг л удаа үүсгэнэ (дахин зурвал Leaflet алдаа өгнө)
  if (!infoRendered) {
    renderInfo(p);
    renderPrices(p.prices);
    infoRendered = true;
  }
  renderRatingSummary(p);
}

Promise.all([loadProvider(), loadReviews()]).catch((err) => {
  document.getElementById('info').innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
});
