import * as api from './data.js?v=gray-1';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const tabs = { stock: '재고', register: '재고 등록', orders: '배송 요청', settings: '설정' };
const statuses = { pending: '배송 대기', shipped: '발송 완료', cancelled: '취소' };
const date = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });
const cart = new Map();
const selected = new Set();
let user, data, requestId, busy, previewUrl;
let stopStockWatch, stockOnline = false, stockSyncTimer, stockSyncInFlight = false, stockDirty = false;
let tab = 'stock', filter = 'all', search = '', shipping = {};
const admin = () => ['owner', 'admin'].includes(user?.role);
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const values = form => Object.fromEntries(new FormData(form));

const iconPaths = {
  stock: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7zm0 0l9 4 9-4m-9 4v10M7.5 5l9 4"/>',
  register: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8 4V2m8 2V2m-4 7v6m-3-3h6"/>',
  orders: '<path d="M3 5h12v12H3zm12 5h3l3 3v4h-6"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="2.4" fill="var(--surface)"/><circle cx="16" cy="17" r="2.4" fill="var(--surface)"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
function icon(name) {
  return `<svg class="ui-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}
function stockSummary() {
  const values = [
    ['상품 종류', new Set(data.stock.map(row => row.product)).size],
    ['재고 항목', data.stock.length],
    ['총 재고', data.stock.reduce((sum, row) => sum + row.quantity, 0)],
  ];
  return values.map(([label, count]) => `<div><dt>${label}</dt><dd>${count.toLocaleString('ko-KR')}</dd></div>`).join('');
}

function field(label, name, attributes = '', value = '') {
  return `<label>${label}<input name="${name}" ${attributes} value="${safe(value)}"></label>`;
}
function addressFields(address = {}) {
  return field('수령인', 'recipient', 'required maxlength="100" autocomplete="name"', address.recipient)
    + field('연락처', 'phone', 'required type="tel" maxlength="40" autocomplete="tel"', address.phone)
    + `<label>배송 주소<textarea name="address" required maxlength="300" autocomplete="street-address">${safe(address.address)}</textarea></label>`;
}
const addressText = row => `<div class="details">${safe(row.phone)} · ${safe(row.address)}</div>`;

function signInView() {
  return `<section class="panel login"><div class="login-icon">${icon('stock')}</div><h1>로그인</h1>${!api.configured
    ? '<p>로그인하려면 Supabase 연결을 완료해 주세요.</p>'
    : `<form data-form="login">${field('이메일','email','type="email" required autocomplete="username"')}${field('비밀번호','password','type="password" required autocomplete="current-password"')}<button class="primary">로그인</button></form>`}</section>`;
}
function cartView() {
  const lines = [...cart].map(([id, qty]) => {
    const item = data.stock.find(row => row.id === id);
    const name = safe(item.product + ' / ' + item.size);
    return `<li>${name} <label>수량<input type="number" min="1" max="${item.quantity}" value="${qty}" data-qty="${id}" aria-label="${name} 수량"></label><small data-available="${id}"></small><button data-remove="${id}">빼기</button></li>`;
  }).join('');
  return `<section class="panel" id="request-form"><h2 tabindex="-1">배송 요청</h2>${lines
    ? `<ul class="cart">${lines}</ul><form data-form="submit">${addressFields(shipping)}<button class="primary">요청 확정</button></form>`
    : '<p>배송할 상품을 담아 주세요.</p>'}</section>`;
}
function productPhoto(product) {
  const photo = data.photosByProduct.get(product);
  if (photo?.url) return `<img class="product-photo" src="${safe(photo.url)}" alt="${safe(product)} 사진" loading="lazy" decoding="async">`;
  if (photo?.sample_sheet) {
    const x = (photo.sample_slot % 5) * 25;
    const y = Math.floor(photo.sample_slot / 5) * 100;
    return `<span class="product-photo sample-${photo.sample_sheet}" role="img" aria-label="${safe(product)} 샘플 사진" style="background-position:${x}% ${y}%"></span>`;
  }
  return '';
}

function photoForm() {
  const products = [...new Set(data.stock.map(row => row.product))];
  if (!products.length) return '';
  return `<details class="panel"><summary>상품 사진 등록·변경</summary>
    <form data-form="photo" class="photo-form">
      <label>상품<select name="product" required>
        ${products.map(product => `<option value="${safe(product)}">${safe(product)}</option>`).join('')}
      </select></label>
      <label>사진<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required></label>
      <button class="primary">사진 저장</button>
    </form></details>`;
}
function registrationView() {
  return `<h1>재고 등록</h1><section class="panel registration-panel">
    <form data-form="stock">
      ${field('상품명', 'product', 'required maxlength="100"')}
      <div class="registration-fields">
        ${field('사이즈', 'size', 'required maxlength="30" placeholder="예: M"')}
        ${field('재고 수량', 'quantity', 'type="number" min="0" max="1000000" required inputmode="numeric"')}
      </div>
      <fieldset class="photo-picker">
        <legend>상품 사진 <span class="muted">(선택)</span></legend>
        <div class="actions">
          <label class="picker-option">
            <input name="photo" type="file" accept="image/*" data-stock-photo>
            <span class="desktop-picker">사진 파일 선택</span><span class="mobile-picker">갤러리에서 선택</span>
          </label>
          <label class="picker-option mobile-picker">
            <input name="cameraPhoto" type="file" accept="image/*" capture="environment" data-stock-photo>
            <span>카메라로 촬영</span>
          </label>
        </div>
        <img id="stock-photo-preview" class="registration-preview" alt="선택한 상품 사진 미리보기" hidden>
        <p id="stock-photo-name" class="muted details" aria-live="polite"></p>
      </fieldset>
      <button class="primary">재고 등록</button>
    </form></section>${photoForm()}`;
}

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
}

function previewPhoto(input) {
  const file = input.files[0];
  const image = $('#stock-photo-preview');
  const caption = $('#stock-photo-name');
  if (!file && input.form.querySelector('input[data-stock-photo]:not([name="' + input.name + '"])').files.length) return;
  clearPreview();
  image.hidden = true;
  image.removeAttribute('src');
  caption.textContent = '';
  if (!file) return;
  for (const other of input.form.querySelectorAll('[data-stock-photo]')) {
    if (other !== input) other.value = '';
  }
  previewUrl = URL.createObjectURL(file);
  image.src = previewUrl;
  image.hidden = false;
  image.onerror = () => { image.hidden = true; };
  caption.textContent = file.name;
}

function stockQuantity(quantity) {
  const low = quantity <= data.lowStockThreshold;
  const value = quantity === 0 ? '품절' : quantity.toLocaleString('ko-KR') + '개';
  return `<span class="stock-count${low ? ' low-stock' : ''}">${value}${low ? '<span class="stock-alert" aria-hidden="true">!</span><span class="visually-hidden"> 재고 부족</span>' : ''}</span>`;
}

function stockRows() {
  const rows = data.stock.filter(row => (row.product + ' ' + row.size).toLowerCase().includes(search.toLowerCase()));
  return rows.map(row => `<tr><td><div class="product-cell">${productPhoto(row.product)}<span>${safe(row.product)}</span></div></td><td><span class="size-chip">${safe(row.size)}</span></td><td>${stockQuantity(row.quantity)}</td>
    <td>${admin() ? `<button data-edit="${row.id}">수정</button>` : `<button data-add="${row.id}" ${row.quantity <= (cart.get(row.id) ?? 0) ? 'disabled' : ''}>담기</button>`}</td></tr>`).join('') || '<tr><td colspan="4">검색 결과가 없습니다.</td></tr>';
}

function stockView() {
  return `<div class="page-heading"><h1>재고</h1>${admin() ? `<button class="primary" data-tab="register">${icon('plus')}재고 등록</button>` : ''}</div>
    ${admin() ? `<dl class="stock-summary" id="stock-summary">${stockSummary()}</dl>` : ''}
    <div class="${admin() ? '' : 'grid'}"><section class="panel">
    <form class="search-form" data-form="search"><label class="search-box">${icon('search')}<span class="visually-hidden">상품 검색</span><input name="search" type="search" value="${safe(search)}" placeholder="상품명 또는 사이즈 검색"></label><button>검색</button></form>
    <div class="table-wrap"><table><thead><tr><th>상품</th><th>사이즈</th><th>재고</th><th>${admin() ? '수정' : '선택'}</th></tr></thead><tbody id="stock-rows">
    ${stockRows()}
    </tbody></table></div></section>${admin() ? '' : cartView()}</div>`;
}
function ordersView() {
  const rows = data.orders.filter(row => filter === 'all' || row.status === filter);
  return `<h1>${admin() ? '배송 요청' : '내 배송 요청'}</h1><section class="panel">
    <div class="actions"><label>배송 상태<select id="filter"><option value="all">전체</option>
    ${Object.entries(statuses).map(([id,label]) => `<option value="${id}" ${filter === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    ${admin() ? '<button class="primary" data-finish="shipped" disabled>선택 발송 완료</button><button data-finish="cancelled" disabled>선택 취소</button>' : ''}</div>
    ${rows.map(order => `<article class="order details"><div class="actions">
    ${admin() && order.status === 'pending' ? `<input type="checkbox" data-select="${order.id}" aria-label="${safe(order.recipient)} 요청 선택">` : ''}
    <strong>${safe(order.recipient)}</strong><span class="status status-${order.status}">${statuses[order.status]}</span>
    <time datetime="${safe(order.created_at)}">${date.format(new Date(order.created_at))}</time></div>${addressText(order)}
    <ul>${order.order_items.map(line => `<li>${safe(line.product)} / ${safe(line.size)} · ${line.quantity}개</li>`).join('')}</ul></article>`).join('') || '<p>배송 요청이 없습니다.</p>'}</section>`;
}
function settingsView() {
  return `<h1>설정</h1><section class="panel registration-panel"><h2>부족 재고 표시</h2>
    <form data-form="settings">
      ${field('부족 재고 기준 (개)', 'threshold', 'type="number" min="0" max="1000000" step="1" required inputmode="numeric"', data.lowStockThreshold)}
      <p class="muted">사이즈별 남은 재고가 기준 이하이면 빨간색과 느낌표로 표시합니다.</p>
      <button class="primary">저장</button>
    </form></section>`;
}

function renderCartButton() {
  const button = $('#cart-button');
  const count = [...cart.values()].reduce((total, quantity) => total + quantity, 0);
  button.hidden = !user || admin() || count === 0;
  button.setAttribute('aria-label', `담은 상품 ${count}개, 배송 요청으로 이동`);
  $('#cart-count').textContent = count;
}

function syncCartAvailability() {
  for (const input of view.querySelectorAll('[data-qty]')) {
    const id = input.dataset.qty;
    const available = data.stock.find(row => row.id === id)?.quantity ?? 0;
    input.max = available;
    const note = view.querySelector(`[data-available="${id}"]`);
    note.textContent = Number(input.value) > available
      ? `재고 부족 · 현재 ${available}개`
      : `현재 재고 ${available}개`;
    note.classList.toggle('shortage', Number(input.value) > available);
  }
}

function queueStockSync() {
  if (!user) return;
  stockDirty = true;
  if (busy || stockSyncInFlight || stockSyncTimer) return;
  stockSyncTimer = setTimeout(syncStock, 60);
}

async function syncStock() {
  clearTimeout(stockSyncTimer);
  stockSyncTimer = undefined;
  if (!user || !data || busy || stockSyncInFlight || !stockDirty) return;
  const sessionUser = user;
  const currentData = data;
  stockDirty = false;
  stockSyncInFlight = true;
  try {
    const [rows, threshold] = await Promise.all([api.loadStock(), api.loadThreshold()]);
    if (user !== sessionUser) return;
    if (busy || data !== currentData) {
      queueStockSync();
      return;
    }
    data.stock = rows;
    data.lowStockThreshold = threshold;
    const table = $('#stock-rows');
    if (table) table.innerHTML = stockRows();
    const summary = $('#stock-summary');
    if (summary) summary.innerHTML = stockSummary();
    syncCartAvailability();
  } catch {
    if (user === sessionUser) stockOnline = false;
  } finally {
    stockSyncInFlight = false;
    if (stockDirty) queueStockSync();
  }
}

async function startStockWatch() {
  const sessionUser = user;
  try {
    stopStockWatch = await api.watchStock(queueStockSync, online => {
      if (user !== sessionUser) return;
      stockOnline = online;
      queueStockSync();
    });
  } catch {
    stockOnline = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') queueStockSync();
});
window.addEventListener('online', queueStockSync);
setInterval(() => {
  if (!stockOnline && document.visibilityState === 'visible') queueStockSync();
}, 15000);

function render() {
  clearPreview();
  $('#account').innerHTML = user ? `<span class="account-role">${user.role === 'owner' ? '총관리자' : admin() ? '관리자' : '직원'}</span> <button data-logout>로그아웃</button>` : '';
  $('#nav').innerHTML = user ? Object.entries(tabs).filter(([key]) => ['stock', 'orders'].includes(key) || admin()).map(([key,label]) =>
    `<button data-tab="${key}" ${tab === key ? 'aria-current="page"' : ''}>${icon(key)}${label}</button>`).join('') : '';
  view.innerHTML = user ? data ? {stock:stockView,register:registrationView,orders:ordersView,settings:settingsView}[tab]() : '<p>데이터를 불러오는 중입니다.</p>' : signInView();
  renderCartButton();
  if (data) syncCartAvailability();
}
function notify(text = '', error = false) {
  const message = $('#message');
  message.hidden = !text;
  message.textContent = text;
  message.classList.toggle('error', error);
}
async function refresh() {
  data = await api.load();
  selected.clear();
  render();
}
async function run(task) {
  if (busy) return;
  busy = true;
  notify();
  try { await task(); }
  catch (error) { notify(error.message === 'Invalid login credentials' ? '이메일과 비밀번호를 확인해 주세요.' : error.message || '처리에 실패했습니다.', true); }
  finally { busy = false; if (stockDirty) queueStockSync(); }
}

document.addEventListener('input', event => {
  if (event.target.form?.dataset.form === 'submit') shipping = values(event.target.form);
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.hasAttribute('data-stock-photo')) previewPhoto(input);
  if (input.dataset.qty) {
    if (input.value && input.validity.valid) cart.set(input.dataset.qty, Number(input.value));
    syncCartAvailability();
    renderCartButton();
  }
  if (input.id === 'filter') {
    filter = input.value;
    selected.clear();
    render();
    $('#filter').focus();
  }
  if (input.dataset.select) {
    if (input.checked) selected.add(input.dataset.select);
    else selected.delete(input.dataset.select);
    document.querySelectorAll('[data-finish]').forEach(button => { button.disabled = !selected.size; });
  }
});
const actions = {
  async logout() {
    await api.logout();
    user = data = requestId = undefined;
    stockDirty = stockOnline = false;
    if (stopStockWatch) await stopStockWatch();
    stopStockWatch = undefined;
    tab = 'stock'; filter = 'all'; search = ''; shipping = {};
    cart.clear(); selected.clear();
    render();
  },
  async tab(next) { tab = next; await refresh(); },
  async openCart() {
    if (!cart.size || admin()) return;
    if (tab !== 'stock') {
      tab = 'stock';
      render();
      queueStockSync();
    }
    const section = $('#request-form');
    section.scrollIntoView({ block: 'start' });
    section.querySelector('h2').focus({ preventScroll: true });
  },
  add(id) {
    const row = data.stock.find(item => item.id === id);
    const count = (cart.get(id) ?? 0) + 1;
    if (!row || count > row.quantity) throw new Error('현재 남은 재고를 초과해 담을 수 없습니다.');
    cart.set(id, count);
    render();
  },
  remove(id) { cart.delete(id); render(); },
  async edit(id) {
    const row = data.stock.find(item => item.id === id);
    const value = prompt(row.product + ' / ' + row.size + ' 재고 수량', row.quantity);
    if (value === null) return;
    if (!/^\d+$/.test(value.trim()) || Number(value) > 1000000) throw new Error('0~1,000,000 사이의 정수를 입력해 주세요.');
    await api.stock({quantity:Number(value)}, id, row.quantity);
    await refresh();
    notify('재고를 수정했습니다.');
  },
  async finish(status) {
    if (!selected.size || !confirm(`선택한 ${selected.size}건을 ${statuses[status]} 처리할까요?`)) return;
    const count = await api.finish([...selected], status);
    await refresh();
    notify(`${count}건을 처리했습니다.`);
  },
};
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  const entry = button && Object.entries(button.dataset).find(([key]) => Object.hasOwn(actions, key));
  if (entry) void run(() => actions[entry[0]](entry[1]));
});

