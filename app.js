'use strict';
/* ================= PLATASTONE =================
   Sections: 1 Data  2 Helpers  3 Store pages  4 Checkout  5 Tracking/Info  6 Admin  7 Router */

/* ---------- 1. SUPABASE CONNECTION + DATA ----------
   Credentials live in config.js. All shop data is stored in Supabase; only the cart stays in the browser. */
const $ = (s) => document.querySelector(s);
const safeStore = (n) => { try { const s = window[n]; s.setItem('__t', '1'); s.removeItem('__t'); return s; } catch { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; } };
const LSX = safeStore('localStorage');
const ld = (k, d) => { try { const v = LSX.getItem('pl_' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
const sv = (k, v) => LSX.setItem('pl_' + k, JSON.stringify(v));
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STATUS = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered'];
const PAY = ['Cash on Delivery', 'GCash', 'Maya', 'Credit/Debit Card', 'Bank Transfer'];
const ship = (t) => (!t || t >= 3000 ? 0 : 150); // free delivery over ₱3,000 (the server applies the same rule)
const fd = (e) => Object.fromEntries(new FormData(e.target));

const sb = (window.supabase && typeof SUPABASE_URL !== 'undefined' && SUPABASE_URL && !SUPABASE_URL.includes('YOUR-PROJECT')) ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let P = [], C = [], O = [], U = [], ME = null, cart = ld('cart', []), S = null, ADM = false, fails = 0, lock = 0;
const save = () => sv('cart', cart);
const toOrder = (r) => ({ id: r.id, date: r.created_at, status: r.status, pay: r.pay, ref: r.ref, sub: +r.subtotal, fee: +r.fee, total: +r.total,
  customer: { name: r.customer_name, email: r.customer_email, phone: r.phone, address: r.address, city: r.city },
  items: (r.order_items || []).map((i) => ({ id: i.product_id, name: i.name, price: +i.price, qty: i.qty })) });

async function refresh() { // reload everything the current visitor is allowed to see (Row Level Security decides)
  const [c, p] = await Promise.all([sb.from('categories').select('name').order('name'), sb.from('products').select('*').order('id')]);
  C = (c.data || []).map((x) => x.name);
  P = (p.data || []).map((r) => ({ id: r.id, name: r.name, cat: r.category, price: +r.price, stock: r.stock, icon: r.icon, desc: r.description }));
  O = []; U = []; ME = null;
  if (ADM || S) { const o = await sb.from('orders').select('*, order_items(*)').order('created_at', { ascending: false }); O = (o.data || []).map(toOrder); }
  if (ADM) { const u = await sb.from('customers').select('*').order('id'); U = u.data || []; }
  if (S) { const m = await sb.from('customers').select('*').eq('user_id', S.id).maybeSingle(); ME = m.data; }
}
async function applySession(ses) { // admin = a row in public.admins (checked by the database), never a browser flag
  S = null; ADM = false; if (!ses) return;
  const u = ses.user, a = await sb.from('admins').select('user_id').eq('user_id', u.id);
  if (a.data && a.data.length) ADM = true; else S = { role: 'user', id: u.id, email: u.email, name: (u.user_metadata && u.user_metadata.name) || u.email };
}
async function dbDo(q, msg) { const { error } = await q; if (error) return toast(error.message, 1); await refresh(); route(); if (msg) toast(msg); }
async function trackOrder(id) { const { data } = await sb.rpc('track_order', { p_id: id }); return data || null; }
async function logout() { await sb.auth.signOut(); S = null; ADM = false; O = []; U = []; ME = null; location.hash = '#/login'; route(); toast('Logged out'); }
async function adminLogout() { await sb.auth.signOut(); S = null; ADM = false; O = []; U = []; ME = null; location.hash = '#/admin-login'; route(); toast('Admin logged out'); }
async function boot() {
  if (!sb) { $('#app').innerHTML = '<section class="wrap narrow"><div class="panel"><h3>Supabase is not connected</h3><p>Open <b>config.js</b>, paste your Supabase project URL and anon key, then reload this page.</p></div></section>'; return; }
  const { data } = await sb.auth.getSession(); await applySession(data.session); await refresh(); route();
}

/* ---------- 2. HELPERS ---------- */
function toast(m, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = m; $('#toasts').append(t); setTimeout(() => t.remove(), 2800); }
const ask = (msg, fn) => { if (confirm(msg)) fn(); };
const nf = () => '<section class="wrap narrow"><h2>Page not found</h2><p>That page does not exist. Try one of these:</p><p><a class="btn" href="#/login">Customer login</a> <a class="btn ghost" href="#/home">Store</a> <a class="btn ghost" href="#/admin-login">Admin login</a></p></section>';
const newId = (a) => Math.max(0, ...a.map((x) => x.id)) + 1;

/* Generic form modal. fields: {k,l,t,o,p,r}; t = text|number|email|select|textarea */
function modal(title, fields, vals, onOk, okText = 'Save') {
  const d = document.createElement('div'); d.className = 'modal';
  const inp = (f) => f.t === 'select'
    ? `<select name="${f.k}" required>${f.o.map((o) => `<option value="${esc(o.v ?? o)}" ${String(o.v ?? o) === String(vals[f.k]) ? 'selected' : ''}>${esc(o.n ?? o)}</option>`).join('')}</select>`
    : f.t === 'textarea' ? `<textarea name="${f.k}" required>${esc(vals[f.k])}</textarea>`
    : `<input name="${f.k}" type="${f.t || 'text'}" value="${esc(vals[f.k])}" required ${f.p ? `pattern="${f.p}" title="${f.h || ''}"` : ''} ${f.t === 'number' ? 'min="0" step="any"' : ''}>`;
  d.innerHTML = `<form class="box"><h3>${title}</h3>${fields.map((f) => `<label>${f.l}${inp(f)}</label>`).join('')}<div class="row"><button type="button" class="btn ghost" data-x>Cancel</button><button class="btn">${okText}</button></div></form>`;
  d.onclick = (e) => { if (e.target === d || e.target.dataset.x !== undefined) d.remove(); };
  d.querySelector('form').onsubmit = (e) => { e.preventDefault(); if (onOk(Object.fromEntries(new FormData(e.target))) !== false) d.remove(); };
  document.body.append(d);
}
const tbl = (h, r) => `<div class="tw"><table><tr>${h.map((x) => `<th>${x}</th>`).join('')}</tr>${r.join('') || `<tr><td colspan="${h.length}" class="empty">Nothing here yet.</td></tr>`}</table></div>`;

/* ---------- 3. STORE PAGES ---------- */
const V = {}, A = {};
const cartItems = () => cart.map((c) => ({ ...P.find((p) => p.id === c.id), qty: c.qty })).filter((i) => i.name);
const cartTotal = () => cartItems().reduce((s, i) => s + i.price * i.qty, 0);
const sum = (t) => `<p class="kv"><span>Subtotal</span>${peso(t)}</p><p class="kv"><span>Delivery</span>${ship(t) ? peso(ship(t)) : 'Free'}</p><p class="kv tot"><span>Total</span>${peso(t + ship(t))}</p>`;

function add(id, q = 1) {
  const p = P.find((x) => x.id === id), c = cart.find((x) => x.id === id), n = (c ? c.qty : 0) + q;
  if (n > p.stock) return toast('Only ' + p.stock + ' of ' + p.name + ' in stock', 1);
  c ? (c.qty = n) : cart.push({ id, qty: q }); save(); route(); toast(p.name + ' added to cart');
}
function qty(id, d) {
  const c = cart.find((x) => x.id === id), p = P.find((x) => x.id === id);
  if (!d) cart = cart.filter((x) => x !== c);
  else { if (c.qty + d > p.stock) return toast('Not enough stock', 1); c.qty += d; if (c.qty < 1) cart = cart.filter((x) => x !== c); }
  save(); route();
}
const card = (p) => `<article class="card"><a href="#/product/${p.id}" class="img" style="--h:${p.id * 37 % 360}" aria-label="${esc(p.name)}">${p.icon}</a><div class="ci"><small>${esc(p.cat)}</small><h4>${esc(p.name)}</h4><p>${esc(p.desc)}</p><div class="row"><b>${peso(p.price)}</b><button class="btn sm" ${p.stock ? '' : 'disabled'} onclick="add(${p.id})">${p.stock ? 'Add to cart' : 'Sold out'}</button></div></div></article>`;

V.home = () => `<section class="hero"><div><h1>Silver and stone, made to be worn daily.</h1><p>Rings, necklaces, earrings, watches and bags chosen for how they feel at 9 a.m. and still look right at 9 p.m.</p><a class="btn" href="#/shop">Shop accessories</a> <a class="btn ghost" href="#/track">Track an order</a></div><div class="gem" role="img" aria-label="Faceted gemstone"></div></section>
<section class="wrap"><h2>Shop by category</h2><div class="chips">${C.map((c) => `<a href="#/shop/${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>
<h2>Featured pieces</h2><div class="grid">${P.filter((p) => p.stock).slice(0, 4).map(card).join('')}</div>
<div class="perks"><div><b>Delivery</b>Free on orders over ₱3,000</div><div><b>Payment</b>Cash on Delivery, GCash, Maya and more</div><div><b>Returns</b>7 days for unworn items</div></div></section>`;

V.shop = (cat) => { cat = cat ? decodeURIComponent(cat) : ''; return `<section class="wrap"><h2>Shop</h2><div class="bar"><input id="q" type="search" placeholder="Search by product name" oninput="filt()"><select id="cf" onchange="filt()"><option value="">All categories</option>${C.map((c) => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><select id="sf" onchange="filt()"><option value="">Sort by</option><option value="a">Price: low to high</option><option value="d">Price: high to low</option></select></div><div class="grid" id="g"></div></section>`; };
function filt() {
  const q = $('#q').value.toLowerCase(), c = $('#cf').value, s = $('#sf').value;
  const r = P.filter((p) => p.name.toLowerCase().includes(q) && (!c || p.cat === c));
  if (s) r.sort((a, b) => (s === 'a' ? a.price - b.price : b.price - a.price));
  $('#g').innerHTML = r.map(card).join('') || '<p class="empty">No products match your search.</p>';
}

V.product = (id) => {
  const p = P.find((x) => x.id == id); if (!p) return nf();
  return `<section class="wrap detail"><div class="img big" style="--h:${p.id * 37 % 360}">${p.icon}</div><div><small>${esc(p.cat)}</small><h1>${esc(p.name)}</h1><h2>${peso(p.price)}</h2><p>${esc(p.desc)}</p><p class="${p.stock ? 'ok' : 'bad'}">${p.stock ? p.stock + ' in stock' : 'Out of stock'}</p><div class="row" style="justify-content:flex-start"><input id="dq" type="number" min="1" max="${p.stock}" value="1" class="qty" aria-label="Quantity"><button class="btn" ${p.stock ? '' : 'disabled'} onclick="add(${p.id},Math.max(1,Math.floor(+$('#dq').value)||1))">Add to cart</button></div><p><a href="#/shop">Back to shop</a></p></div></section>`;
};

V.cart = () => {
  const it = cartItems();
  if (!it.length) return '<section class="wrap"><h2>Your cart</h2><p class="empty">Your cart is empty. <a href="#/shop">Browse the shop</a></p></section>';
  return `<section class="wrap"><h2>Your cart</h2><div class="split"><div class="tw"><table>${it.map((i) => `<tr><td>${i.icon} <b>${esc(i.name)}</b><br><small>${peso(i.price)} each</small></td><td class="act"><button class="btn sm ghost" onclick="qty(${i.id},-1)" aria-label="Decrease">−</button> ${i.qty} <button class="btn sm ghost" onclick="qty(${i.id},1)" aria-label="Increase">+</button></td><td>${peso(i.price * i.qty)}</td><td><button class="btn sm danger" onclick="qty(${i.id},0)">Remove</button></td></tr>`).join('')}</table></div><aside class="panel"><h3>Summary</h3>${sum(cartTotal())}<a class="btn full" href="#/checkout">Go to checkout</a></aside></div></section>`;
};

/* ---------- 4. CHECKOUT ---------- */
let draft = null;
V.checkout = () => {
  const it = cartItems(); if (!it.length) return V.cart(); const d = draft || (S && S.role === 'user' ? { ...ME, name: S.name, email: S.email } : {});
  return `<section class="wrap"><h2>Checkout</h2><div class="split"><form class="panel" onsubmit="review(event)"><h3>Customer and delivery details</h3><div class="two"><label>Full name<input name="name" required minlength="3" value="${esc(d.name)}"></label><label>Email<input name="email" type="email" required value="${esc(d.email)}"></label><label>Mobile (09XXXXXXXXX)<input name="phone" required pattern="09[0-9]{9}" title="11 digits starting with 09" value="${esc(d.phone)}"></label><label>City<input name="city" required value="${esc(d.city)}"></label></div><label>Delivery address<textarea name="address" required minlength="8">${esc(d.address)}</textarea></label><h3>Payment method</h3><div class="pays">${PAY.map((p) => `<label class="pay"><input type="radio" name="pay" value="${p}" ${(d.pay || PAY[0]) === p ? 'checked' : ''} onchange="payInfo()"> ${p}</label>`).join('')}</div><div id="pinfo"></div><button class="btn full">Review order</button></form><aside class="panel"><h3>Order summary</h3>${it.map((i) => `<p class="kv"><span>${esc(i.name)} × ${i.qty}</span>${peso(i.price * i.qty)}</p>`).join('')}${sum(cartTotal())}</aside></div></section>`;
};
function payInfo() {
  if (!$('#pinfo')) return; const p = $('input[name=pay]:checked').value;
  $('#pinfo').innerHTML = p === PAY[0] ? '<p class="note">Pay in cash to the rider when your order arrives.</p>'
    : `<div class="note demo"><b>${p} (demo interface)</b><p>No real payment is processed on this site. Enter any sample reference number to continue.</p><input name="ref" required placeholder="Demo reference no." value="${esc(draft && draft.ref)}"></div>`;
}
function review(e) { e.preventDefault(); draft = Object.fromEntries(new FormData(e.target)); location.hash = '#/review'; }
V.review = () => {
  if (!draft || !cart.length) return V.checkout();
  return `<section class="wrap"><h2>Review your order</h2><div class="split"><div class="panel"><h3>Delivery</h3><p>${esc(draft.name)}<br>${esc(draft.email)}, ${esc(draft.phone)}<br>${esc(draft.address)}, ${esc(draft.city)}</p><h3>Payment</h3><p>${esc(draft.pay)}${draft.ref ? ' (demo ref ' + esc(draft.ref) + ')' : ''}</p><a href="#/checkout">Edit details</a></div><aside class="panel"><h3>Items</h3>${cartItems().map((i) => `<p class="kv"><span>${esc(i.name)} × ${i.qty}</span>${peso(i.price * i.qty)}</p>`).join('')}${sum(cartTotal())}<button class="btn full" onclick="place()">Confirm order</button></aside></div></section>`;
};
async function place() { // the database re-checks stock and prices, then returns the new Order ID
  const it = cartItems(), { pay, ref, ...c } = draft;
  const { data, error } = await sb.rpc('place_order', { p_customer: c, p_pay: pay, p_ref: ref || '', p_items: it.map((i) => ({ id: i.id, qty: i.qty })) });
  if (error) return toast(error.message, 1);
  cart = []; draft = null; save(); await refresh(); location.hash = '#/order/' + data; toast('Order placed');
}

/* ---------- 5. ORDER DISPLAY, TRACKING, INFO ---------- */
const trk = (o) => o.status === 'Cancelled' ? '<p class="bad">This order was cancelled.</p>' : `<ol class="steps">${STATUS.map((s, i) => `<li class="${i <= STATUS.indexOf(o.status) ? 'done' : ''}"><i>${i + 1}</i>${s}</li>`).join('')}</ol>`;
const orderBox = (o) => `<div class="panel"><div class="kv"><h3>Order ${o.id}</h3><span class="pill ${o.status}">${o.status}</span></div><small>${new Date(o.date).toLocaleString()}</small>${trk(o)}<h4>Items</h4>${o.items.map((i) => `<p class="kv"><span>${esc(i.name)} × ${i.qty}</span>${peso(i.price * i.qty)}</p>`).join('')}<p class="kv"><span>Delivery fee</span>${o.fee ? peso(o.fee) : 'Free'}</p><p class="kv tot"><span>Total</span>${peso(o.total)}</p><h4>Delivery details</h4><p>${esc(o.customer.name)}, ${esc(o.customer.phone)}<br>${esc(o.customer.address)}, ${esc(o.customer.city)}</p><h4>Payment</h4><p>${esc(o.pay)} ${o.pay === PAY[0] ? '(pay on arrival)' : '(demo only, nothing was charged)'}</p></div>`;
V.order = (id, o) => (o ? `<section class="wrap narrow"><h2>Thank you, your order is placed</h2><p>Save your Order ID: <b>${o.id}</b></p>${orderBox(o)}<p><a class="btn" href="#/track/${o.id}">Track this order</a></p></section>` : nf());
V.track = (id, o) => { id = id ? decodeURIComponent(id) : ''; return `<section class="wrap narrow"><h2>Track your order</h2><form class="bar" onsubmit="event.preventDefault();location.hash='#/track/'+encodeURIComponent($('#tid').value.trim().toUpperCase())"><input id="tid" required placeholder="Order ID, for example PS-A1B2C3D4" value="${esc(id)}"><button class="btn">Track</button></form>${id ? (o ? orderBox(o) : '<p class="empty">No order found with that ID. Check it and try again.</p>') : ''}</section>`; };

const INFO = {
  about: ['About us', '<p>PLATASTONE began as a small silver workshop in Quezon City. Today we design and curate rings, necklaces, earrings, bracelets, watches and bags with one rule: every piece should be comfortable enough to wear all day.</p><p>Our silver is hypoallergenic and every stone is hand-checked before it ships.</p>'],
  contact: ['Contact information', '<p>Email: hello@platastone.example<br>Phone: 0917 000 0000<br>Studio: 12 Silver Lane, Quezon City, Metro Manila<br>Hours: Mon to Sat, 9 a.m. to 6 p.m.</p><form onsubmit="event.preventDefault();toast(\'Message sent. We reply within 24 hours.\');this.reset()"><label>Your name<input required minlength="2"></label><label>Email<input type="email" required></label><label>Message<textarea required minlength="10"></textarea></label><button class="btn">Send message</button></form>'],
  customer: ['Customer information', '<p>We ask for your name, email, mobile number and delivery address only to process and deliver your order. Your details are saved in this browser for the demo and are never sold or shared.</p><p>Need a correction on a placed order? Contact us before it ships.</p>'],
  product: ['Product information', '<p>All items show their category, description, price and live stock count. Sizes and materials are listed in each description. Items marked Sold out are restocked monthly.</p><p>Care tip: store silver in a dry pouch and wipe with a soft cloth.</p>'],
  order: ['Order information', '<p>Each order receives a unique Order ID (for example PS-1001). Use it on the Track order page. Orders move through Pending, Confirmed, Processing, Shipped and Delivered. Pending orders can be cancelled by contacting us.</p>'],
  payment: ['Payment information', '<p>We accept Cash on Delivery, GCash, Maya, Credit/Debit Card and Bank Transfer.</p><p><b>Demo notice:</b> apart from Cash on Delivery, payment methods open a demo interface. No real payment is processed or stored.</p>'],
  delivery: ['Delivery information', '<p>Metro Manila: 2 to 3 business days. Other areas: 4 to 7 business days.</p><p>Delivery fee is ₱150, and free for orders of ₱3,000 and above.</p>']
};
V.info = (k) => { k = INFO[k] ? k : 'about'; return `<section class="wrap"><h2>Information</h2><div class="split info"><nav class="side panel">${Object.entries(INFO).map(([a, [t]]) => `<a class="${a === k ? 'on' : ''}" href="#/info/${a}">${t}</a>`).join('')}</nav><div class="panel"><h3>${INFO[k][0]}</h3>${INFO[k][1]}</div></div></section>`; };

/* ---------- 6. ADMIN ---------- */
const TABS = [['dashboard', 'Dashboard'], ['products', 'Products'], ['categories', 'Categories'], ['orders', 'Orders'], ['customers', 'Customers'], ['inventory', 'Inventory'], ['tracking', 'Order tracking'], ['reports', 'Reports']];
V.admin = (t) => { if (!ADM) { location.hash = '#/admin-login'; return ''; } t = A[t] ? t : 'dashboard'; return `<div class="adm"><aside class="side dark">${TABS.map(([k, l]) => `<a class="${k === t ? 'on' : ''}" href="#/admin/${k}">${l}</a>`).join('')}<a href="#/home">Back to store</a></aside><section><h2>${TABS.find((x) => x[0] === t)[1]}</h2>${A[t]()}</section></div>`; };

const live = () => O.filter((o) => o.status !== 'Cancelled');
const best = () => { const m = {}; live().forEach((o) => o.items.forEach((i) => { m[i.name] = (m[i.name] || 0) + i.qty; })); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
const byDay = () => { const m = {}; live().forEach((o) => { const d = o.date.slice(0, 10); m[d] = (m[d] || 0) + o.total; }); return Object.entries(m).sort().slice(-7); };
const byCat = () => { const m = {}; live().forEach((o) => o.items.forEach((i) => { const p = P.find((x) => x.id === i.id), c = p ? p.cat : 'Other'; m[c] = (m[c] || 0) + i.price * i.qty; })); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
const cards = () => `<div class="stats">${[['Total sales', peso(live().reduce((s, o) => s + o.total, 0))], ['Total orders', O.length], ['Total products', P.length], ['Pending orders', O.filter((o) => o.status === 'Pending').length], ['Delivered orders', O.filter((o) => o.status === 'Delivered').length]].map(([l, v]) => `<div class="stat"><small>${l}</small><b>${v}</b></div>`).join('')}</div>`;
const bars = (rows, f = (v) => v) => { const mx = Math.max(1, ...rows.map((r) => r[1])); return rows.length ? `<div class="bars">${rows.map(([l, v]) => `<div class="br"><span>${esc(l)}</span><i style="width:${v / mx * 100}%"></i><b>${f(v)}</b></div>`).join('')}</div>` : '<p class="empty">No sales yet.</p>'; };
const hist = (l) => tbl(['Order ID', 'Date', 'Customer', 'Payment', 'Total', 'Status'], l.map((o) => `<tr><td><b>${o.id}</b></td><td>${o.date.slice(0, 10)}</td><td>${esc(o.customer.name)}</td><td>${esc(o.pay)}</td><td>${peso(o.total)}</td><td><span class="pill ${o.status}">${o.status}</span></td></tr>`));

A.dashboard = () => `${cards()}<div class="two-c"><div class="panel"><h3>Sales, last 7 days</h3>${bars(byDay(), peso)}</div><div class="panel"><h3>Best sellers</h3>${bars(best().slice(0, 5), (v) => v + ' sold')}</div></div><h3>Recent orders</h3>${hist(O.slice(0, 5))}`;

/* Products (create, read, update, delete) */
const pFields = () => [{ k: 'name', l: 'Product name' }, { k: 'cat', l: 'Category', t: 'select', o: C }, { k: 'price', l: 'Price (₱)', t: 'number' }, { k: 'stock', l: 'Stock', t: 'number' }, { k: 'icon', l: 'Icon (an emoji)' }, { k: 'desc', l: 'Description', t: 'textarea' }];
function pEdit(id) {
  if (!C.length) return toast('Add a category first', 1);
  const p = P.find((x) => x.id === id), v = p || { name: '', cat: C[0], price: '', stock: '', icon: '💎', desc: '' };
  modal(p ? 'Edit product' : 'Add product', pFields(), v, (o) => {
    const row = { name: o.name, category: o.cat, price: +o.price, stock: Math.floor(+o.stock), icon: o.icon, description: o.desc };
    dbDo(p ? sb.from('products').update(row).eq('id', p.id) : sb.from('products').insert(row), 'Product saved');
  });
}
function pDel(id) { ask('Delete this product?', () => dbDo(sb.from('products').delete().eq('id', id), 'Product deleted')); }
A.products = () => `<p><button class="btn" onclick="pEdit(0)">Add product</button></p>` + tbl(['', 'Product', 'Category', 'Price', 'Stock', 'Actions'], P.map((p) => `<tr><td style="font-size:28px">${p.icon}</td><td><b>${esc(p.name)}</b></td><td>${esc(p.cat)}</td><td>${peso(p.price)}</td><td>${p.stock}</td><td class="act"><button class="btn sm ghost" onclick="pEdit(${p.id})">Edit</button> <button class="btn sm danger" onclick="pDel(${p.id})">Delete</button></td></tr>`));

/* Categories */
function cEdit(i) {
  const old = C[i];
  modal(old ? 'Rename category' : 'Add category', [{ k: 'n', l: 'Category name' }], { n: old || '' }, (o) => {
    const n = o.n.trim(); if (!n) return false;
    if (C.some((c) => c.toLowerCase() === n.toLowerCase() && c !== old)) { toast('That category already exists', 1); return false; }
    dbDo(old ? sb.from('categories').update({ name: n }).eq('name', old) : sb.from('categories').insert({ name: n }), 'Category saved');
  });
}
function cDel(i) { const c = C[i]; if (P.some((p) => p.cat === c)) return toast('Move or delete the products in "' + c + '" first', 1); ask('Delete category ' + c + '?', () => dbDo(sb.from('categories').delete().eq('name', c), 'Category deleted')); }
A.categories = () => `<p><button class="btn" onclick="cEdit(-1)">Add category</button></p>` + tbl(['Category', 'Products', 'Actions'], C.map((c, i) => `<tr><td><b>${esc(c)}</b></td><td>${P.filter((p) => p.cat === c).length}</td><td class="act"><button class="btn sm ghost" onclick="cEdit(${i})">Rename</button> <button class="btn sm danger" onclick="cDel(${i})">Delete</button></td></tr>`));

/* Orders */
const cFields = () => [{ k: 'name', l: 'Customer name' }, { k: 'email', l: 'Email', t: 'email' }, { k: 'phone', l: 'Mobile (09XXXXXXXXX)', p: '09[0-9]{9}', h: '11 digits starting with 09' }, { k: 'address', l: 'Address' }, { k: 'city', l: 'City' }];
const cOf = (o) => ({ name: o.name, email: o.email, phone: o.phone, address: o.address, city: o.city });
function setStatus(id, s) { const o = O.find((x) => x.id === id); if (!o || o.status === s) return; return dbDo(sb.rpc('set_order_status', { p_id: id, p_status: s }), 'Order ' + id + ' is now ' + s); }
function oView(id) { const d = document.createElement('div'); d.className = 'modal'; d.innerHTML = `<div class="box wide">${orderBox(O.find((o) => o.id === id))}<div class="row"><button class="btn" data-x>Close</button></div></div>`; d.onclick = (e) => { if (e.target === d || e.target.dataset.x !== undefined) d.remove(); }; document.body.append(d); }
function oNew() {
  const av = P.filter((p) => p.stock > 0); if (!av.length) return toast('No products in stock', 1);
  modal('New order', [...cFields(), { k: 'pid', l: 'Product', t: 'select', o: av.map((p) => ({ v: p.id, n: p.name + ' (' + p.stock + ' left)' })) }, { k: 'qty', l: 'Quantity', t: 'number' }, { k: 'pay', l: 'Payment', t: 'select', o: PAY }], { pay: PAY[0], qty: 1, pid: av[0].id }, (o) => {
    const p = P.find((x) => x.id == o.pid), q = Math.floor(+o.qty); if (q < 1 || q > p.stock) { toast('Quantity must be 1 to ' + p.stock, 1); return false; }
    dbDo(sb.rpc('place_order', { p_customer: cOf(o), p_pay: o.pay, p_ref: '', p_items: [{ id: p.id, qty: q }] }), 'Order created');
  }, 'Create order');
}
function oEdit(id) {
  const o = O.find((x) => x.id === id);
  modal('Edit order ' + id, [...cFields(), { k: 'pay', l: 'Payment', t: 'select', o: PAY }, { k: 'status', l: 'Status', t: 'select', o: [...STATUS, 'Cancelled'] }], { ...o.customer, pay: o.pay, status: o.status }, (n) => {
    (async () => {
      const r = await sb.from('orders').update({ customer_name: n.name, customer_email: n.email.toLowerCase(), phone: n.phone, address: n.address, city: n.city, pay: n.pay }).eq('id', id);
      if (r.error) return toast(r.error.message, 1);
      if (n.status !== o.status) await sb.rpc('set_order_status', { p_id: id, p_status: n.status });
      await refresh(); route(); toast('Order updated');
    })();
  });
}
function oDel(id) { ask('Delete order ' + id + '?', () => dbDo(sb.rpc('delete_order', { p_id: id }), 'Order deleted')); }
A.orders = () => `<p><button class="btn" onclick="oNew()">New order</button></p>` + tbl(['Order ID', 'Date', 'Customer', 'Total', 'Payment', 'Status', 'Actions'], O.map((o) => `<tr><td><b>${o.id}</b></td><td>${o.date.slice(0, 10)}</td><td>${esc(o.customer.name)}</td><td>${peso(o.total)}</td><td>${esc(o.pay)}</td><td><span class="pill ${o.status}">${o.status}</span></td><td class="act"><button class="btn sm ghost" onclick="oView('${o.id}')">View</button> <button class="btn sm ghost" onclick="oEdit('${o.id}')">Edit</button> ${['Cancelled', 'Delivered'].includes(o.status) ? '' : `<button class="btn sm ghost" onclick="setStatus('${o.id}','Cancelled')">Cancel</button> `}<button class="btn sm danger" onclick="oDel('${o.id}')">Delete</button></td></tr>`));

/* Customers */
function cuEdit(id) {
  const u = U.find((x) => x.id === id);
  modal(u ? 'Edit customer' : 'Add customer', cFields(), u || { name: '', email: '', phone: '', address: '', city: '' }, (o) => {
    const row = { name: o.name, email: o.email.toLowerCase(), phone: o.phone, address: o.address, city: o.city };
    dbDo(u ? sb.from('customers').update(row).eq('id', u.id) : sb.from('customers').insert(row), 'Customer saved');
  });
}
function cuDel(id) { ask('Delete this customer record? Past orders are kept.', () => dbDo(sb.from('customers').delete().eq('id', id), 'Customer deleted')); }
A.customers = () => `<p><button class="btn" onclick="cuEdit(0)">Add customer</button></p>` + tbl(['Name', 'Contact', 'Address', 'Orders', 'Spent', 'Actions'], U.map((u) => { const m = live().filter((o) => o.customer.email.toLowerCase() === u.email.toLowerCase()); return `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}<br><small>${esc(u.phone)}</small></td><td>${esc(u.address)}, ${esc(u.city)}</td><td>${m.length}</td><td>${peso(m.reduce((s, o) => s + o.total, 0))}</td><td class="act"><button class="btn sm ghost" onclick="cuEdit(${u.id})">Edit</button> <button class="btn sm danger" onclick="cuDel(${u.id})">Delete</button></td></tr>`; }));

/* Inventory */
async function inv(id, k, v) {
  v = +v; if (!(v >= 0)) return toast('Enter a valid number', 1); v = k === 'stock' ? Math.floor(v) : v;
  const { error } = await sb.from('products').update({ [k]: v }).eq('id', id); if (error) return toast(error.message, 1);
  P.find((p) => p.id === id)[k] = v; toast('Updated');
}
A.inventory = () => `<p class="note">Edit a price or stock value and press Tab or Enter to save. Stock of 5 or less is flagged as low.</p>` + tbl(['Product', 'Category', 'Price (₱)', 'Stock', 'Level'], P.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.cat)}</td><td><input type="number" min="0" step="any" value="${p.price}" onchange="inv(${p.id},'price',this.value)" aria-label="Price"></td><td><input type="number" min="0" value="${p.stock}" onchange="inv(${p.id},'stock',this.value)" aria-label="Stock"></td><td class="${p.stock === 0 ? 'bad' : p.stock <= 5 ? 'bad' : 'ok'}">${p.stock === 0 ? 'Out of stock' : p.stock <= 5 ? 'Low' : 'Healthy'}</td></tr>`));

/* Tracking management */
const nextS = (o) => (o.status === 'Cancelled' ? '' : STATUS[STATUS.indexOf(o.status) + 1] || '');
A.tracking = () => tbl(['Order', 'Customer', 'Progress', 'Update status'], O.map((o) => `<tr><td><b>${o.id}</b></td><td>${esc(o.customer.name)}</td><td>${trk(o)}</td><td class="act"><select onchange="setStatus('${o.id}',this.value)" aria-label="Status">${[...STATUS, 'Cancelled'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>${nextS(o) ? ` <button class="btn sm" onclick="setStatus('${o.id}','${nextS(o)}')">Move to ${nextS(o)}</button>` : ''}</td></tr>`));

/* Reports */
function csv() {
  const r = [['Order ID', 'Date', 'Customer', 'Payment', 'Status', 'Total'], ...O.map((o) => [o.id, o.date.slice(0, 10), o.customer.name, o.pay, o.status, o.total])];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.map((x) => x.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' })); a.download = 'platastone-orders.csv'; a.click();
}
A.reports = () => `${cards()}<p><button class="btn ghost" onclick="csv()">Download orders (CSV)</button></p><div class="two-c"><div class="panel"><h3>Sales by day</h3>${bars(byDay(), peso)}</div><div class="panel"><h3>Sales by category</h3>${bars(byCat(), peso)}</div></div><div class="panel"><h3>Best-selling products</h3>${bars(best().slice(0, 8), (v) => v + ' sold')}</div><h3>Order history</h3>${hist(O)}`;

/* ---------- LOGIN, REGISTER, MY ORDERS ---------- */
V.login = () => `<section class="wrap narrow"><h2 style="text-align:center">Welcome back</h2><p style="text-align:center"><small>Log in to your PLATASTONE account</small></p><div class="panel"><h3>Customer login</h3><form onsubmit="custLogin(event)"><label>Email address<input name="email" type="email" required></label><label>Password<input name="pass" type="password" required minlength="6"></label><button class="btn full">Log in</button></form><p style="text-align:center"><a href="#/register">Create an account</a><br>or <a href="#/home">continue as guest</a></p></div></section>`;
async function custLogin(e) {
  e.preventDefault(); const f = fd(e);
  const { data, error } = await sb.auth.signInWithPassword({ email: f.email, password: f.pass });
  if (error) return toast('Email or password is incorrect', 1);
  await applySession(data.session);
  if (ADM) { await sb.auth.signOut(); S = null; ADM = false; return toast('This is an admin account. Use the admin login.', 1); }
  await refresh(); location.hash = '#/account'; route(); toast('Welcome back');
}
/* Admin has its own page. Admin rights come from the database (public.admins + Row Level Security). */
V['admin-login'] = () => {
  if (ADM) { location.hash = '#/admin'; return ''; }
  return `<div class="alogin"><div class="box"><h3 style="letter-spacing:5px">PLATASTONE</h3><p><small>Administrator access</small></p><form onsubmit="admLogin(event)"><label>Admin email<input name="email" type="email" required autocomplete="username"></label><label>Password<input name="pass" type="password" required autocomplete="current-password"></label><button class="btn full">Sign in</button></form><a href="#/home">Back to store</a></div></div>`;
};
async function admLogin(e) {
  e.preventDefault(); const f = fd(e); if (Date.now() < lock) return toast('Too many attempts. Wait 30 seconds.', 1);
  const { data, error } = await sb.auth.signInWithPassword({ email: f.email, password: f.pass });
  if (!error) { await applySession(data.session); if (ADM) { fails = 0; await refresh(); location.hash = '#/admin'; route(); return toast('Welcome, admin'); } await sb.auth.signOut(); S = null; }
  if (++fails >= 5) { lock = Date.now() + 30000; fails = 0; }
  toast('Incorrect credentials, or this account is not an administrator', 1);
}
V.start = () => { location.hash = '#/login'; return ''; }; // old address, kept so saved links still work
V.register = () => `<section class="wrap narrow"><h2>Create your account</h2><form class="panel" onsubmit="register(event)"><label>Full name<input name="name" required minlength="3"></label><label>Email<input name="email" type="email" required></label><label>Password (6+ characters)<input name="pass" type="password" required minlength="6"></label><label>Confirm password<input name="pass2" type="password" required></label><button class="btn full">Create account</button><p><a href="#/login">Back to log in</a></p></form></section>`;
async function register(e) {
  e.preventDefault(); const f = fd(e); if (f.pass !== f.pass2) return toast('Passwords do not match', 1);
  const { data, error } = await sb.auth.signUp({ email: f.email, password: f.pass, options: { data: { name: f.name } } });
  if (error) return toast(error.message, 1);
  if (!data.session) { toast('Account created. Check your email to confirm it, then log in.'); location.hash = '#/login'; return; }
  await applySession(data.session); await refresh(); location.hash = '#/account'; route(); toast('Account created');
}
const UA = {}, UT = [['overview', 'Overview'], ['orders', 'My orders'], ['profile', 'My profile']];
const mine = () => O; // the database only returns this customer's own orders
V.account = (t) => {
  if (!S || S.role !== 'user') return V.login(); t = UA[t] ? t : 'overview';
  return `<div class="adm"><aside class="side dark">${UT.map(([k, l]) => `<a class="${k === t ? 'on' : ''}" href="#/account/${k}">${l}</a>`).join('')}<a href="#/shop">Continue shopping</a></aside><section><h2>${UT.find((x) => x[0] === t)[1]}</h2>${UA[t]()}</section></div>`;
};
UA.overview = () => {
  const m = mine(), ok = m.filter((o) => o.status !== 'Cancelled'), act = ok.filter((o) => o.status !== 'Delivered');
  return `<p>Welcome back, ${esc(S.name)}.</p><div class="stats">${[['Total orders', m.length], ['Total spent', peso(ok.reduce((s, o) => s + o.total, 0))], ['In progress', act.length], ['Delivered', ok.length - act.length]].map(([l, v]) => `<div class="stat"><small>${l}</small><b>${v}</b></div>`).join('')}</div>` +
    (m.length ? `<h3>Latest order</h3>${orderBox(m[0])}` : '<p class="empty">No orders yet. <a href="#/shop">Browse the shop</a></p>');
};
UA.orders = () => tbl(['Order ID', 'Date', 'Total', 'Payment', 'Status', 'Actions'], mine().map((o) => `<tr><td><b>${o.id}</b></td><td>${o.date.slice(0, 10)}</td><td>${peso(o.total)}</td><td>${esc(o.pay)}</td><td><span class="pill ${o.status}">${o.status}</span></td><td class="act"><button class="btn sm ghost" onclick="oView('${o.id}')">View</button> <a class="btn sm ghost" href="#/track/${o.id}">Track</a>${o.status === 'Pending' ? ` <button class="btn sm danger" onclick="ask('Cancel order ${o.id}?',()=>setStatus('${o.id}','Cancelled'))">Cancel</button>` : ''}</td></tr>`));
UA.profile = () => {
  const u = ME || {};
  return `<form class="panel" style="max-width:520px" onsubmit="saveProfile(event)"><label>Full name<input name="name" required minlength="3" value="${esc(S.name)}"></label><label>Email<input value="${esc(S.email)}" disabled></label><label>Mobile (09XXXXXXXXX)<input name="phone" required pattern="09[0-9]{9}" value="${esc(u.phone)}"></label><label>Address<input name="address" required minlength="8" value="${esc(u.address)}"></label><label>City<input name="city" required value="${esc(u.city)}"></label><button class="btn">Save profile</button></form>`;
};
async function saveProfile(e) {
  e.preventDefault(); const f = fd(e);
  const { error } = await sb.from('customers').update({ name: f.name, phone: f.phone, address: f.address, city: f.city }).eq('user_id', S.id);
  if (error) return toast(error.message, 1);
  await sb.auth.updateUser({ data: { name: f.name } }); S.name = f.name; await refresh(); route(); toast('Profile saved');
}
function navHtml() {
  const l = (h, t) => `<a href="#/${h}">${t}</a>`, c = l('cart', 'Cart <span class="badge" id="cnt">0</span>'), out = '<a href="#/login" onclick="logout();return false">Log out</a>';
  if (ADM) return l('admin', 'Dashboard') + l('home', 'View store') + '<a href="#/admin-login" onclick="adminLogout();return false">Admin log out</a>'; // admin sees only admin links
  return l('home', 'Store') + l('shop', 'Shop') + (S ? l('account', 'Dashboard') : '') + l('track', 'Track order') + l('info/about', 'About') + l('info/contact', 'Contact') + c + (S ? out : l('start', 'Log in'));
}

/* ---------- 7. ROUTER ---------- */
async function route() {
  const p = (() => { let q = (location.hash || '').replace(/^#!?\/?/, ''); if (!q && /\/admin\/?$/.test(location.pathname)) q = 'admin'; return q.replace(/^(admin\/login|adminlogin)$/, 'admin-login'); })(), [a, b] = p.split('/'), k = a || (ADM ? 'admin' : S ? 'account' : 'login');
  if (!V[k]) { location.hash = ADM ? '#/admin' : S ? '#/account' : '#/login'; return; } // unknown or old address: go to the right start page
  document.body.classList.toggle('bare', k === 'admin-login');
  document.body.classList.toggle('admin-area', k === 'admin');
  const ctx = (k === 'order' || k === 'track') && b ? await trackOrder(decodeURIComponent(b)) : null;
  $('#app').innerHTML = (V[k] || nf)(b, ctx);
  if (k === 'shop') filt();
  if (k === 'checkout') payInfo();
  $('#nav').innerHTML = navHtml();
  const cn = $('#cnt'); if (cn) cn.textContent = cart.reduce((s, c) => s + c.qty, 0);
  $('#nav').classList.remove('open');
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
$('#burger').onclick = () => $('#nav').classList.toggle('open');
boot();
