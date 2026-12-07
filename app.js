(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const config = window.MAITRI_CONFIG || {};
  const configured = !!(config.supabaseUrl && config.supabaseAnonKey && window.supabase);
  const db = configured ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey) : null;
  const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
  const indiaPhone = (value) => { const digits = String(value || '').replace(/\D/g, ''); if (digits.length === 10) return `+91${digits}`; if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`; return ''; };
  const statusLabel = (value) => ({pending:'Pending confirmation',confirmed:'Confirmed',preparing:'Being prepared',out_for_delivery:'Out for delivery',delivered:'Delivered',cancelled:'Cancelled'}[value] || value);
  const monthlyReportExclusions = {'2026-12':['prince kumar chaudhari','maulik patel']};
  const today = new Date();
  const monthParts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit'}).formatToParts(today);
  $('#monthlyMonth').value = `${monthParts.find(x => x.type==='year').value}-${monthParts.find(x => x.type==='month').value}`;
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
    if (error) {
      const detail = `${error.code || ''} ${error.message || ''}`.toLowerCase();
      const oldRpcLikely = detail.includes('pgrst202') || detail.includes('p_whatsapp_opt_in') || (detail.includes('place_tiffin_order') && detail.includes('schema cache'));
      if (oldRpcLikely) {
        const legacy = await db.rpc('place_tiffin_order', { p_customer_name: payload.customer_name, p_phone: payload.phone, p_delivery_address: payload.delivery_address, p_area: payload.area, p_meal: payload.meal, p_portion: payload.portion, p_quantity: payload.quantity });
        data = legacy.data; error = legacy.error;
      }
    }
    btn.disabled = false; btn.innerHTML = 'Place my order <span>→</span>';
    if (error) {
      const detail = `${error.code || ''} ${error.message || ''}`;
      const low = detail.toLowerCase();
      return fail(error.message.includes('CAPACITY') ? 'Sorry, today’s order capacity has been reached.' : error.message.includes('CLOSED') ? 'Registrations for this meal are closed. Please try the other meal or contact us.' : error.message.includes('UNAVAILABLE') ? 'Tiffins are not available today.' : error.message.includes('OUTSIDE_SERVICE_AREA') ? 'We deliver only within 2 km of Gotri / GMERS Hospital.' : error.message.includes('MENU_NOT_SET') ? 'Today’s menu is not saved yet. Please contact us.' : error.message.includes('WHATSAPP_OPT_IN_REQUIRED') ? 'Please agree to WhatsApp updates to place this order.' : low.includes('pgrst202') || low.includes('place_tiffin_order') || low.includes('p_whatsapp_opt_in') ? 'Supabase order setup is out of date. Run notification-setup.sql in Supabase SQL Editor, then refresh this page.' : low.includes('permission denied') || low.includes('42501') ? 'Supabase is missing a database permission. Run the grants listed in the setup instructions.' : `Order was not saved: ${error.message}`);
    }
    const order = Array.isArray(data) ? data[0] : data;
    if (!order?.order_id && !order?.id) return fail('Supabase did not confirm the order was saved. Please check with Maitri before trying again.');
    window.alert('✅ ORDER SUCCESSFULLY PLACED');
    e.currentTarget.reset(); $('#quantity').value = 1; updateTotal();
    const tracking = order?.tracking_token || '';
    $('#formMessage').className = 'form-message hidden';
    if (tracking) {
      db.functions.invoke('notify-order', { body: { event: 'new_order', tracking_token: tracking } }).catch(() => {});
    }
    syncPublic();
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
    const [m,s,remaining,todayOrders] = await Promise.all([db.from('daily_menus').select('*').eq('menu_date',date).maybeSingle(),db.from('service_settings').select('*').eq('id',1).maybeSingle(),db.rpc('get_remaining_capacity'),db.from('orders').select('id,status,owner_archived').eq('order_date',date)]);
    if (m.data) menu = m.data; if (s.data) settings = {...settings,...s.data};
    if (remaining.data !== null && !remaining.error) settings.used_capacity = Math.max(0,Number(settings.daily_capacity||0)-Number(remaining.data));
    $('#unavailableToggle').checked=!!settings.unavailable_today; $('#acceptToggle').checked=!!settings.accepting_orders;
    $('#editTitle').value=menu.title||'';$('#editDescription').value=menu.description||'';$('#editItems').value=(menu.items||[]).join('\n');$('#editImage').value=menu.image_url||'';$('#editHalf').value=menu.half_price||70;$('#editFull').value=menu.full_price||100;
    ['lunch','dinner'].forEach(x=>{$(`#${x}Open`).checked=!!settings[`${x}_open`];$(`#${x}Start`).value=settings[`${x}_start`]||'';$(`#${x}End`).value=settings[`${x}_end`]||'';});$('#capacity').value=settings.daily_capacity||40;
    const activeOrderCount = todayOrders.error ? Number(settings.used_capacity||0) : (todayOrders.data||[]).filter(o => !o.owner_archived && o.status !== 'cancelled').length;
    $('#stats').innerHTML=`<div class="stat-card"><small>ORDERS TODAY</small><b>${activeOrderCount}</b></div><div class="stat-card"><small>REMAINING CAPACITY</small><b>${Math.max(0,(settings.daily_capacity||0)-(settings.used_capacity||0))}</b></div><div class="stat-card"><small>DAILY CAPACITY</small><b>${settings.daily_capacity||0}</b></div>`;
    render();
  }
  async function saveRow(table, row, conflict, el, successMessage='Saved successfully.') { const box=$(el); box.className='form-message hidden'; try { await owner(); const {error}=await db.from(table).upsert(row,{onConflict:conflict}); if(error) throw error; box.textContent=successMessage;box.className='form-message'; await loadAdminData();syncPublic(); } catch(e) { errorText(box,e.message); } }
  $('#saveMenu').onclick=async()=>{const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});await saveRow('daily_menus',{menu_date:date,title:$('#editTitle').value.trim(),description:$('#editDescription').value.trim(),items:$('#editItems').value.split('\n').map(x=>x.trim()).filter(Boolean),image_url:$('#editImage').value.trim(),half_price:Number($('#editHalf').value),full_price:Number($('#editFull').value)},'menu_date','#menuSaved');};
  $('#saveToggles').onclick=async()=>await saveRow('service_settings',{id:1,unavailable_today:$('#unavailableToggle').checked,accepting_orders:$('#acceptToggle').checked},'id','#availabilitySaved','Availability saved.');
  $('#saveSettings').onclick=async()=>{let row={id:1,daily_capacity:Number($('#capacity').value)};['lunch','dinner'].forEach(x=>{row[`${x}_open`]=$(`#${x}Open`).checked;row[`${x}_start`]=$(`#${x}Start`).value;row[`${x}_end`]=$(`#${x}End`).value;});await saveRow('service_settings',row,'id','#settingsSaved');};
  async function loadOrders() {
    const box = $('#ordersList'); box.textContent = 'Loading…';
    try {
      await owner();
      const date = new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Kolkata'});
      const {data, error} = await db.from('orders').select('*').eq('order_date', date).order('created_at', {ascending:false});
      if (error) throw error;
      const records = data || [];
      const activeRecords = records.filter(o => !o.owner_archived);
      if (!activeRecords.length) { box.textContent = records.length ? 'No active orders today.' : 'No orders yet today.'; return; }
      box.innerHTML = activeRecords.map(o => `<div class="order-row"><div><b>${esc(o.customer_name)} · ${mealLabel(o.meal)}</b><small>${esc(o.phone)} · ${esc(o.portion)} tiffin × ${o.quantity} · ${money(o.total_price)}<br>${esc(o.delivery_address)} · ${esc(o.area)}<br><span class="status-pill">${esc(statusLabel(o.status))}</span></small><small class="notify-feedback" aria-live="polite"></small></div><div class="order-controls"><select data-order="${esc(o.id)}" aria-label="Update order status"><option value="pending" ${o.status==='pending'?'selected':''}>Pending</option><option value="confirmed" ${o.status==='confirmed'?'selected':''}>Confirmed</option><option value="preparing" ${o.status==='preparing'?'selected':''}>Preparing</option><option value="out_for_delivery" ${o.status==='out_for_delivery'?'selected':''}>Out for delivery</option><option value="delivered" ${o.status==='delivered'?'selected':''}>Delivered</option><option value="cancelled" ${o.status==='cancelled'?'selected':''}>Cancelled</option></select><button class="order-archive-toggle" type="button" data-order="${esc(o.id)}" aria-label="Close ${esc(o.customer_name)}'s order" title="Close order">×</button></div></div>`).join('');
      box.querySelectorAll('.order-archive-toggle').forEach(btn => btn.onclick = async () => {
        const row = btn.closest('.order-row'), feedback = row.querySelector('.notify-feedback');
        btn.disabled = true;
        const {error: archiveError} = await db.from('orders').update({owner_archived:true}).eq('id', btn.dataset.order);
        if (archiveError) { btn.disabled = false; feedback.textContent = `Could not close order: ${archiveError.message}`; feedback.className = 'notify-feedback failed'; return; }
        await Promise.all([loadOrders(), loadAdminData()]);
      });
      box.querySelectorAll('select').forEach(sel => sel.onchange = async () => {
        const row = sel.closest('.order-row'), feedback = row.querySelector('.notify-feedback'), pill = row.querySelector('.status-pill');
        sel.disabled = true;
        const {error: updateError} = await db.from('orders').update({status:sel.value}).eq('id', sel.dataset.order);
        sel.disabled = false;
        if (updateError) { feedback.textContent = `Could not save status: ${updateError.message}`; feedback.className = 'notify-feedback failed'; return; }
        pill.textContent = statusLabel(sel.value);
        const previousStatus = records.find(o => o.id === sel.dataset.order)?.status;
        if (previousStatus === 'cancelled' || sel.value === 'cancelled') await loadAdminData();
        if (!records.find(o => o.id === sel.dataset.order)?.customer_whatsapp_opt_in) {
          feedback.textContent = 'Status saved. This customer has not opted in to WhatsApp updates.';
          feedback.className = 'notify-feedback';
          return;
        }
        try {
          const notice = await db.functions.invoke('notify-order', {body:{event:'status_update', order_id:sel.dataset.order}});
          const reason = notice.data?.details?.join('; ') || notice.data?.error || notice.error?.message;
          if (reason) {
            feedback.className = 'notify-feedback failed';
            feedback.replaceChildren(document.createTextNode(`Status saved, but WhatsApp failed: ${String(reason).slice(0,300)} `));
            const retry = document.createElement('button');
            retry.type = 'button'; retry.className = 'notify-retry'; retry.textContent = 'Retry WhatsApp';
            retry.onclick = async () => {
              retry.disabled = true; retry.textContent = 'Retrying…';
              try {
                const again = await db.functions.invoke('notify-order', {body:{event:'status_update', order_id:sel.dataset.order}});
                const retryReason = again.data?.details?.join('; ') || again.data?.error || again.error?.message;
                if (retryReason) throw new Error(retryReason);
                feedback.textContent = 'Status saved and WhatsApp update sent.'; feedback.className = 'notify-feedback sent';
              } catch (retryError) {
                const retryMessage = retryError?.name === 'FunctionsFetchError' || String(retryError?.message || '').includes('Failed to send a request to the Edge Function')
                  ? 'Supabase cannot reach notify-order. Deploy the function to the same Supabase project used by this website, then refresh.'
                  : String(retryError?.message || retryError);
                feedback.className = 'notify-feedback failed';
                feedback.replaceChildren(document.createTextNode(`WhatsApp retry failed: ${retryMessage.slice(0,300)} `));
                retry.disabled = false; retry.textContent = 'Retry WhatsApp'; feedback.append(retry);
              }
            };
            feedback.append(retry);
          }
          else { feedback.textContent = 'Status saved and WhatsApp update sent.'; feedback.className = 'notify-feedback sent'; }
        } catch (err) {
          const message = err?.name === 'FunctionsFetchError' || String(err?.message || '').includes('Failed to send a request to the Edge Function')
            ? 'Supabase cannot reach notify-order. Deploy the function to the same Supabase project used by this website, then refresh.'
            : String(err?.message || err);
          feedback.textContent = `Status saved, but WhatsApp failed: ${message.slice(0,300)}`;
          feedback.className = 'notify-feedback failed';
        }
      });
    } catch (err) { box.textContent = err.message; }
  }
  async function loadMonthlyTiffins() {
    const list = $('#monthlyTiffinList'), summary = $('#monthlyTiffinSummary');
    list.textContent = 'Loading monthly totals…'; summary.replaceChildren();
    try {
      await owner();
      const selectedMonth = $('#monthlyMonth').value;
      if (!/^\d{4}-\d{2}$/.test(selectedMonth)) throw new Error('Choose a valid month.');
      const excludedNames = new Set(monthlyReportExclusions[selectedMonth] || []);
      const [year, month] = selectedMonth.split('-').map(Number);
      const startDate = `${selectedMonth}-01`;
      const endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0,10);
      const orders = [];
      for (let offset=0; ; offset+=500) {
        const {data, error} = await db.from('orders').select('customer_name,phone,portion,quantity,status,created_at').gte('order_date',startDate).lt('order_date',endDate).neq('status','cancelled').order('created_at',{ascending:true}).range(offset,offset+499);
        if (error) throw error;
        orders.push(...(data||[]));
        if (!data || data.length < 500) break;
      }
      const customers = new Map();
      for (const order of orders) {
        const normalizedName = String(order.customer_name||'').trim().replace(/\s+/g,' ').toLowerCase();
        if (excludedNames.has(normalizedName)) continue;
        const digits = String(order.phone||'').replace(/\D/g,'');
        const phoneKey = digits.length===12 && digits.startsWith('91') ? digits.slice(2) : digits;
        const key = phoneKey || String(order.customer_name||'').trim().toLowerCase();
        if (!customers.has(key)) customers.set(key,{name:order.customer_name||'Customer',phone:order.phone||'',total:0,half:0,full:0,orderCount:0});
        const customer = customers.get(key), quantity = Number(order.quantity||0);
        customer.total += quantity; customer.orderCount += 1;
        if (order.portion==='half') customer.half += quantity;
        if (order.portion==='full') customer.full += quantity;
      }
      const rows = [...customers.values()].sort((a,b)=>b.total-a.total || a.name.localeCompare(b.name));
      const grandTotal = rows.reduce((sum,customer)=>sum+customer.total,0);
      const monthLabel = new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(`${selectedMonth}-01T12:00:00+05:30`));
      summary.innerHTML = `<div class="stats-grid monthly-tiffin-stats"><div class="stat-card"><small>TIFFINS IN ${esc(monthLabel.toUpperCase())}</small><b>${grandTotal}</b></div><div class="stat-card"><small>CUSTOMERS</small><b>${rows.length}</b></div></div>${excludedNames.size?`<p class="monthly-exclusion-note">This month’s tally excludes Prince Kumar Chaudhari and Maulik Patel, as requested.</p>`:''}`;
      if (!rows.length) { list.textContent = 'No non-cancelled tiffins found for this month.'; return; }
      list.innerHTML = rows.map(customer=>`<div class="monthly-tiffin-row"><div><b>${esc(customer.name)}</b><small>${esc(customer.phone)} · ${customer.orderCount} ${customer.orderCount===1?'order':'orders'}</small></div><div class="monthly-tiffin-total"><b>${customer.total} ${customer.total===1?'tiffin':'tiffins'}</b><small>Half ${customer.half} · Full ${customer.full}</small></div></div>`).join('');
    } catch (err) { list.textContent = err.message || 'Could not load monthly tiffins.'; }
  }
  $('#monthlyMonth').onchange=loadMonthlyTiffins;
  $('#refreshMonthlyTiffins').onclick=loadMonthlyTiffins;
  $('#refreshOrders').onclick=loadOrders;
  $$('.admin-tabs button,.tab-jump').forEach(b=>b.onclick=()=>{const tab=b.dataset.tab;$$('.admin-tabs button').forEach(x=>x.classList.toggle('active',x.dataset.tab===tab));$$('.admin-tab').forEach(x=>x.classList.toggle('hidden',x.id!==tab));if(tab==='ordersView')loadOrders();if(tab==='monthlyView')loadMonthlyTiffins();});
})();