const forms = {
  async settings(fields) {
    const threshold = Number(fields.threshold);
    if (!admin() || !Number.isInteger(threshold) || threshold < 0 || threshold > 1000000) {
      throw new Error('부족 재고 기준은 0~1,000,000 사이의 정수로 입력해 주세요.');
    }
    await api.saveThreshold(threshold);
    data.lowStockThreshold = threshold;
    notify('부족 재고 기준을 저장했습니다.');
  },
  async login(fields) { user = await api.login(fields.email, fields.password); render(); await refresh(); await startStockWatch(); },
  search(fields) { search = fields.search; render(); $('#view [name="search"]').focus(); },
  async stock(fields) {
    const photo = [fields.photo, fields.cameraPhoto].find(file => file?.size > 0);
    await api.registerStock({ product: fields.product, size: fields.size, quantity: Number(fields.quantity) }, photo);
    search = fields.product;
    tab = 'stock';
    await refresh();
    notify('재고를 등록했습니다.');
  },
  async photo(fields) { await api.savePhoto(fields.product, fields.photo); await refresh(); notify('상품 사진을 저장했습니다.'); },
  async submit(fields) {
    const quantities = [...view.querySelectorAll('[data-qty]')];
    if (quantities.some(input => !input.reportValidity() || !input.value)) throw new Error('배송 수량을 확인해 주세요.');
    const lines = quantities.map(input => ({id:input.dataset.qty,qty:Number(input.value)}));
    requestId ??= crypto.randomUUID();
    try {
      await api.submit(requestId, fields, lines);
    } catch (error) {
      queueStockSync();
      if (error.message.startsWith('재고를 확인해 주세요.')) {
        const item = error.message.slice('재고를 확인해 주세요.'.length).trim();
        throw new Error(item ? `재고가 부족합니다. ${item} 수량을 확인해 주세요.` : '재고가 부족합니다. 담은 상품의 수량을 확인해 주세요.');
      }
      throw error;
    }
    requestId = undefined; shipping = {}; cart.clear();
    tab = 'orders'; filter = 'all';
    await refresh();
    notify('배송 요청을 등록했습니다.');
  },
};
document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const name = form.dataset.form;
  const fields = Object.fromEntries(Object.entries(values(form)).map(([key,value]) => [key,key === 'password' || typeof value !== 'string' ? value : value.trim()]));
  void run(async () => {
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      if (name !== 'search' && Object.values(fields).some(value => !value)) throw new Error('필수 항목을 입력해 주세요.');
      await forms[name](fields);
    } finally { button.disabled = false; }
  });
});

render();
void run(async () => { user = await api.restore(); if (user) { render(); await refresh(); await startStockWatch(); } });
