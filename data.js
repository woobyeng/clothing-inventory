const {url,publishableKey}=window.INVENTORY_CONFIG;
export const demo=!url||!publishableKey;
const db=demo?null:(await import('https://esm.sh/@supabase/supabase-js@2.89.0')).createClient(url,publishableKey);
const key='apparel-demo-v1';
const seed=['티셔츠','코튼 셔츠','맨투맨'].flatMap((product,p)=>['S','M','L'].map((size,s)=>({id:String(p*3+s),product,size,quantity:8-s*4})));
const read=()=>JSON.parse(localStorage.getItem(key))??{stock:seed,orders:[],addresses:[]};
function edit(fn){
  const run=()=>{const data=read();const result=fn(data);localStorage.setItem(key,JSON.stringify(data));return result;};
  return navigator.locks?navigator.locks.request(key,run):run();
}
async function checked(query){
  const {data,error}=await query;
  if(error) throw error;
  return data;
}
export async function login(email,password){
  await checked(db.auth.signInWithPassword({email,password}));
  return restore();
}
export async function restore(){
  if(demo)return null;
  const {session}=await checked(db.auth.getSession());
  if(!session)return null;
  const user=await checked(db.from('staff').select('id,role').eq('id',session.user.id).maybeSingle());
  if(!user){await logout();throw new Error('사전 등록된 계정만 사용할 수 있습니다.');}
  return user;
}
export async function logout(){if(db) await checked(db.auth.signOut());}
async function list(table,columns,sort,ascending=true){
  const rows=[];
  for(let start=0;;start+=500){
    const page=await checked(db.from(table).select(columns).order(sort,{ascending}).order('id').range(start,start+499));
    rows.push(...page);
    if(page.length<500)return rows;
  }
}
export async function load(user){
  if(demo){
    const data=read();
    return user.role==='admin'?data:{stock:data.stock,addresses:[],orders:data.orders.filter(order=>order.owner===user.id)};
  }
  const [stock,orders,addresses]=await Promise.all([
    list('stock','*','product'),list('orders','*,order_items(*)','created_at',false),
    user.role==='admin'?list('addresses','*','recipient'):[],
  ]);
  return {stock,orders,addresses};
}
export async function stock(item,id,expected){
  if(!demo){
    if(!id)return checked(db.from('stock').insert(item));
    const updated=await checked(db.from('stock').update({quantity:item.quantity}).eq('id',id).eq('quantity',expected).select('id').maybeSingle());
    if(!updated)throw new Error('재고가 변경되었습니다. 재고 탭을 다시 열고 확인해 주세요.');
    return;
  }
  return edit(data=>{
    if(id){
      const row=data.stock.find(row=>row.id===id);
      if(row.quantity!==expected)throw new Error('재고가 변경되었습니다. 재고 탭을 다시 열고 확인해 주세요.');
      row.quantity=item.quantity;
    }
    else{
      if(data.stock.some(row=>row.product===item.product&&row.size===item.size))throw new Error('이미 등록된 상품과 사이즈입니다.');
      data.stock.push({...item,id:crypto.randomUUID()});
    }
  });
}
export function address(fields){
  if(!demo)return checked(db.from('addresses').insert(fields));
  return edit(data=>data.addresses.push({...fields,id:crypto.randomUUID()}));
}
export function submit(user,id,fields,lines){
  if(!demo)return checked(db.rpc('submit_order',{request_id:id,recipient_name:fields.recipient,contact:fields.phone,delivery_address:fields.address,lines}));
  return edit(data=>{
    if(data.orders.some(order=>order.id===id))return;
    const order_items=lines.map(({id,qty})=>{
      const item=data.stock.find(row=>row.id===id);
      if(!item||item.quantity<qty)throw new Error('재고가 부족합니다. '+(item?.product??''));
      item.quantity-=qty;
      return {stock_id:id,product:item.product,size:item.size,quantity:qty};
    });
    data.orders.unshift({...fields,id,owner:user.id,status:'pending',created_at:new Date().toISOString(),order_items});
  });
}
export function finish(ids,status){
  if(!demo)return checked(db.rpc('finish_orders',{order_ids:ids,next_status:status}));
  return edit(data=>{
    const orders=data.orders.filter(order=>ids.includes(order.id)&&order.status==='pending');
    for(const order of orders){
      order.status=status;
      if(status==='cancelled')for(const line of order.order_items)data.stock.find(row=>row.id===line.stock_id).quantity+=line.quantity;
    }
    return orders.length;
  });
}

