/* Phone page: pairs with the PC, uploads files, shows what the PC sent. */
(function () {
  const { icon, kindIcon, fmtBytes, esc, timeAgo, URL_RE } = window.SF;
  const $ = (id) => document.getElementById(id);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  // ---------- identity ----------
  function guessName() {
    const ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
    const m = ua.match(/Android [\d.]+; ([^;)]+)/);
    if (m && m[1].trim() && m[1].trim() !== 'K') return m[1].trim().replace(/\s+Build.*$/, '').slice(0, 40);
    if (/Android/.test(ua)) return 'Điện thoại Android';
    return 'Trình duyệt';
  }

  const url = new URL(location.href);
  let pairToken = url.searchParams.get('t');
  if (pairToken) {
    try { sessionStorage.setItem('sf.t', pairToken); } catch { /* ignore */ }
    history.replaceState(null, '', '/');
  } else {
    try { pairToken = sessionStorage.getItem('sf.t'); } catch { /* ignore */ }
  }
  let creds = LS.get('sf.creds', null);
  let myName = LS.get('sf.name', '') || guessName();
  let pcName = '';
  let ws = null;
  let retry = 0;
  let stopped = false;
  const items = new Map();
  const downloaded = new Set(LS.get('sf.downloaded', []));

  // ---------- small UI helpers ----------
  document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon, 22); });
  $('textSend').innerHTML = icon('up', 20);

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2400);
  }

  function setStatus(text, cls) {
    $('statusText').textContent = text;
    $('status').className = `island ${cls || ''}`;
  }

  // withCode: also offer the "enter the 6-digit code" form.
  function showGate(ic, title, text, canRetry, withCode) {
    $('gate').hidden = false;
    $('otpForm').hidden = !withCode;
    if (withCode) setTimeout(() => { try { $('otpInput').focus(); } catch { /* ignore */ } }, 50);
    $('app').hidden = true;
    $('foot').hidden = true;
    $('gateIcon').innerHTML = icon(ic, 34);
    $('gateTitle').textContent = title;
    $('gateText').textContent = text;
    $('gateRetry').hidden = !canRetry;
  }

  function showApp() {
    $('gate').hidden = true;
    $('app').hidden = false;
    $('foot').hidden = false;
    $('renameBtn').textContent = myName;
    syncText();
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* fall through */ }
    const ta = $('copyArea');
    ta.value = text;
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.blur();
    return ok;
  }

  // ---------- connection ----------
  const PAIR_HINT = 'Quét mã QR trên “đảo” ở mép trên màn hình máy tính, hoặc nhập mã 6 số hiện bên cạnh.';
  let codeAttempt = false; // the open socket is a one-off attempt with a typed code

  function connect() {
    if (stopped) return;
    const q = new URLSearchParams();
    if (creds) { q.set('d', creds.deviceId); q.set('k', creds.key); }
    if (pairToken) q.set('t', pairToken);
    q.set('n', myName);
    if (!creds && !pairToken) {
      showGate('qr', 'Ghép nối với máy tính', PAIR_HINT, false, true);
      setStatus('Chưa ghép nối', 'off');
      return;
    }
    setStatus(retry ? 'Đang kết nối lại…' : 'Đang kết nối…', 'wait');
    openSocket(q);
  }

  function openSocket(q) {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?${q}`);
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      onMessage(m);
    };
    ws.onclose = () => {
      ws = null;
      if (codeAttempt) {
        // a wrong/expired code: stay on the form instead of retrying
        codeAttempt = false;
        $('otpSubmit').disabled = false;
        if (!creds) { setStatus('Chưa ghép nối', 'off'); return; }
      }
      if (stopped) return;
      retry++;
      setStatus('Mất kết nối — đang thử lại…', 'off');
      setTimeout(connect, Math.min(10000, 800 * retry));
    };
  }

  function onMessage(m) {
    switch (m.type) {
      case 'pending':
        showGate('phone', 'Chờ máy tính xác nhận', `Bấm “Cho phép” trên máy tính${m.pcName ? ` ${m.pcName}` : ''} để kết nối.`, false);
        setStatus('Chờ xác nhận…', 'wait');
        break;
      case 'approved':
        codeAttempt = false;
        stopped = false;
        creds = { deviceId: m.deviceId, key: m.key };
        LS.set('sf.creds', creds);
        pairToken = null;
        try { sessionStorage.removeItem('sf.t'); } catch { /* ignore */ }
        break;
      case 'hello':
        retry = 0;
        pcName = m.pcName;
        if (m.deviceName) { myName = m.deviceName; }
        setStatus(`Đã kết nối · ${pcName}`, 'on');
        showApp();
        mergeItems(m.items || [], false);
        break;
      case 'offer':
        mergeItems(m.items || [], true);
        if (navigator.vibrate) navigator.vibrate(30);
        toast(m.items.length > 1 ? `Máy tính gửi ${m.items.length} mục` : 'Máy tính vừa gửi tới');
        break;
      case 'status': {
        const it = items.get(m.id);
        if (it) it.status = m.status;
        break;
      }
      case 'denied':
        stopped = true;
        showGate('x', 'Máy tính đã từ chối', 'Quét lại mã QR hoặc nhập mã 6 số nếu bạn muốn thử lại.', false, true);
        setStatus('Bị từ chối', 'off');
        break;
      case 'forgotten':
      case 'revoked':
        creds = null;
        LS.del('sf.creds');
        if (!pairToken) {
          stopped = true;
          showGate('qr', 'Cần ghép nối lại', `Máy tính đã gỡ thiết bị này. ${PAIR_HINT}`, false, true);
          setStatus('Chưa ghép nối', 'off');
        }
        break;
      case 'need-pair':
        stopped = true;
        pairToken = null;
        try { sessionStorage.removeItem('sf.t'); } catch { /* ignore */ }
        showGate('qr', 'Mã QR đã hết hạn', 'Mỗi mã QR chỉ dùng được một lần. Quét mã mới, hoặc nhập mã 6 số hiện trên máy tính.', false, true);
        setStatus('Chưa ghép nối', 'off');
        break;
      case 'otp-wrong':
        codeError('Mã không đúng hoặc đã hết hạn. Xem mã mới trên máy tính.');
        break;
      case 'otp-locked':
        codeError('Nhập sai quá nhiều lần. Đợi 1 phút rồi thử lại.');
        break;
      case 'busy':
        setStatus('Máy tính đang bận — thử lại sau', 'off');
        break;
      default:
        break;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !ws && !stopped) { retry = 0; connect(); }
  });
  $('gateRetry').addEventListener('click', () => { stopped = false; retry = 0; connect(); });

  // ---------- pairing with the 6-digit code ----------
  function codeError(msg) {
    const e = $('otpErr');
    e.textContent = msg;
    e.hidden = false;
    $('otpInput').select();
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
  }

  function pairWithCode(code) {
    if (codeAttempt) return;
    $('otpErr').hidden = true;
    $('otpSubmit').disabled = true;
    codeAttempt = true;
    stopped = false;
    retry = 0;
    setStatus('Đang ghép nối…', 'wait');
    openSocket(new URLSearchParams({ otp: code, n: myName }));
  }

  $('otpInput').addEventListener('input', (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
    e.target.value = digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;
    $('otpErr').hidden = true;
    if (digits.length === 6) pairWithCode(digits);
  });
  $('otpForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const digits = $('otpInput').value.replace(/\D/g, '');
    if (digits.length !== 6) { codeError('Mã gồm 6 chữ số.'); return; }
    pairWithCode(digits);
  });

  // ---------- items from the PC ----------
  function fileUrl(id, dl) {
    if (!creds) return '';
    return `/api/file/${encodeURIComponent(id)}?d=${encodeURIComponent(creds.deviceId)}&k=${encodeURIComponent(creds.key)}${dl ? '&dl=1' : ''}`;
  }

  let freshIds = new Set();
  function mergeItems(list, fresh) {
    for (const it of list) {
      if (fresh && !items.has(it.id)) freshIds.add(it.id);
      items.set(it.id, it);
    }
    renderItems();
  }

  function itemHtml(it) {
    const cls = `item${freshIds.has(it.id) ? ' new' : ''}`;
    if (it.kind === 'text') {
      const isUrl = URL_RE.test(it.text.trim());
      return `<div class="${cls}" data-id="${esc(it.id)}"><div class="text">${esc(it.text)}</div>
        <div class="text-acts"><button data-act="copy">${icon('copy', 16)}Sao chép</button>
        ${isUrl ? `<a href="${esc(it.text.trim())}" target="_blank" rel="noopener noreferrer">${icon('open', 16)}Mở link</a>` : ''}</div></div>`;
    }
    const done = downloaded.has(it.id);
    let media = '';
    if (it.media === 'image') media = `<div class="media"><img loading="lazy" src="${esc(fileUrl(it.id))}" alt=""></div>`;
    else if (it.media === 'video') media = `<div class="media"><video controls playsinline preload="metadata" src="${esc(fileUrl(it.id))}#t=0.1"></video></div>`;
    return `<div class="${cls}" data-id="${esc(it.id)}">${media}
      <div class="row">${media ? '' : `<div class="fi">${icon(kindIcon(it.media), 22)}</div>`}
        <div class="meta"><div class="name">${esc(it.name)}</div><div class="sub">${fmtBytes(it.size)} · ${timeAgo(it.time)}</div></div>
        <a class="dl${done ? ' done' : ''}" data-act="dl" href="${esc(fileUrl(it.id, true))}" download="${esc(it.name)}">${icon(done ? 'check' : 'down', 16)}${done ? 'Đã tải' : 'Tải về'}</a>
      </div></div>`;
  }

  function renderItems() {
    const list = [...items.values()].sort((a, b) => b.time - a.time);
    $('items').innerHTML = list.map(itemHtml).join('');
    $('noItems').hidden = list.length > 0;
    $('dlAll').hidden = list.filter((i) => i.kind === 'file' && !downloaded.has(i.id)).length < 2;
    freshIds = new Set();
  }

  // Patch the button in place: re-rendering the list would restart any playing video.
  function markDownloaded(id) {
    downloaded.add(id);
    LS.set('sf.downloaded', [...downloaded].slice(-1000));
    setTimeout(() => {
      const a = document.querySelector(`.item[data-id="${CSS.escape(id)}"] .dl`);
      if (a) { a.classList.add('done'); a.innerHTML = `${icon('check', 16)}Đã tải`; }
      $('dlAll').hidden = [...items.values()].filter((i) => i.kind === 'file' && !downloaded.has(i.id)).length < 2;
    }, 300);
  }

  $('items').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const id = el.closest('.item').dataset.id;
    const it = items.get(id);
    if (el.dataset.act === 'dl') markDownloaded(id); // the link itself performs the download
    else if (el.dataset.act === 'copy' && it) toast((await copyText(it.text)) ? 'Đã sao chép' : 'Không sao chép được — hãy giữ và chọn văn bản');
  });

  $('dlAll').addEventListener('click', () => {
    const files = [...items.values()].filter((i) => i.kind === 'file' && !downloaded.has(i.id));
    files.forEach((it, n) => setTimeout(() => {
      const a = document.createElement('a');
      a.href = fileUrl(it.id, true);
      a.download = it.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      markDownloaded(it.id);
    }, n * 900));
  });

  // ---------- uploads ----------
  const queue = [];
  let active = null;
  let upSeq = 0;

  function addFiles(fileList) {
    for (const file of fileList) {
      queue.push({ id: ++upSeq, file, loaded: 0, state: 'queued', speed: 0 });
    }
    renderUploads();
    pump();
  }

  function pump() {
    if (active) return;
    const item = queue.find((u) => u.state === 'queued');
    $('keepAwake').hidden = !item;
    if (!item) return;
    if (!creds) { item.state = 'error'; item.error = 'Chưa ghép nối'; renderUploads(); return; }
    active = item;
    item.state = 'sending';
    const xhr = new XMLHttpRequest();
    item.xhr = xhr;
    let lastT = performance.now();
    let lastB = 0;
    xhr.open('PUT', '/api/upload');
    xhr.setRequestHeader('X-Device-Id', creds.deviceId);
    xhr.setRequestHeader('X-Device-Key', creds.key);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(item.file.name || 'file'));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      item.loaded = e.loaded;
      const now = performance.now();
      if (now - lastT > 400) {
        const inst = ((e.loaded - lastB) / (now - lastT)) * 1000;
        item.speed = item.speed ? item.speed * 0.6 + inst * 0.4 : inst;
        lastT = now; lastB = e.loaded;
      }
      patchUpload(item);
    };
    const finish = (state, error) => {
      item.state = state;
      item.error = error;
      item.xhr = null;
      active = null;
      renderUploads();
      if (state === 'done') {
        if (navigator.vibrate) navigator.vibrate(20);
        setTimeout(() => {
          const i = queue.indexOf(item);
          if (i >= 0 && item.state === 'done') { queue.splice(i, 1); renderUploads(); }
        }, 6000);
      }
      pump();
    };
    xhr.onload = () => {
      if (xhr.status === 200) finish('done');
      else if (xhr.status === 401) finish('error', 'Máy tính không nhận diện thiết bị này');
      else finish('error', 'Máy tính báo lỗi khi lưu file');
    };
    xhr.onerror = () => finish('error', 'Mất kết nối khi đang gửi');
    xhr.onabort = () => finish('cancelled');
    xhr.send(item.file);
  }

  function uploadHtml(u) {
    const size = u.file.size;
    const pct = size ? Math.min(100, (u.loaded / size) * 100) : (u.state === 'done' ? 100 : 0);
    let sub;
    let cls = '';
    let right = `<button class="x" data-cancel="${u.id}" aria-label="Huỷ">${icon('x', 16)}</button>`;
    if (u.state === 'queued') sub = `Đang chờ · ${fmtBytes(size)}`;
    else if (u.state === 'sending') sub = `${fmtBytes(u.loaded)} / ${fmtBytes(size)} · ${fmtBytes(u.speed)}/s`;
    else if (u.state === 'done') { sub = `Đã gửi · ${fmtBytes(size)}`; cls = 'done'; right = `<div class="state-ic">${icon('check', 16)}</div>`; } else if (u.state === 'cancelled') { sub = 'Đã huỷ'; cls = 'err'; right = `<button class="x" data-dismiss="${u.id}" aria-label="Ẩn">${icon('x', 16)}</button>`; } else { sub = u.error || 'Lỗi'; cls = 'err'; right = `<button class="x" data-retry="${u.id}" aria-label="Thử lại">${icon('refresh', 16)}</button>`; }
    return `<div class="up ${cls}" data-up="${u.id}"><div class="meta"><div class="name">${esc(u.file.name)}</div>
      <div class="sub">${esc(sub)}</div><div class="track"><i style="width:${pct}%"></i></div></div>${right}</div>`;
  }

  function renderUploads() { $('uploads').innerHTML = queue.map(uploadHtml).join(''); }

  function patchUpload(u) {
    const el = document.querySelector(`[data-up="${u.id}"]`);
    if (!el) return;
    const size = u.file.size;
    el.querySelector('.track i').style.width = `${size ? (u.loaded / size) * 100 : 0}%`;
    el.querySelector('.sub').textContent = `${fmtBytes(u.loaded)} / ${fmtBytes(size)} · ${fmtBytes(u.speed)}/s`;
  }

  $('uploads').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = Number(b.dataset.cancel || b.dataset.retry || b.dataset.dismiss);
    const u = queue.find((x) => x.id === id);
    if (!u) return;
    if (b.dataset.cancel) {
      if (u.xhr) u.xhr.abort();
      else { queue.splice(queue.indexOf(u), 1); renderUploads(); }
    } else if (b.dataset.retry) {
      u.state = 'queued'; u.loaded = 0; u.speed = 0; renderUploads(); pump();
    } else {
      queue.splice(queue.indexOf(u), 1); renderUploads();
    }
  });

  ['pickMedia', 'pickFile'].forEach((id) => $(id).addEventListener('change', (e) => {
    if (e.target.files.length) addFiles([...e.target.files]);
    e.target.value = '';
  }));

  window.addEventListener('beforeunload', (e) => {
    if (active) { e.preventDefault(); e.returnValue = ''; }
  });

  // ---------- text ----------
  var ta = $('textInput'); // var: showApp() may run before this line
  function syncText() {
    if (!ta) return;
    $('textSend').disabled = !ta.value.trim();
    if (!ta.offsetParent) return; // hidden: scrollHeight would be 0
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(140, ta.scrollHeight)}px`;
    $('textSend').disabled = !ta.value.trim();
  }
  ta.addEventListener('input', syncText);
  syncText();
  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ta.value;
    if (!text.trim()) return;
    if (!ws || ws.readyState !== 1) { toast('Chưa kết nối với máy tính'); return; }
    ws.send(JSON.stringify({ type: 'text', text }));
    ta.value = '';
    syncText();
    toast('Đã gửi sang máy tính');
  });

  // ---------- footer ----------
  $('renameBtn').addEventListener('click', () => {
    const name = window.prompt('Tên thiết bị này (hiện trên máy tính):', myName);
    if (!name || !name.trim()) return;
    myName = name.trim().slice(0, 40);
    LS.set('sf.name', myName);
    $('renameBtn').textContent = myName;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'rename', name: myName }));
  });
  $('forgetBtn').addEventListener('click', () => {
    if (!window.confirm('Ngắt ghép nối với máy tính này? Lần sau cần quét lại mã QR hoặc nhập mã 6 số.')) return;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'forget' }));
    creds = null;
    LS.del('sf.creds');
    stopped = true;
    if (ws) ws.close();
    showGate('qr', 'Đã ngắt ghép nối', PAIR_HINT, false, true);
    setStatus('Chưa ghép nối', 'off');
  });

  connect();
}());
