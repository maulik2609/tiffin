(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const config = window.MAITRI_CONFIG || {};
  const configured = !!(config.supabaseUrl && config.supabaseAnonKey && window.supabase);
  const db = configured ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey) : null;
  const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
  const indiaPhone = (value) => { const digits = String(value || '').replace(/\D/g, ''); if (digits.length === 10) return `+91${digits}`; if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`; return ''; };
  const statusLabel = (value) => ({pending:'Pending confirmation',confirmed:'Confirmed',preparing:'Being prepared',out_for_delivery:'Out for delivery',delivered:'Delivered',cancelled:'Cancelled'}[value] || value);
  const today = new Date();
  $('#todayDate').textContent = today.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#year').textContent = today.getFullYear();
  if (config.whatsappNumber) $('#whatsappLink').href = `https://wa.me/${config.whatsappNumber}?text=${encodeURIComponent("Hi Maitri Tiffin Service, I have a question about today's menu.")}`;

  $('#menuToggle').addEventListener('click', () => $('#nav').classList.toggle('open'));
  $$('#nav a').forEach(a => a.addEventListener('click', () => $('#nav').classList.remove('open')));
  const fallback = { title: 'A wholesome Gujarati meal', description: 'Freshly made seasonal sabzi, dal, soft rotis and rice — a comforting, balanced meal that feels like home.', items: ['Seasonal sabzi', 'Dal', 'Fresh rotis', 'Steamed rice', 'Homemade accompaniment'], image_url: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1000&q=85', half_price: 70, full_price: 100 };
  $('#setupNotice').classList.toggle('hidden', configured);
  let menu = { ...fallback }, settings = { unavailable_today: false, accepting_orders: true, lunch_open: true, lunch_start: '07:00', lunch_end: '10:30', dinner_open: true, dinner_start: '14:00', dinner_end: '18:30', daily_capacity: 40, used_capacity: 0 };
  const mealLabel = m => m === 'lunch' ? 'Lunch' : 'Dinner';
  const currentlyOpen = (meal) => {
    const isLunch = meal === 'lunch', open = isLunch ? settings.lunch_open : settings.dinner_open;
    const start = isLunch ? settings.lunch_start : settings.dinner_start, end = isLunch ? settings.lunch_end : settings.dinner_end;
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    return !!(settings.accepting_orders && !settings.unavailable_today && open && hm >= start && hm <= end && settings.used_capacity < settings.daily_capacity);
  };
  const render = () => {
    $('#menuTitle').textContent = menu.title || fallback.title;
    $('#menuDescription').textContent = menu.description || '';
    $('#menuImage').src = menu.image_url || fallback.image_url;
    $('#menuItems').innerHTML = (menu.items || []).map(x => `<span>${esc(x)}</span>`).join('');
    $$('.price-pair b').forEach((el, i) => el.textContent = money(i ? menu.full_price : menu.half_price));
    $('#unavailableBanner').classList.toggle('hidden', !settings.unavailable_today);
    $('#formUnavailable').classList.toggle('hidden', !settings.unavailable_today);
    ['lunch', 'dinner'].forEach(m => { const open = currentlyOpen(m); const el = $(`#${m}State`); el.textContent = open ? 'Taking orders' : 'Closed'; el.classList.toggle('closed', !open); });
  };
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  let localOrders = JSON.parse(localStorage.getItem('maitriOrders') || '[]');
  const syncPublic = async () => {
    if (!db) { render(); return; }
    const [m, s, c] = await Promise.all([db.from('daily_menus').select('*').eq('menu_date', new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Kolkata'})).maybeSingle(), db.from('service_settings').select('*').eq('id', 1).maybeSingle(), db.rpc('get_remaining_capacity')]);
    if (m.data) menu = m.data;
    if (s.data) settings = {...settings, ...s.data};
    if (c.data !== null && !c.error) settings.used_capacity = Math.max(0, Number(settings.daily_capacity || 0) - Number(c.data));
    render();
  };
  syncPublic();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPublic(); });
  setInterval(syncPublic, 60000);
  const getSelectedPrice = () => document.querySelector('[name=portion]:checked')?.value === 'full' ? Number(menu.full_price) : Number(menu.half_price);
  const updateTotal = () => { const q = Math.max(1, Number($('#quantity').value || 1)); $('#total').textContent = money(q * getSelectedPrice()); };
  $$('[name=portion], #quantity').forEach(el => el.addEventListener('input', updateTotal));
  $('#orderForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), meal = f.get('meal'), portion = f.get('portion'), quantity = Number(f.get('quantity'));
    const msg = $('#formMessage'); msg.className = 'form-message hidden';
    const fail = text => { msg.textContent = text; msg.className = 'form-message error'; };
    if (!configured) return fail('Online ordering is not connected yet. Please contact us on WhatsApp to place an order.');
    if (settings.unavailable_today) return fail('Tiffins are not available today. Please check back another day.');
    if (!currentlyOpen(meal)) return fail(`${mealLabel(meal)} registrations are closed right now. Please choose another open meal time.`);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return fail('Please choose a quantity from 1 to 10.');
    const phone = indiaPhone(f.get('phone'));
    if (!phone) return fail('Please enter a valid 10-digit Indian mobile number.');
    if (f.get('whatsapp_opt_in') !== 'on') return fail('Please agree to receive WhatsApp order updates.');
    if (!/(gotri|gotri road|gmers|gotri hospital)/i.test(f.get('area'))) return fail('We currently deliver within 2 km of Gotri / GMERS Hospital, Vadodara. Please enter an area in this delivery zone.');
    const btn = $('#submitBtn'); btn.disabled = true; btn.textContent = 'Placing your order…';
    const payload = { customer_name: f.get('name').trim(), phone, delivery_address: f.get('address').trim(), area: f.get('area').trim(), meal, portion, quantity };
    let { data, error } = await db.rpc('place_tiffin_order', { p_customer_name: payload.customer_name, p_phone: payload.phone, p_delivery_address: payload.delivery_address, p_area: payload.area, p_meal: payload.meal, p_portion: payload.portion, p_quantity: payload.quantity, p_whatsapp_opt_in: true });
    let legacyOrderMode = false;
    if (error) {
      const detail = `${error.code || ''} ${error.message || ''}`.toLowerCase();
      const oldRpcLikely = detail.includes('pgrst202') || detail.includes('p_whatsapp_opt_in') || (detail.includes('place_tiffin_order') && detail.includes('schema cache'));
      if (oldRpcLikely) {
        const legacy = await db.rpc('place_tiffin_order', { p_customer_name: payload.customer_name, p_phone: payload.phone, p_delivery_address: payload.delivery_address, p_area: payload.area, p_meal: payload.meal, p_portion: payload.portion, p_quantity: payload.quantity });
        data = legacy.data; error = legacy.error; legacyOrderMode = !legacy.error;
      }
    }
    btn.disabled = false; btn.innerHTML = 'Place my order <span>→</span>';
    if (error) {
      const detail = `${error.code || ''} ${error.message || ''}`;
      const low = detail.toLowerCase();
      return fail(error.message.includes('CAPACITY') ? 'Sorry, today’s order capacity has been reached.' : error.message.includes('CLOSED') ? 'Registrations for this meal are closed. Please try the other meal or contact us.' : error.message.includes('UNAVAILABLE') ? 'Tiffins are not available today.' : error.message.includes('OUTSIDE_SERVICE_AREA') ? 'We deliver only within 2 km of Gotri / GMERS Hospital.' : error.message.includes('MENU_NOT_SET') ? 'Today’s menu is not saved yet. Please contact us.' : error.message.includes('WHATSAPP_OPT_IN_REQUIRED') ? 'Please agree to WhatsApp updates to place this order.' : low.includes('pgrst202') || low.includes('place_tiffin_order') || low.includes('p_whatsapp_opt_in') ? 'Supabase order setup is out of date. Run notification-setup.sql in Supabase SQL Editor, then refresh this page.' : low.includes('permission denied') || low.includes('42501') ? 'Supabase is missing a database permission. Run the grants listed in the setup instructions.' : `Order was not saved: ${error.message}`);
    }
    const order = Array.isArray(data) ? data[0] : data;
    const price = (portion === 'full' ? Number(menu.full_price) : Number(menu.half_price)) * quantity;
    e.currentTarget.reset(); $('#quantity').value = 1; updateTotal();
    const status = order?.status || 'pending', id = order?.order_id || order?.id, tracking = order?.tracking_token || '';
    const shortCodeRaw = String(tracking || id || '').replace(/[^a-f0-9]/gi, '').slice(0,12).toUpperCase();
    const shortCode = shortCodeRaw.match(/.{1,4}/g)?.join('-') || '';
    $('#formMessage').className = 'form-message';
    $('#notificationNote').className = 'success-note hidden'; $('#notificationNote').textContent = '';
    const successDetails = `${mealLabel(meal)} · ${portion === 'half' ? 'Half' : 'Full'} tiffin × ${quantity} · <b>${money(price)}</b><br>Delivery at ${meal === 'lunch' ? '12:00 PM' : '8:00 PM'} · Status: <b>${esc(statusLabel(status))}</b><span>Your short order code</span><code id="successShortCode">${esc(shortCode)}</code><button type="button" id="copyOrderCode" class="copy-order-code">Copy code</button><small id="copyCodeNote" class="copy-code-note" aria-live="polite"></small>`;
    $('#successSummary').innerHTML = successDetails;
    $('#formMessage').innerHTML = `<b>✓ Order Successfully Placed!</b><br>Your order code is <b>${esc(shortCode)}</b>. Save it to track your order.`;
    const successDialog = $('#orderSuccessDialog');
    try {
      if (!successDialog.open) {
        if (typeof successDialog.showModal === 'function') successDialog.showModal();
        else window.alert(`✓ Order Successfully Placed!\n${mealLabel(meal)} · ${portion === 'half' ? 'Half' : 'Full'} tiffin × ${quantity} · ${money(price)}\nOrder code: ${shortCode}`);
      }
    } catch {
      window.alert(`✓ Order Successfully Placed!\n${mealLabel(meal)} · ${portion === 'half' ? 'Half' : 'Full'} tiffin × ${quantity} · ${money(price)}\nOrder code: ${shortCode}`);
    }
    $('#trackCode').value = shortCode;
    $('#trackPhone').value = payload.phone;
    $('#copyOrderCode').onclick = async () => { try { await navigator.clipboard.writeText(shortCode); $('#copyCodeNote').textContent = 'Copied'; } catch { $('#copyCodeNote').textContent = 'Select and copy the code above'; } };
    if (legacyOrderMode) {
      $('#notificationNote').textContent = 'Your order is saved. Run the Supabase tracking migration before using this code to check status.';
      $('#notificationNote').classList.remove('hidden');
    }
    if (tracking) {
      db.functions.invoke('notify-order', { body: { event: 'new_order', tracking_token: tracking } }).then(({error, data}) => {
        if (error || data?.error) {
          $('#notificationNote').textContent = 'Your order is saved. WhatsApp notification could not be confirmed, so please keep the tracking code above.';
          $('#notificationNote').classList.remove('hidden');
        }
      }).catch(() => {
        $('#notificationNote').textContent = 'Your order is saved. WhatsApp notification could not be confirmed, so please keep the tracking code above.';
        $('#notificationNote').classList.remove('hidden');
      });
    }
    syncPublic();
  });

  ['successClose','successDone'].forEach(id => $(`#${id}`).addEventListener('click', () => $('#orderSuccessDialog').close()));
  $('#successTrack').addEventListener('click', () => { $('#orderSuccessDialog').close(); $('#track').scrollIntoView({behavior:'smooth'}); });

  $('#trackForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const box = $('#trackResult'), token = $('#trackCode').value.trim().toLowerCase(), referencePhone = indiaPhone($('#trackPhone').value);
    box.className = 'form-message hidden';
    if (!configured) { box.textContent = 'Order tracking is not connected yet.'; box.className = 'form-message error'; return; }
    let result;
    if (/^(?:[a-f0-9]{32}|[a-f0-9]{48})$/.test(token)) {
      result = await db.rpc('get_order_status',{p_tracking_token:token});
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
      if (!referencePhone) { box.textContent = 'Enter the 10-digit phone number used for this order too.'; box.className = 'form-message error'; return; }
      result = await db.rpc('get_order_status_by_reference',{p_order_id:token,p_phone:referencePhone});
    } else if (/^[a-f0-9]{12}$/.test(token.replace(/-/g,''))) {
      if (!referencePhone) { box.textContent = 'Enter the 10-digit phone number used for this order too.'; box.className = 'form-message error'; return; }
      result = await db.rpc('get_order_status_by_code',{p_code:token.replace(/-/g,''),p_phone:referencePhone});
    } else { box.textContent = 'Enter the tracking code, or the full order reference and phone number.'; box.className = 'form-message error'; return; }
    const {data,error} = result;
    const order = Array.isArray(data) ? data[0] : data;
    if (error) {
      const detail = `${error.code || ''} ${error.message || ''}`.toLowerCase();
      box.textContent = detail.includes('pgrst202') || detail.includes('get_order_status_by_reference') || detail.includes('get_order_status_by_code') ? 'This tracking feature is not installed in Supabase yet. Run the latest notification-setup.sql, then refresh.' : detail.includes('permission denied') || detail.includes('42501') ? 'Supabase is missing permission for order tracking. Re-run the latest notification-setup.sql.' : `Tracking lookup failed: ${error.message}`;
      box.className = 'form-message error'; return;
    }
    if (!order) { box.textContent = 'Order reference and phone number do not match. Use the full reference and the exact phone number entered for that order.'; box.className = 'form-message error'; return; }
    box.innerHTML = `<b>Current status: ${esc(statusLabel(order.status))}</b><br>${mealLabel(order.meal)} · ${esc(order.portion)} tiffin × ${Number(order.quantity)} · ${money(order.total_price)}<br>Delivery target: ${order.meal === 'lunch' ? '12:00 PM' : '8:00 PM'}`;
    box.className = 'form-message';
  });

  const dlg = $('#adminDialog'); $('#adminOpen').onclick = () => { dlg.showModal(); checkSession(); };
  const errorText = (el, text) => { el.textContent = text; el.className = 'form-message error'; };
  async function checkSession() { if (!db) return; const {data} = await db.auth.getSession(); if (data.session) showPanel(); }
  const owner = async () => { if (!db) throw Error('Supabase is not configured. Add the project URL and public anon key to config.js.'); const {data:{session}} = await db.auth.getSession(); if (!session) throw Error('Please sign in first.'); return session; };
  $('#loginBtn').onclick = async e => { e.preventDefault(); const box = $('#loginError'); box.className = 'form-message hidden'; if (!db) return errorText(box, 'Add your Supabase project URL and anon key to config.js first.'); const {error} = await db.auth.signInWithPassword({email:$('#adminEmail').value, password:$('#adminPassword').value}); if (error) return errorText(box, error.message); await showPanel(); };
  $('#logoutBtn').onclick = async () => { await db.auth.signOut(); $('#adminPanel').classList.add('hidden'); $('#adminLogin').classList.remove('hidden'); };
  async function showPanel() { $('#adminLogin').classList.add('hidden'); $('#adminPanel').classList.remove('hidden'); await Promise.all([loadAdminData(),loadOrders()]); }
  async function loadAdminData() {
    const date = new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
    const [m,s,remaining] = await Promise.all([db.from('daily_menus').select('*').eq('menu_date',date).maybeSingle(),db.from('service_settings').select('*').eq('id',1).maybeSingle(),db.rpc('get_remaining_capacity')]);
    if (m.data) menu = m.data; if (s.data) settings = {...settings,...s.data};
    if (remaining.data !== null && !remaining.error) settings.used_capacity = Math.max(0,Number(settings.daily_capacity||0)-Number(remaining.data));
    $('#unavailableToggle').checked=!!settings.unavailable_today; $('#acceptToggle').checked=!!settings.accepting_orders;
    $('#editTitle').value=menu.title||'';$('#editDescription').value=menu.description||'';$('#editItems').value=(menu.items||[]).join('\n');$('#editImage').value=menu.image_url||'';$('#editHalf').value=menu.half_price||70;$('#editFull').value=menu.full_price||100;
    ['lunch','dinner'].forEach(x=>{$(`#${x}Open`).checked=!!settings[`${x}_open`];$(`#${x}Start`).value=settings[`${x}_start`]||'';$(`#${x}End`).value=settings[`${x}_end`]||'';});$('#capacity').value=settings.daily_capacity||40;
    $('#stats').innerHTML=`<div class="stat-card"><small>ORDERS TODAY</small><b>${settings.used_capacity||0}</b></div><div class="stat-card"><small>REMAINING CAPACITY</small><b>${Math.max(0,(settings.daily_capacity||0)-(settings.used_capacity||0))}</b></div><div class="stat-card"><small>DAILY CAPACITY</small><b>${settings.daily_capacity||0}</b></div>`;
    render();
  }
  async function saveRow(table, row, conflict, el) { const box=$(el); box.className='form-message hidden'; try { await owner(); const {error}=await db.from(table).upsert(row,{onConflict:conflict}); if(error) throw error; box.textContent='Saved successfully.';box.className='form-message'; await loadAdminData();syncPublic(); } catch(e) { errorText(box,e.message); } }
  $('#saveMenu').onclick=async()=>{const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});await saveRow('daily_menus',{menu_date:date,title:$('#editTitle').value.trim(),description:$('#editDescription').value.trim(),items:$('#editItems').value.split('\n').map(x=>x.trim()).filter(Boolean),image_url:$('#editImage').value.trim(),half_price:Number($('#editHalf').value),full_price:Number($('#editFull').value)},'menu_date','#menuSaved');};
  $('#saveToggles').onclick=async()=>await saveRow('service_settings',{id:1,unavailable_today:$('#unavailableToggle').checked,accepting_orders:$('#acceptToggle').checked},'id','#settingsSaved');
  $('#saveSettings').onclick=async()=>{let row={id:1,daily_capacity:Number($('#capacity').value)};['lunch','dinner'].forEach(x=>{row[`${x}_open`]=$(`#${x}Open`).checked;row[`${x}_start`]=$(`#${x}Start`).value;row[`${x}_end`]=$(`#${x}End`).value;});await saveRow('service_settings',row,'id','#settingsSaved');};
  async function loadOrders(){const box=$('#ordersList');box.textContent='Loading…';try{await owner();const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});const {data,error}=await db.from('orders').select('*').eq('order_date',date).order('created_at',{ascending:false});if(error)throw error;const records=data||[];if(!records.length){box.textContent='No orders yet today.';return;}box.innerHTML=records.map(o=>`<div class="order-row"><div><b>${esc(o.customer_name)} · ${mealLabel(o.meal)}</b><small>${esc(o.phone)} · ${esc(o.portion)} tiffin × ${o.quantity} · ${money(o.total_price)}<br>${esc(o.delivery_address)} · ${esc(o.area)}<br><span class="status-pill">${esc(statusLabel(o.status))}</span></small><small class="notify-feedback" aria-live="polite"></small></div><select data-order="${esc(o.id)}" aria-label="Update order status"><option value="pending" ${o.status==='pending'?'selected':''}>Pending</option><option value="confirmed" ${o.status==='confirmed'?'selected':''}>Confirmed</option><option value="preparing" ${o.status==='preparing'?'selected':''}>Preparing</option><option value="out_for_delivery" ${o.status==='out_for_delivery'?'selected':''}>Out for delivery</option><option value="delivered" ${o.status==='delivered'?'selected':''}>Delivered</option><option value="cancelled" ${o.status==='cancelled'?'selected':''}>Cancelled</option></select></div>`).join('');box.querySelectorAll('select').forEach(sel=>sel.onchange=async()=>{const row=sel.closest('.order-row'),feedback=row.querySelector('.notify-feedback'),pill=row.querySelector('.status-pill');sel.disabled=true;const {error}=await db.from('orders').update({status:sel.value}).eq('id',sel.dataset.order);sel.disabled=false;if(error){feedback.textContent='Could not save status. Please try again.';feedback.className='notify-feedback failed';return;}pill.textContent=statusLabel(sel.value);if(sel.value==='cancelled'&&!records.find(o=>o.id===sel.dataset.order)?.customer_whatsapp_opt_in){feedback.textContent='Status saved. Customer did not opt in to WhatsApp updates.';return;}let notifyFailed=false;try{const notice=await db.functions.invoke('notify-order',{body:{event:'status_update',order_id:sel.dataset.order}});notifyFailed=!!(notice.error||notice.data?.error);}catch{notifyFailed=true;}if(notifyFailed){feedback.textContent='Status saved, but WhatsApp notification failed. Check WhatsApp setup.';feedback.className='notify-feedback failed';}else{feedback.textContent='Status saved and WhatsApp update sent.';feedback.className='notify-feedback sent';}});}catch(e){box.textContent=e.message;}}
  $('#refreshOrders').onclick=loadOrders;
  $$('.admin-tabs button,.tab-jump').forEach(b=>b.onclick=()=>{const tab=b.dataset.tab;$$('.admin-tabs button').forEach(x=>x.classList.toggle('active',x.dataset.tab===tab));$$('.admin-tab').forEach(x=>x.classList.toggle('hidden',x.id!==tab));if(tab==='ordersView')loadOrders();});
})();
