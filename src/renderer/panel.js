/* Main window: history, connection QR, devices, settings. */
(function () {
  const { icon, kindIcon, fmtBytes, kindOfName, esc, timeAgo, URL_RE, LANG_NAMES } = window.SF;
  const sf = window.sf;
  const $ = (id) => document.getElementById(id);

  let state = null;
  let history = [];
  let transfers = [];
  let filter = 'all';
  let tab = new URLSearchParams(location.search).get('tab') || 'history';

  const NAV = {
    history: ['history', 'Lịch sử'],
    connect: ['qr', 'Kết nối'],
    devices: ['phone', 'Thiết bị'],
    settings: ['settings', 'Cài đặt'],
  };

  // ---------- static decoration ----------
  document.querySelectorAll('.nav').forEach((b) => {
    const [ic, label] = NAV[b.dataset.tab];
    b.innerHTML = `${icon(ic, 18)}<span>${label}</span>`;
  });
  $('pickBtn').innerHTML = `${icon('plus', 16)}Gửi file`;
  $('folderBtn').innerHTML = icon('folder', 17);
  $('clearBtn').innerHTML = icon('trash', 17);
  $('textBtn').innerHTML = `${icon('send', 15)}Gửi`;
  $('rotateBtn').innerHTML = `${icon('refresh', 15)}Tạo mã mới`;
  $('dropIcon').innerHTML = icon('up', 34);
  $('pcSelfIcon').innerHTML = icon('pc', 18);
  $('pcManual').innerHTML = `${icon('link', 15)}Nhập địa chỉ`;

  function flash(msg) {
    const el = document.createElement('div');
    el.className = 'toast-msg';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  // ---------- tabs ----------
  function showTab(name) {
    const toAi = name === 'settings-ai'; // from the AI tab of the island
    if (toAi) name = 'settings';
    if (!NAV[name]) name = 'history';
    tab = name;
    document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === `tab-${name}`));
    if (name === 'settings') loadAi();
    if (name === 'connect') showConnect();
    if (toAi) requestAnimationFrame(() => $('aiSet').scrollIntoView({ block: 'start' }));
  }
  document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  sf.on('panel:tab', showTab);

  // ---------- targets ----------
  function online() { return state ? state.devices.filter((d) => d.online) : []; }

  function selectedTargets() {
    const v = $('target').value;
    if (!v || v === 'all') return online().map((d) => d.id);
    return [v];
  }

  function renderTargets() {
    const sel = $('target');
    const prev = sel.value;
    const on = online();
    const opts = [];
    if (!on.length) opts.push('<option value="all">Chưa có thiết bị</option>');
    else {
      if (on.length > 1) opts.push('<option value="all">Tất cả thiết bị</option>');
      on.forEach((d) => opts.push(`<option value="${esc(d.id)}">${esc(d.name)}</option>`));
    }
    sel.innerHTML = opts.join('');
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    sel.disabled = !on.length;
    $('pickBtn').disabled = !on.length;
    $('textBtn').disabled = !on.length;
  }

  async function sendPaths(paths) {
    if (!paths.length) return;
    if (!online().length) { flash('Chưa có thiết bị nào kết nối, hãy mở tab Kết nối để thêm'); return; }
    await sf.invoke('send:files', paths, selectedTargets());
  }

  $('pickBtn').addEventListener('click', async () => sendPaths(await sf.invoke('files:pick')));
  $('folderBtn').addEventListener('click', () => sf.invoke('folder:open'));
  $('clearBtn').addEventListener('click', () => {
    if (history.length && window.confirm('Xoá toàn bộ lịch sử? (File trên máy vẫn được giữ nguyên)')) sf.invoke('history:clear');
  });
  $('composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('textInput').value;
    if (!text.trim()) return;
    const r = await sf.invoke('send:text', text, selectedTargets());
    if (r && r.sent) { $('textInput').value = ''; flash('Đã gửi văn bản'); }
  });
  $('filter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    filter = b.dataset.f;
    $('filter').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderHistory();
  });

  // ---------- history ----------
  function previewHtml(h) {
    if (h.kind === 'text') return `<div class="textbody">${esc(h.text)}</div>`;
    const kind = kindOfName(h.name);
    if (h.fileUrl && kind === 'image') return `<img loading="lazy" src="${esc(h.fileUrl)}" alt="">`;
    if (h.fileUrl && kind === 'video') return `<video src="${esc(h.fileUrl)}#t=0.5" muted preload="metadata"></video><div class="play">${icon('video', 18)}</div>`;
    const ext = (h.name.split('.').pop() || '').slice(0, 6).toUpperCase();
    return `${icon(kindIcon(kind), 38)}${ext ? `<div class="ext">${esc(ext)}</div>` : ''}`;
  }

  const isPc = (id) => !!state && state.devices.some((d) => d.id === id && d.kind === 'pc');

  function cardHtml(h) {
    const isText = h.kind === 'text';
    const missing = !isText && !h.exists;
    const title = isText ? (URL_RE.test(h.text.trim()) ? 'Liên kết' : 'Văn bản') : h.name;
    const meta = [isText ? '' : fmtBytes(h.size), h.deviceName, timeAgo(h.time)].filter(Boolean).join(' · ');
    let tag = '';
    if (missing) tag = '<span class="tag gone">File đã bị xoá/di chuyển</span>';
    else if (h.direction === 'out' && h.status === 'waiting') tag = `<span class="tag">${isPc(h.deviceId) ? 'Đang chờ gửi' : 'Chờ điện thoại tải về'}</span>`;
    else if (h.status === 'error') tag = '<span class="tag gone">Chưa gửi được</span>';
    const acts = isText
      ? `<button data-act="copy" title="Sao chép">${icon('copy', 15)}</button>${URL_RE.test(h.text.trim()) ? `<button data-act="url" title="Mở link">${icon('open', 15)}</button>` : ''}`
      : (missing ? '' : `<button data-act="open" title="Mở">${icon('open', 15)}</button><button data-act="show" title="Mở thư mục">${icon('folder', 15)}</button>`);
    const canDrag = !isText && !missing;
    return `<div class="card${missing ? ' missing' : ''}" data-id="${esc(h.id)}"${canDrag ? ' draggable="true"' : ''}>
      <div class="preview" data-act="${isText ? '' : 'open'}"${canDrag ? ' title="Bấm để mở · Kéo ra ngoài để lấy file"' : ''}>${previewHtml(h)}</div>
      <div class="dir ${h.direction}" title="${h.direction === 'in' ? 'Đã nhận' : 'Đã gửi'}">${icon(h.direction === 'in' ? 'down' : 'up', 14)}</div>
      <div class="acts">${acts}<button data-act="remove" title="Xoá khỏi lịch sử">${icon('x', 15)}</button></div>
      <div class="info"><div class="name" title="${esc(title)}">${esc(title)}</div><div class="sub">${esc(meta)}</div>${tag}</div>
    </div>`;
  }

  function renderHistory() {
    const list = history.filter((h) => {
      if (filter === 'text') return h.kind === 'text';
      if (filter === 'in' || filter === 'out') return h.direction === filter && h.kind === 'file';
      return true;
    }).slice(0, 300);
    $('grid').innerHTML = list.map(cardHtml).join('');
    const empty = $('empty');
    empty.hidden = list.length > 0;
    if (!list.length) {
      empty.innerHTML = history.length
        ? `<div class="big">${icon('history', 28)}</div><b>Không có mục nào</b>Thử bộ lọc khác.`
        : `<div class="big">${icon('up', 28)}</div><b>Chưa có gì ở đây</b>Kéo file vào cửa sổ này hoặc vào “đảo” ở mép trên màn hình để gửi sang điện thoại hay máy tính khác.`;
    }
  }

  $('grid').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    const card = e.target.closest('.card');
    if (!el || !card || !el.dataset.act) return;
    const h = history.find((x) => x.id === card.dataset.id);
    if (!h) return;
    const act = el.dataset.act;
    if (act === 'open' && h.exists) sf.invoke('file:open', h.path);
    else if (act === 'show') sf.invoke('file:show', h.path);
    else if (act === 'copy') { await sf.invoke('clipboard:write', h.text); flash('Đã sao chép'); }
    else if (act === 'url') sf.invoke('open:url', h.text.trim());
    else if (act === 'remove') sf.invoke('history:remove', h.id);
  });

  // Dragging a file card out of the window drops the file itself into Explorer, a browser, a chat…
  // Windows runs the drag from the main process; the call returns when it is over.
  let draggingOut = false;
  const draggedFile = (e) => {
    const card = e.target.closest && e.target.closest('.card[draggable]');
    return card && history.find((x) => x.id === card.dataset.id);
  };
  $('grid').addEventListener('mousedown', (e) => {
    const h = e.button === 0 && draggedFile(e);
    if (h) sf.invoke('file:drag-ready', h.path);
  });
  $('grid').addEventListener('dragstart', async (e) => {
    const h = draggedFile(e);
    if (!h) return; // selected text: the normal drag
    e.preventDefault();
    if (draggingOut) return;
    draggingOut = true;
    const ok = await sf.invoke('file:drag', h.path).catch(() => false);
    draggingOut = false;
    if (!ok) flash('Không tìm thấy file này nữa');
  });

  // ---------- live transfers ----------
  function renderLive() {
    $('live').innerHTML = transfers.map((t) => {
      const pct = t.size ? Math.min(100, (t.bytes / t.size) * 100) : 0;
      return `<div class="live-row">${icon(t.direction === 'in' ? 'down' : 'up', 18)}
        <div class="meta"><div class="name">${esc(t.name)}</div>
        <div class="sub">${t.direction === 'in' ? 'Nhận từ' : 'Gửi tới'} ${esc(t.deviceName)} · ${fmtBytes(t.bytes)} / ${fmtBytes(t.size)} · ${fmtBytes(t.speed)}/s</div>
        <div class="track"><i style="width:${pct}%"></i></div></div><div class="pct">${Math.round(pct)}%</div></div>`;
    }).join('');
  }

  // ---------- connect / devices / settings ----------
  function renderState() {
    if (!state) return;
    const on = online();
    const pend = state.pending.length;
    const devNav = document.querySelector('.nav[data-tab="devices"]');
    devNav.innerHTML = `${icon('phone', 18)}<span>Thiết bị</span>${pend ? `<span class="count">${pend}</span>` : ''}`;
    $('sideStatus').innerHTML = `<b><i class="${on.length ? 'on' : ''}"></i>${on.length ? `${on.length} thiết bị đang kết nối` : 'Chưa có thiết bị'}</b>${esc(state.pcName)} · ${esc(state.ip)}`;

    $('bigQr').src = state.qr;
    patchOtp();
    $('urlText').textContent = state.url.replace(/\?t=.*/, '');
    const ipField = $('ipField');
    ipField.hidden = state.ips.length < 2;
    const ipSel = $('ipSelect');
    ipSel.innerHTML = state.ips.map((a) => `<option value="${esc(a.address)}">${esc(a.address)} — ${esc(a.iface)}</option>`).join('');
    ipSel.value = state.ip;

    $('pendingList').innerHTML = pend
      ? state.pending.map((p) => `<div class="item ask"><div class="av">${icon('phone', 18)}</div>
          <div class="meta"><b>${esc(p.name)}</b><small>Địa chỉ ${esc(p.ip)} · ${timeAgo(p.time)}</small></div>
          <button class="btn" data-deny="${esc(p.id)}">Từ chối</button><button class="btn ok" data-allow="${esc(p.id)}">Cho phép</button></div>`).join('')
      : '<div class="muted-note">Không có yêu cầu nào.</div>';

    $('deviceList').innerHTML = state.devices.length
      ? state.devices.slice().sort((a, b) => b.online - a.online || b.lastSeen - a.lastSeen).map((d) => `<div class="item">
          <div class="av">${icon(d.kind === 'pc' ? 'pc' : 'phone', 18)}<i class="${d.online ? 'on' : ''}"></i></div>
          <div class="meta"><b>${esc(d.name)}</b><small>${d.online ? 'Đang kết nối' : `Lần cuối ${timeAgo(d.lastSeen)}`}</small></div>
          <button class="btn danger" data-remove="${esc(d.id)}">Gỡ ghép nối</button></div>`).join('')
      : '<div class="muted-note">Chưa có thiết bị nào. Mở tab Kết nối để thêm điện thoại hoặc máy tính.</div>';

    const s = state.settings;
    if (document.activeElement !== $('pcName')) $('pcName').value = s.pcName;
    $('saveDir').textContent = s.saveDir;
    $('islandToggle').checked = !state.islandHidden;
    $('mediaToggle').checked = s.showMedia;
    $('miniToggle').checked = state.islandMinimized;
    $('fsToggle').checked = s.autoHideFullscreen;
    $('loginToggle').checked = s.openAtLogin;
    $('loginToggle').disabled = !s.packaged;
    $('loginNote').textContent = s.packaged
      ? 'Chạy ẩn dưới khay hệ thống khi mở máy'
      : 'Chỉ dùng được ở bản đã đóng gói (.exe)';

    renderPcs();
    renderTranslate();
    renderTargets();
  }

  // ---------- which AI answers ----------
  // A key is typed here once and sent to main, which checks and keeps it; it never comes back.
  let ai = null; // as from ai:state
  let aiView = null; // the one looked at: '' = this PC, or a service
  let aiNote = '';
  let aiBusy = false;
  let aiWelcome = false; // shown once, after the first sign-in with ChatGPT
  const aiLists = {}; // models by service, once asked for

  async function loadAi() {
    const info = await sf.invoke('ai:state').catch(() => null);
    if (!info) return;
    ai = info;
    if (aiView === null) aiView = ai.provider;
    renderAi();
  }
  sf.on('ai:changed', loadAi);

  const COST = {
    gemini: 'Thường có mức dùng miễn phí; ở mức đó Google có thể dùng nội dung để cải thiện sản phẩm.',
    openai: 'OpenAI tính tiền theo lượng dùng, tách khỏi gói ChatGPT. Nếu có gói ChatGPT, hãy dùng mục ChatGPT.',
    claude: 'Anthropic tính tiền theo lượng dùng, tách khỏi gói Claude Pro hay Max.',
  };

  function aiLocalBody() {
    const text = {
      off: 'Ollama đang tắt. Mở tab Hỏi AI trên đảo rồi bấm Bật Ollama.',
      missing: 'Chưa có Ollama. Cài Ollama (miễn phí) để chạy AI ngay trên máy này.',
      empty: 'Ollama chưa có model nào. Mở Terminal và chạy: ollama pull qwen3.5:9b',
    }[ai.status];
    if (text) return `<small>${text}</small>${ai.status === 'missing' ? '<small><a data-url="https://ollama.com/download">Mở trang tải Ollama</a></small>' : ''}`;
    const used = (ai.models.find((m) => m.name === ai.model) || ai.models[0]).name;
    return `<div class="trform"><select id="aiModel" aria-label="Model trên máy này">${ai.models.map((m) => `<option${m.name === used ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <small>Miễn phí, câu hỏi không rời khỏi máy này.</small>`;
  }

  const USAGE = 'https://chatgpt.com/settings/usage';
  function aiLoginBody(c) {
    if (aiBusy) return '<small>Đang chờ bạn đăng nhập trong trình duyệt…</small><div class="row-btns"><button class="btn" id="aiLoginStop">Huỷ</button></div>';
    if (!c.ready) {
      return `<small>Dùng gói ChatGPT của bạn (Go, Plus hoặc Pro) ngay trên đảo, không cần API key và không phải mua thêm credit.</small>
        <div class="row-btns"><button class="btn white" id="aiLogin">Tiếp tục với ChatGPT</button>${c.account ? '<button class="btn" id="aiLoginOther">Dùng tài khoản khác</button>' : ''}</div>
        <small>${c.account ? `Lần trước: ${esc(c.account)}. ` : ''}Bạn đăng nhập trên trang của OpenAI, Pisland không thấy mật khẩu. Phiên đăng nhập được Windows mã hoá và chỉ lưu trên máy này.</small>`;
    }
    const list = aiLists.chatgpt || [{ id: c.model, name: c.name || c.model }];
    return `${aiWelcome ? `<div class="aiwelcome"><b>Bạn đang dùng gói ChatGPT của mình</b><small>Câu hỏi trong tab Hỏi AI được tính vào hạn mức gói của bạn. Bạn quản lý hạn mức cho Pisland trong cài đặt ChatGPT.</small><button class="btn" id="aiWelcomeOk">Đã hiểu</button></div>` : ''}
      <div class="trform"><select id="aiModel" aria-label="Model của ChatGPT">${list.map((m) => `<option value="${esc(m.id)}"${m.id === c.model ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select><button class="btn danger" id="aiLogout">Đăng xuất</button></div>
      <small>Đang dùng gói ChatGPT${c.account ? ` của ${esc(c.account)}` : ''}. <a data-url="${USAGE}">Quản lý hạn mức</a><br>Câu hỏi, ảnh và hội thoại được gửi tới OpenAI để trả lời.</small>`;
  }

  function aiCloudBody(c) {
    if (c.login) return aiLoginBody(c);
    if (!c.ready) {
      return `<small>1. <a data-url="${esc(c.keyUrl)}">Mở trang lấy API key của ${esc(c.company)}</a>, đăng nhập và tạo key.<br>2. Dán key vào đây.</small>
        <form class="trform" id="aiKeyForm"><input type="password" id="aiKey" placeholder="API key của ${esc(c.label)}" aria-label="API key của ${esc(c.label)}" autocomplete="off" spellcheck="false"${aiBusy ? ' disabled' : ''}><button class="btn primary"${aiBusy ? ' disabled' : ''}>${aiBusy ? 'Đang kiểm tra…' : 'Kết nối'}</button></form>
        <small>Key được Windows mã hoá và chỉ lưu trên máy này. ${COST[c.provider]}</small>`;
    }
    const list = aiLists[c.provider] || [{ id: c.model, name: c.name || c.model }];
    return `<div class="trform"><select id="aiModel" aria-label="Model của ${esc(c.label)}">${list.map((m) => `<option value="${esc(m.id)}"${m.id === c.model ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select><button class="btn danger" id="aiForget">Xoá key</button></div>
      <small>Câu hỏi, ảnh và hội thoại được gửi tới ${esc(c.company)} để trả lời. ${COST[c.provider]}</small>`;
  }

  function renderAi() {
    const c = ai.cloud.find((x) => x.provider === aiView);
    $('aiTabs').innerHTML = [{ provider: '', label: 'Trên máy' }, ...ai.cloud].map((x) => `<button data-ai="${x.provider}" class="${x.provider === aiView ? 'view' : ''}" title="${x.provider === ai.provider ? 'Đang dùng' : ''}">${x.provider === ai.provider ? '<i></i>' : ''}${esc(x.label)}</button>`).join('');
    const typed = $('aiKey') ? $('aiKey').value : ''; // kept while a wrong key is corrected
    const had = document.activeElement === $('aiKey') && !!$('aiKey');
    $('aiBody').innerHTML = (c ? aiCloudBody(c) : aiLocalBody()) + (aiNote ? `<small class="bad">${esc(aiNote)}</small>` : '');
    if ($('aiKey')) { $('aiKey').value = typed; if (had) $('aiKey').focus(); }
    if (c && c.ready && !aiLists[c.provider]) {
      aiLists[c.provider] = [{ id: c.model, name: c.name || c.model, vision: c.vision, max: c.max }];
      sf.invoke('ai:cloud-models', c.provider).then((r) => {
        if (r.ok) aiLists[c.provider] = r.models.some((m) => m.id === c.model) ? r.models : [...aiLists[c.provider], ...r.models];
        if (aiView !== c.provider || !($('aiForget') || $('aiLogout'))) return;
        aiNote = r.ok ? '' : r.error;
        renderAi();
      });
    }
  }

  $('aiTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ai]');
    if (!b) return;
    aiView = b.dataset.ai;
    aiNote = '';
    if ($('aiKey')) $('aiKey').value = '';
    const c = ai.cloud.find((x) => x.provider === aiView);
    renderAi();
    if ((!c || c.ready) && aiView !== ai.provider) sf.invoke('ai:set', { provider: aiView, model: ai.model, think: ai.think });
  });
  async function aiSignIn(other) {
    aiBusy = true;
    aiNote = '';
    renderAi();
    const r = await sf.invoke('ai:login', other).catch(() => ({ ok: false, error: 'Không đăng nhập được, hãy thử lại' }));
    aiBusy = false;
    if (r.ok) { aiLists.chatgpt = r.models; aiWelcome = r.isNew; aiView = 'chatgpt'; }
    if (aiView === 'chatgpt') aiNote = r.ok ? '' : r.error;
    loadAi();
  }
  $('aiBody').addEventListener('submit', async (e) => {
    e.preventDefault();
    const provider = aiView;
    const key = $('aiKey').value;
    if (!key.trim() || aiBusy) return;
    aiBusy = true;
    aiNote = '';
    renderAi();
    const r = await sf.invoke('ai:key', provider, key).catch(() => ({ ok: false, error: 'Không kiểm tra được key, hãy thử lại' }));
    aiBusy = false;
    if (r.ok) { aiLists[provider] = r.models; if ($('aiKey')) $('aiKey').value = ''; flash('Đã kết nối'); }
    if (aiView === provider) aiNote = r.ok ? '' : r.error;
    loadAi();
  });
  $('aiBody').addEventListener('change', (e) => {
    if (e.target.id !== 'aiModel') return;
    if (!aiView) sf.invoke('ai:set', { provider: '', model: e.target.value, think: ai.think });
    else sf.invoke('ai:cloud-model', aiView, aiLists[aiView].find((m) => m.id === e.target.value));
  });
  $('aiBody').addEventListener('click', (e) => {
    const a = e.target.closest('[data-url]');
    if (a) sf.invoke('open:url', a.dataset.url);
    if (e.target.id === 'aiLogin' || e.target.id === 'aiLoginOther') { aiSignIn(e.target.id === 'aiLoginOther'); return; }
    if (e.target.id === 'aiLoginStop') { sf.invoke('ai:login-cancel'); return; }
    if (e.target.id === 'aiWelcomeOk') { aiWelcome = false; renderAi(); return; }
    if (e.target.id === 'aiLogout') {
      delete aiLists.chatgpt;
      aiWelcome = false;
      sf.invoke('ai:logout').then((r) => {
        if (r.ok && !r.told) { aiNote = 'Đã đăng xuất trên máy này nhưng chưa báo được cho OpenAI. Bạn có thể ngắt Pisland trong cài đặt ChatGPT.'; loadAi(); }
      });
      return;
    }
    if (e.target.id !== 'aiForget') return;
    const c = ai.cloud.find((x) => x.provider === aiView);
    if (!window.confirm(`Xoá API key của ${c.label} khỏi máy này? Muốn dùng lại thì phải dán key lần nữa.`)) return;
    delete aiLists[aiView];
    sf.invoke('ai:key-remove', aiView);
  });

  // ---------- translation packs ----------
  let trNote = '';
  function renderTranslate() {
    const t = state.settings.translate;
    const mb = (l) => `${Math.round(t.sizes[l] / 1e6)} MB`;
    const pct = (d) => `${Math.floor((d.done / d.total) * 100)}%`;
    $('trPacks').innerHTML = t.packs.map((l) => `<span class="pack">${esc(LANG_NAMES[l])}<small>${mb(l)}</small><button data-pack="${l}" title="Xoá gói ${esc(LANG_NAMES[l])}" aria-label="Xoá gói ${esc(LANG_NAMES[l])}" ${t.download ? 'disabled' : ''}>${icon('x', 13)}</button></span>`).join('')
      || '<small>Chưa tải gói nào. Tiếng Anh có sẵn; hãy tải Tiếng Việt trước.</small>';
    const left = Object.keys(LANG_NAMES).filter((l) => t.sizes[l] && !t.packs.includes(l));
    const sel = $('trLang');
    const keep = sel.value;
    sel.innerHTML = left.map((l) => `<option value="${l}">${esc(LANG_NAMES[l])} (${mb(l)})</option>`).join('');
    if (left.includes(keep)) sel.value = keep;
    sel.disabled = !!t.download;
    $('trAdd').hidden = !left.length && !t.download;
    $('trGet').textContent = t.download ? `Huỷ (${pct(t.download)})` : 'Tải gói';
    $('trNote').textContent = trNote;
    $('trNote').hidden = !trNote;
  }
  sf.on('translate:progress', (d) => {
    if (!state || !state.settings.translate.download) return;
    Object.assign(state.settings.translate.download, d);
    $('trGet').textContent = `Huỷ (${Math.floor((d.done / d.total) * 100)}%)`;
  });

  function patchOtp() {
    if (!state || !state.otp) return;
    const c = state.otp.code;
    $('otpCode').textContent = `${c.slice(0, 3)} ${c.slice(3)}`;
    const left = Math.max(0, (state.otp.expiresAt - Date.now()) / 1000);
    const s = Math.round(left);
    $('otpLeft').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('pcSelfCode').textContent = $('otpCode').textContent;
    $('pcSelfLeft').textContent = `đổi sau ${$('otpLeft').textContent}`;
    const len = 2 * Math.PI * 15.5;
    $('otpArc').style.strokeDasharray = `${len}`;
    $('otpArc').style.strokeDashoffset = `${len * (1 - Math.min(1, left / 120))}`;
  }
  setInterval(() => { if (tab === 'connect') patchOtp(); }, 1000);

  // ---------- another PC ----------
  let connectKind = 'phone';
  let pcTo = null; // the PC being paired: one from the list, or { id: '' } for a typed address
  let pcBusy = false;

  function searchPcs() {
    if (tab === 'connect' && connectKind === 'pc' && !document.hidden) sf.invoke('peers:search');
  }
  setInterval(searchPcs, 3000);

  function showConnect() {
    $('connectKind').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.kind === connectKind));
    $('connectPhone').hidden = connectKind !== 'phone';
    $('connectPc').hidden = connectKind !== 'pc';
    searchPcs();
  }
  $('connectKind').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (b) { connectKind = b.dataset.kind; showConnect(); }
  });

  // The list changes while a code is typed, so the form is not part of it.
  function renderPcs() {
    const row = (d, small, right) => `<div class="item"><div class="av">${icon('pc', 18)}${right ? '' : '<i class="on"></i>'}</div>
      <div class="meta"><b>${esc(d.name)}</b><small>${esc(small)}</small></div>${right}</div>`;
    const rows = [
      ...state.devices.filter((d) => d.kind === 'pc' && d.online).map((d) => row(d, 'Đang kết nối', '')),
      ...state.nearby.map((d) => row(d, `${d.host}:${d.port}`, `<button class="btn primary" data-pc="${esc(d.id)}">Kết nối</button>`)),
    ];
    const html = rows.join('') || '<div class="muted-note">Đang tìm… Máy kia sẽ hiện ở đây khi mở Pisland.</div>';
    if ($('pcList').innerHTML !== html) $('pcList').innerHTML = html;
    $('pcSelfName').textContent = state.pcName;
    $('pcSelfUrl').textContent = `${state.ip}:${state.port}`;
  }

  function openPcForm(to) {
    pcTo = to;
    $('pcForm').hidden = !to;
    $('pcManual').hidden = !!to;
    $('pcErr').hidden = true;
    $('pcCode').value = '';
    if (!to) return;
    $('pcFormTitle').textContent = to.id ? `Kết nối với ${to.name}` : 'Kết nối bằng địa chỉ';
    $('pcHint').textContent = to.id
      ? `Nhập mã 6 số đang hiện trên ${to.name}: ở đảo, tab Gửi file, hoặc trong Kết nối → Máy tính.`
      : 'Địa chỉ và mã 6 số nằm trên đảo của máy kia, tab Gửi file.';
    $('pcAddress').hidden = !!to.id;
    $(to.id ? 'pcCode' : 'pcAddress').focus();
  }
  $('pcList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pc]');
    const to = b && !pcBusy && state.nearby.find((d) => d.id === b.dataset.pc);
    if (to) openPcForm(to);
  });
  $('pcManual').addEventListener('click', () => openPcForm({ id: '' }));
  $('pcCancel').addEventListener('click', () => { if (!pcBusy) openPcForm(null); });

  async function pairPc() {
    if (pcBusy || !pcTo) return;
    pcBusy = true;
    $('pcErr').hidden = true;
    $('pcGo').disabled = true;
    $('pcGo').textContent = 'Đang ghép nối…';
    const r = await sf.invoke('peers:pair', pcTo.id || $('pcAddress').value || ' ', $('pcCode').value)
      .catch(() => ({ ok: false, error: 'Không ghép nối được, hãy thử lại.' }));
    pcBusy = false;
    $('pcGo').disabled = false;
    $('pcGo').textContent = 'Ghép nối';
    if (r.ok) { openPcForm(null); $('pcAddress').value = ''; return; }
    $('pcErr').textContent = r.error;
    $('pcErr').hidden = false;
    const field = $(r.field === 'address' && !pcTo.id ? 'pcAddress' : 'pcCode');
    field.focus();
    field.select();
  }
  $('pcForm').addEventListener('submit', (e) => { e.preventDefault(); pairPc(); });
  $('pcCode').addEventListener('input', (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
    e.target.value = digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;
    $('pcErr').hidden = true;
    if (digits.length === 6 && (pcTo.id || $('pcAddress').value.trim())) pairPc();
  });

  $('pendingList').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.allow) sf.invoke('pair:respond', b.dataset.allow, true);
    if (b.dataset.deny) sf.invoke('pair:respond', b.dataset.deny, false);
  });
  $('deviceList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const d = state.devices.find((x) => x.id === b.dataset.remove);
    if (d && window.confirm(`Gỡ ghép nối "${d.name}"? Muốn gửi tiếp thì phải ghép nối lại.`)) {
      sf.invoke('device:remove', d.id);
    }
  });
  $('ipSelect').addEventListener('change', (e) => sf.invoke('settings:set', 'preferredIp', e.target.value));
  $('rotateBtn').addEventListener('click', () => { sf.invoke('token:rotate'); flash('Đã tạo mã QR mới'); });
  $('pcName').addEventListener('change', (e) => sf.invoke('settings:set', 'pcName', e.target.value));
  $('openDirBtn').addEventListener('click', () => sf.invoke('folder:open'));
  $('chooseDirBtn').addEventListener('click', () => sf.invoke('settings:chooseFolder'));
  $('islandToggle').addEventListener('change', () => sf.invoke('island:toggle'));
  $('miniToggle').addEventListener('change', (e) => sf.invoke('settings:set', 'islandMinimized', e.target.checked));
  $('fsToggle').addEventListener('change', (e) => sf.invoke('settings:set', 'autoHideFullscreen', e.target.checked));
  $('mediaToggle').addEventListener('change', (e) => sf.invoke('settings:set', 'showMedia', e.target.checked));
  $('loginToggle').addEventListener('change', (e) => sf.invoke('settings:set', 'openAtLogin', e.target.checked));
  $('trGet').addEventListener('click', async () => {
    if (state.settings.translate.download) { sf.invoke('translate:cancel'); return; }
    trNote = '';
    const r = await sf.invoke('translate:install', [$('trLang').value]).catch(() => ({ ok: false, error: 'Không tải được gói ngôn ngữ' }));
    trNote = r.ok ? '' : r.error;
    renderTranslate();
  });
  $('trPacks').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pack]');
    if (b && window.confirm(`Xoá gói ${LANG_NAMES[b.dataset.pack]}? Muốn dịch ngôn ngữ này lần sau thì phải tải lại.`)) sf.invoke('translate:remove', b.dataset.pack);
  });
  $('quitBtn').addEventListener('click', () => sf.invoke('app:quit'));

  // ---------- drag & drop onto the window ----------
  let dragTimer = null;
  document.addEventListener('dragover', (e) => {
    // a card on its way out must not bring up "drop here to send"
    if (draggingOut || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const ov = $('dropOverlay');
    if (ov.hidden) {
      const on = online();
      const sel = $('target');
      $('dropTarget').textContent = on.length
        ? `Tới: ${sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : ''}`
        : 'Chưa có thiết bị nào kết nối';
      ov.hidden = false;
    }
    clearTimeout(dragTimer);
    dragTimer = setTimeout(() => { $('dropOverlay').hidden = true; }, 160);
  });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    clearTimeout(dragTimer);
    $('dropOverlay').hidden = true;
    const paths = [...e.dataTransfer.files].map((f) => { try { return sf.pathForFile(f); } catch { return ''; } }).filter(Boolean);
    sendPaths(paths);
  });

  // ---------- paste (Ctrl+V / Win+V) ----------
  // Files copied in Explorer are sent by path; an image bitmap (screenshot, "Copy image" in a browser)
  // is read from the system clipboard in main and sent as a PNG. Plain text keeps the normal paste.
  document.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    if (!cd) return;
    const files = [...cd.files];
    const hasImage = [...cd.items].some((it) => it.kind === 'file' && it.type.startsWith('image/'));
    if (!files.length && !hasImage) return;
    e.preventDefault();
    if (!online().length) { flash('Chưa có thiết bị nào kết nối, hãy mở tab Kết nối để thêm'); return; }
    const paths = files.map((f) => { try { return sf.pathForFile(f); } catch { return ''; } }).filter(Boolean);
    if (paths.length) { sendPaths(paths); return; }
    sf.invoke('send:clipboard', selectedTargets()).then((r) => { if (r && r.sent) flash('Đang gửi ảnh từ clipboard'); });
  });

  // ---------- data ----------
  sf.on('state', (s) => { state = s; transfers = s.transfers || transfers; renderState(); renderLive(); });
  sf.on('transfers', (list) => { transfers = list; renderLive(); });
  sf.on('history', (list) => { history = list; renderHistory(); });
  sf.on('notify', (n) => {
    if (n.kind === 'error') flash(n.message);
    if (n.kind === 'paired') flash(`${n.name} đã kết nối bằng mã 6 số`);
    if (n.kind === 'unpaired') flash(`${n.name} đã ngắt ghép nối`);
  });

  showTab(tab);
  Promise.all([sf.invoke('state:get'), sf.invoke('history:get')]).then(([s, h]) => {
    state = s;
    history = h;
    transfers = s.transfers || [];
    renderState();
    renderHistory();
    renderLive();
  });
  setInterval(renderHistory, 60_000); // refresh "x phút trước"
}());
