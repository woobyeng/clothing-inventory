const { url, publishableKey } = window.INVENTORY_CONFIG ?? {};
export const configured = Boolean(url && publishableKey);
let connection;

function connect() {
  if (!configured) throw new Error('Supabase 연결 설정이 필요합니다.');
  connection ??= import('https://esm.sh/@supabase/supabase-js@2.89.0')
    .then(({ createClient }) => createClient(url, publishableKey))
    .catch(error => {
      connection = undefined;
      throw error;
    });
  return connection;
}

async function checked(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function login(email, password) {
  const db = await connect();
  await checked(db.auth.signInWithPassword({ email, password }));
  return restore();
}

export async function restore() {
  if (!configured) return null;
  const db = await connect();
  const { session } = await checked(db.auth.getSession());
  if (!session) return null;
  const user = await checked(db.from('staff').select('id,role').eq('id', session.user.id).maybeSingle());
  if (!user) {
    await logout();
    throw new Error('사전 등록된 계정만 사용할 수 있습니다.');
  }
  return user;
}

export async function logout() {
  const db = await connect();
  await checked(db.auth.signOut());
}

async function list(db, table, columns, sort, ascending = true, tieBreak = 'id') {
  const rows = [];
  for (let start = 0; ; start += 500) {
    const page = await checked(db.from(table).select(columns).order(sort, { ascending }).order(tieBreak).range(start, start + 499));
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}

export async function load(user) {
  const db = await connect();
  const [stock, orders, addresses, photos] = await Promise.all([
    list(db, 'stock', '*', 'product'),
    list(db, 'orders', '*,order_items(*)', 'created_at', false),
    ['owner', 'admin'].includes(user.role) ? list(db, 'addresses', '*', 'recipient') : [],
    list(db, 'product_photos', '*', 'product', true, 'product'),
  ]);
  const paths = photos.flatMap(photo => photo.object_path ? [photo.object_path] : []);
  const signed = paths.length
    ? await checked(db.storage.from('product-photos').createSignedUrls(paths, 3600))
    : [];
  const urls = new Map(signed.map(item => [item.path, item.signedUrl]));
  const photosByProduct = new Map(photos.map(photo => [
    photo.product,
    { ...photo, url: urls.get(photo.object_path) },
  ]));
  return { stock, orders, addresses, photosByProduct };
}

export async function stock(item, id, expected) {
  const db = await connect();
  if (!id) return checked(db.from('stock').insert(item));
  const updated = await checked(db.from('stock').update({ quantity: item.quantity }).eq('id', id).eq('quantity', expected).select('id').maybeSingle());
  if (!updated) throw new Error('재고가 변경되었습니다. 재고 탭을 다시 열고 확인해 주세요.');
}

export async function address(fields) {
  const db = await connect();
  return checked(db.from('addresses').insert(fields));
}

export async function submit(id, fields, lines) {
  const db = await connect();
  return checked(db.rpc('submit_order', {
    request_id: id,
    recipient_name: fields.recipient,
    contact: fields.phone,
    delivery_address: fields.address,
    lines,
  }));
}

export async function finish(ids, status) {
  const db = await connect();
  return checked(db.rpc('finish_orders', { order_ids: ids, next_status: status }));
}


export async function savePhoto(product, file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('5MB 이하의 JPG, PNG 또는 WebP 사진을 선택해 주세요.');
  }
  const db = await connect();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(product));
  const path = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  await checked(db.storage.from('product-photos').upload(path, file, {
    upsert: true, contentType: file.type, cacheControl: '0',
  }));
  await checked(db.from('product_photos').upsert({
    product, object_path: path, sample_sheet: null, sample_slot: null,
  }));
}
