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

export async function load() {
  const db = await connect();
  const [stock, orders, photos, lowStockThreshold] = await Promise.all([
    list(db, 'stock', '*', 'product'),
    list(db, 'orders', '*,order_items(*)', 'created_at', false),
    list(db, 'product_photos', '*', 'product', true, 'product'),
    loadThreshold(),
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
  return { stock, orders, photosByProduct, lowStockThreshold };
}

export async function stock(item, id, expected) {
  const db = await connect();
  if (!id) return checked(db.from('stock').insert(item));
  const updated = await checked(db.from('stock').update({ quantity: item.quantity }).eq('id', id).eq('quantity', expected).select('id').maybeSingle());
  if (!updated) throw new Error('재고가 변경되었습니다. 재고 탭을 다시 열고 확인해 주세요.');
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

async function compatiblePhoto(file) {
  const supported = ['image/jpeg', 'image/png', 'image/webp'];
  if (supported.includes(file.type) && file.size <= 5 * 1024 * 1024) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (jpeg && jpeg.size <= 5 * 1024 * 1024) return jpeg;
  } catch {
    throw new Error('이 사진을 열 수 없습니다. JPG, PNG 또는 WebP 사진을 선택해 주세요.');
  } finally {
    bitmap?.close();
  }
  throw new Error('사진을 5MB 이하로 줄여 다시 선택해 주세요.');
}

export async function registerStock(item, file) {
  const db = await connect();
  let photoPath = null;
  if (file) {
    const existing = await checked(db.from('stock').select('id').eq('product', item.product).eq('size', item.size).maybeSingle());
    if (existing) throw new Error('이미 등록된 상품과 사이즈입니다. 재고 탭에서 수량을 수정해 주세요.');
    const photo = await compatiblePhoto(file);
    const digest = await crypto.subtle.digest('SHA-256', await photo.arrayBuffer());
    photoPath = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    await checked(db.storage.from('product-photos').upload(photoPath, photo, {
      upsert: true, contentType: photo.type, cacheControl: '3600',
    }));
  }
  return checked(db.rpc('register_stock', {
    p_product: item.product, p_size: item.size, p_quantity: item.quantity, p_photo_path: photoPath,
  }));
}

export async function loadStock() {
  const db = await connect();
  return list(db, 'stock', '*', 'product');
}

export async function watchStock(onChange, onStatus) {
  const db = await connect();
  const channel = db.channel('inventory-stock')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stock' }, onChange)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'inventory_settings' }, onChange)
    .subscribe(status => onStatus(status === 'SUBSCRIBED'));
  return () => db.removeChannel(channel);
}

export async function loadThreshold() {
  const db = await connect();
  const row = await checked(db.from('inventory_settings').select('low_stock_threshold').eq('id', 1).single());
  return row.low_stock_threshold;
}

export async function saveThreshold(threshold) {
  const db = await connect();
  return checked(db.from('inventory_settings').update({ low_stock_threshold: threshold }).eq('id', 1).select('id').single());
}
