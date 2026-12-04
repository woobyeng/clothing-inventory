import * as api from './data.js';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const tabs = { stock: '재고', register: '재고 등록', orders: '배송 요청', addresses: '배송지' };
const statuses = { pending: '배송 대기', shipped: '발송 완료', cancelled: '취소' };
const date = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });
const cart = new Map();
const selected = new Set();
let user, data, requestId, busy, previewUrl;
let tab = 'stock', filter = 'all', search = '', shipping = {};
const admin = () => ['owner', 'admin'].includes(user?.role);
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const values = form => Object.fromEntries(new FormData(form));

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
  return `<section class="panel login"><h1>로그인</h1>${!api.configured
    ? '<p>로그인하려면 Supabase 연결을 완료해 주세요.</p>'
    : `<form data-form="login">${field('이메일','email','type="email" required autocomplete="username"')}${field('비밀번호','password','type="password" required autocomplete="current-password"')}<button class="primary">로그인</button></form>`}</section>`;
}
function cartView() {
  const lines = [...cart].map(([id, qty]) => {
    const item = data.stock.find(row => row.id === id);
    const name = safe(item.product + ' / ' + item.size);
    return `<li>${name} <label>수량<input type="number" min="1" max="${Math.max(item.quantity, 1)}" value="${qty}" data-qty="${id}" aria-label="${name} 수량"></label><button data-remove="${id}">빼기</button></li>`;
  }).join('');
  return `<section class="panel" id="request-form"><h2>배송 요청</h2>${lines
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

function stockView() {
  const rows = data.stock.filter(row => (row.product + ' ' + row.size).toLowerCase().includes(search.toLowerCase()));
  return `<h1>재고</h1>
    ${!admin() && cart.size ? `<p class="cart-shortcut"><a href="#request-form">배송 요청으로 이동 (${cart.size}개 항목)</a></p>` : ''}<div class="${admin() ? '' : 'grid'}"><section class="panel">
    <form class="actions" data-form="search">${field('상품 검색','search','type="search"',search)}<button>검색</button></form>
    <div class="table-wrap"><table><thead><tr><th>상품</th><th>사이즈</th><th>재고</th><th>${admin() ? '수정' : '선택'}</th></tr></thead><tbody>
    ${rows.map(row => `<tr><td><div class="product-cell">${productPhoto(row.product)}<span>${safe(row.product)}</span></div></td><td>${safe(row.size)}</td><td>${row.quantity}</td>
    <td>${admin() ? `<button data-edit="${row.id}">수정</button>` : `<button data-add="${row.id}" ${row.quantity <= (cart.get(row.id) ?? 0) ? 'disabled' : ''}>담기</button>`}</td></tr>`).join('') || '<tr><td colspan="4">검색 결과가 없습니다.</td></tr>'}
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
    <strong>${safe(order.recipient)}</strong><span class="status">${statuses[order.status]}</span>
    <time datetime="${safe(order.created_at)}">${date.format(new Date(order.created_at))}</time></div>${addressText(order)}
    <ul>${order.order_items.map(line => `<li>${safe(line.product)} / ${safe(line.size)} · ${line.quantity}개</li>`).join('')}</ul></article>`).join('') || '<p>배송 요청이 없습니다.</p>'}</section>`;
}
function addressesView() {
  return `<h1>배송지</h1><div class="grid"><section class="panel"><h2>등록한 배송지</h2>
    ${data.addresses.map(row => `<article class="order"><strong>${safe(row.recipient)}</strong>${addressText(row)}</article>`).join('') || '<p>등록한 배송지가 없습니다.</p>'}</section>
    <section class="panel"><h2>배송지 등록</h2><form data-form="address">${addressFields()}<button class="primary">등록</button></form></section></div>`;
}
function render() {
  clearPreview();
  $('#account').innerHTML = user ? `${user.role === 'owner' ? '총관리자' : admin() ? '관리자' : '직원'} <button data-logout>로그아웃</button>` : '';
  $('#nav').innerHTML = user ? Object.entries(tabs).filter(([key]) => ['stock', 'orders'].includes(key) || admin()).map(([key,label]) =>
    `<button data-tab="${key}" ${tab === key ? 'aria-current="page"' : ''}>${label}</button>`).join('') : '';
  view.innerHTML = user ? data ? {stock:stockView,register:registrationView,orders:ordersView,addresses:addressesView}[tab]() : '<p>데이터를 불러오는 중입니다.</p>' : signInView();
}
function notify(text = '', error = false) {
  const message = $('#message');
  message.hidden = !text;
  message.textContent = text;
  message.classList.toggle('error', error);
}
async function refresh() {
  data = await api.load(user);
  selected.clear();
  render();
}
async function run(task) {
  if (busy) return;
  busy = true;
  notify();
  try { await task(); }
  catch (error) { notify(error.message === 'Invalid login credentials' ? '이메일과 비밀번호를 확인해 주세요.' : error.message || '처리에 실패했습니다.', true); }
  finally { busy = false; }
}

document.addEventListener('input', event => {
  if (event.target.form?.dataset.form === 'submit') shipping = values(event.target.form);
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.hasAttribute('data-stock-photo')) previewPhoto(input);
  if (input.dataset.qty && input.value && input.validity.valid) cart.set(input.dataset.qty, Number(input.value));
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
    tab = 'stock'; filter = 'all'; search = ''; shipping = {};
    cart.clear(); selected.clear();
    render();
  },
  async tab(next) { tab = next; await refresh(); },
  add(id) { cart.set(id, (cart.get(id) ?? 0) + 1); render(); },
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
  async login(fields) { user = await api.login(fields.email, fields.password); render(); await refresh(); },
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
  async address(fields) { await api.address(fields); await refresh(); notify('배송지를 등록했습니다.'); },
  async submit(fields) {
    const quantities = [...view.querySelectorAll('[data-qty]')];
    if (quantities.some(input => !input.reportValidity() || !input.value)) throw new Error('배송 수량을 확인해 주세요.');
    const lines = quantities.map(input => ({id:input.dataset.qty,qty:Number(input.value)}));
    requestId ??= crypto.randomUUID();
    await api.submit(requestId, fields, lines);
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
void run(async () => { user = await api.restore(); if (user) { render(); await refresh(); } });







