/* The "island": a black pill at the top of the screen that grows to show what's happening. */
(function () {
  const { icon, kindIcon, fmtBytes, kindOfName, esc, URL_RE, LANG_NAMES: TR_LANGS } = window.SF;
  const sf = window.sf;
  const pill = document.getElementById('pill');
  const content = document.getElementById('content');
  const bar = document.getElementById('bar').firstElementChild;

  // Transparent margin around the pill (room for its shadow). Compact states use a small
  // margin so the island blocks as little of the windows underneath as possible.
  const PAD_BIG = [40, 34];
  const PAD_SMALL = [16, 14];

  let state = { devices: [], pending: [], transfers: [], qr: '', url: '' };
  let transfers = [];
  let hovered = false;
  let inside = false; // the cursor is over the open island (`hovered` lags behind and can be held)
  let dragging = false;
  let dragTimer = null;
  let hoverTimer = null;
  let toast = null; // { kind, ..., until }
  let toastTimer = null;
  let renderedKey = '';
  let hotTarget = null;
  let media = { available: false };
  let unread = false; // something arrived while minimized
  let ignoreHover = false; // just minimized under the cursor: wait for the mouse to leave
  let volDragging = false;

  // ---------- music helpers ----------

  const musicOn = () => !(state.settings && state.settings.showMedia === false) && media.available;
  const playing = () => musicOn() && media.status === 'playing';

  function mediaPos() {
    if (!media.available) return 0;
    let p = media.position;
    if (media.status === 'playing') p += (Date.now() - media.updatedAt) / 1000;
    return media.duration ? Math.min(media.duration, Math.max(0, p)) : Math.max(0, p);
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function artHtml(cls) {
    return `<div class="art ${cls}">${media.art ? `<img src="${media.art}" alt="">` : icon('music', cls === 'lg' ? 26 : 13)}</div>`;
  }

  function eqHtml() {
    return `<div class="eq${media.status === 'playing' ? '' : ' paused'}" id="mEq"><i></i><i></i><i></i><i></i></div>`;
  }

  // Pull a readable accent colour out of the album art for the equaliser and progress bar.
  let accentFor = '';
  function updateAccent() {
    if (!media.art || media.art === accentFor) return;
    accentFor = media.art;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 12; c.height = 12;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, 12, 12);
      const d = g.getImageData(0, 0, 12, 12).data;
      let best = null;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255; const gg = d[i + 1] / 255; const b = d[i + 2] / 255;
        const max = Math.max(r, gg, b); const min = Math.min(r, gg, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        const score = sat * 0.7 + max * 0.3;
        if (!best || score > best.score) best = { score, r, g: gg, b, max, min };
      }
      if (!best) return;
      let h = 0;
      const { r, g: gg, b, max, min } = best;
      if (max !== min) {
        if (max === r) h = ((gg - b) / (max - min)) % 6;
        else if (max === gg) h = (b - r) / (max - min) + 2;
        else h = (r - gg) / (max - min) + 4;
      }
      h = Math.round((h * 60 + 360) % 360);
      const sat = max === min ? 0 : 75;
      pill.style.setProperty('--accent', `hsl(${h} ${sat}% 62%)`);
    };
    img.src = media.art;
  }

  // ---------- helpers ----------

  const online = () => state.devices.filter((d) => d.online);
  const clock = () => new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const dateText = () => { const d = new Date(); return `${WEEKDAY[d.getDay()]}, ${d.getDate()}/${d.getMonth() + 1}`; };

  function who() {
    const on = online();
    if (state.pending.length) return { text: 'Có thiết bị muốn kết nối', cls: 'ask' };
    if (!on.length) return { text: 'Pisland · chưa kết nối', cls: '' };
    if (on.length === 1) return { text: on[0].name, cls: 'on' };
    return { text: `${on.length} thiết bị`, cls: 'on' };
  }

  function avatar(cls) {
    return `<div class="avatar ${cls}">${icon('phone', 13)}<i class="dot"></i></div>`;
  }

  function thumb(entry) {
    const kind = kindOfName(entry.name);
    if (entry.fileUrl && kind === 'image') return `<div class="t"><img src="${esc(entry.fileUrl)}" alt=""></div>`;
    if (entry.fileUrl && kind === 'video') return `<div class="t"><video src="${esc(entry.fileUrl)}#t=0.5" muted preload="metadata"></video></div>`;
    return `<div class="t">${icon(kindIcon(kind), 20)}</div>`;
  }

  function ring(pct) {
    const r = 14; const c = 2 * Math.PI * r;
    return `<div class="ring"><svg width="34" height="34" viewBox="0 0 34 34">
      <circle cx="17" cy="17" r="${r}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="3"/>
      <circle id="ringArc" cx="17" cy="17" r="${r}" fill="none" stroke="#3b82f6" stroke-width="3" stroke-linecap="round"
        stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" style="transition:stroke-dashoffset .35s"/>
      </svg><b id="ringPct">${Math.round(pct * 100)}%</b></div>`;
  }

  function aggregate() {
    const size = transfers.reduce((s, t) => s + (t.size || 0), 0);
    const bytes = transfers.reduce((s, t) => s + t.bytes, 0);
    const speed = transfers.reduce((s, t) => s + (t.speed || 0), 0);
    return { size, bytes, speed, pct: size ? Math.min(1, bytes / size) : 0 };
  }

  function transferSub(a) {
    const t = transfers[0];
    const dir = t.direction === 'in' ? `Nhận từ ${t.deviceName}` : `Gửi tới ${t.deviceName}`;
    const eta = a.speed > 0 ? Math.max(0, (a.size - a.bytes) / a.speed) : 0;
    const etaText = eta > 0 ? ` · còn ${eta >= 60 ? `${Math.ceil(eta / 60)} phút` : `${Math.ceil(eta)} giây`}` : '';
    return `${dir} · ${fmtBytes(a.speed)}/s${etaText}`;
  }

  // ---------- modes ----------

  const minimized = () => !!state.islandMinimized;

  function mode() {
    if (state.pending.length) return 'pair';
    if (toast && toast.kind === 'timer-done') return 'toast'; // shown even when minimized
    if (dragging) return 'drag';
    if (minimized()) return hovered ? 'miniHover' : 'mini';
    if (toast && !(hovered && toast.kind === 'track')) return 'toast';
    if (hovered) return 'hover';
    if (transfers.length) return 'transfer';
    if (timerRunning()) return 'timer';
    if (playing()) return 'music';
    return 'idle';
  }

  function miniTransferHtml() {
    if (!transfers.length) return '';
    const a = aggregate();
    return `<div class="mini-transfer">${icon(transfers[0].direction === 'in' ? 'down' : 'up', 16)}
      <div class="grow"><div class="sub" style="color:#e4e4e7">${esc(transfers.length > 1 ? `${transfers.length} file đang chuyển` : transfers[0].name)}</div>
      <div class="track"><i id="miniBar" style="width:${a.pct * 100}%"></i></div></div>
      <div class="sub" id="miniPct">${Math.round(a.pct * 100)}%</div></div>`;
  }

  // ---------- sliding pages ----------
  let page = 0;
  const PAGES = 5; // 0 = send files, 1 = music, 2 = timer, 3 = translate, 4 = ask the local AI
  try { page = Math.min(PAGES - 1, Math.max(0, Number(localStorage.getItem('sf.page')) || 0)); } catch { /* storage unavailable */ }

  function otpText() {
    const c = state.otp && state.otp.code;
    return c ? `${c.slice(0, 3)} ${c.slice(3)}` : '––– –––';
  }

  function otpLeft() {
    if (!state.otp) return '';
    const s = Math.max(0, Math.round((state.otp.expiresAt - Date.now()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function patchOtp() {
    const c = document.getElementById('otpCode');
    if (!c) return;
    c.textContent = otpText();
    document.getElementById('otpLeft').textContent = otpLeft();
  }

  function filesPage(on) {
    const chips = on.length
      ? `<div class="chips">${on.map((d) => `<div class="chip ${d.online ? 'on' : ''}"><i></i><span>${esc(d.name)}</span></div>`).join('')}</div>`
      : '<div class="sub">Cho điện thoại hoặc máy tính khác</div>';
    return `<div class="page" data-page="0">
      ${miniTransferHtml()}
      <div class="row" style="align-items:stretch">
        <div class="qr">${state.qr ? `<img src="${state.qr}" alt="QR">` : ''}</div>
        <div class="grow" style="display:flex;flex-direction:column;gap:8px;justify-content:space-between">
          <div><div class="title">Quét QR hoặc nhập mã</div><div class="url">${esc((state.url || '').replace(/\?t=.*/, ''))}</div>
            <div class="otp-line" title="Điện thoại: mở địa chỉ trên bằng trình duyệt rồi nhập mã này. Máy tính khác: mở Pisland, tab Kết nối, Máy tính, rồi nhập mã này">Mã <b id="otpCode">${otpText()}</b><span id="otpLeft">${otpLeft()}</span></div></div>
          ${chips}
          <div class="actions">
            <button class="btn primary" data-act="pick">${icon('plus', 14)}Gửi file</button>
            <button class="btn" data-act="clip">${icon('clipboard', 14)}Clipboard</button>
            <button class="btn icon" data-act="panel" title="Lịch sử">${icon('history', 15)}</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  function musicPage(hasVol, hasTime) {
    if (!musicOn()) {
      const off = state.settings && state.settings.showMedia === false;
      return `<div class="page" data-page="1"><div class="mempty">
        <div class="art lg">${icon('music', 26)}</div>
        <div class="grow"><div class="title big">${off ? 'Đã tắt hiển thị nhạc' : 'Chưa có nhạc đang phát'}</div>
          <div class="sub">${off ? 'Bật lại trong Cài đặt của Pisland' : 'Mở Spotify và phát một bài hát'}</div></div>
        ${off ? `<button class="btn" data-act="settings">${icon('settings', 14)}Cài đặt</button>` : `<button class="btn spotify" data-act="open-spotify">${icon('play', 13)}Mở Spotify</button>`}
      </div></div>`;
    }
    return `<div class="page" data-page="1">
      <div class="row">
        ${artHtml('lg')}
        <div class="grow"><div class="title big">${esc(media.title)}</div><div class="sub">${esc(media.artist || media.album)}</div></div>
        ${eqHtml()}
      </div>
      ${hasTime ? `<div class="prog"><span id="mPos">${fmtTime(mediaPos())}</span>
        <div class="ptrack${media.canSeek ? ' seekable' : ''}${media.status === 'playing' ? ' playing' : ''}" data-act="seek"><i id="mBar" style="width:${(mediaPos() / media.duration) * 100}%"></i></div>
        <span id="mDur">${fmtTime(media.duration)}</span></div>` : ''}
      <div class="ctrls">
        <div class="vol">${hasVol ? `<span id="mVolIc">${icon(media.volume > 0 ? 'volume' : 'mute', 16)}</span><input type="range" id="mVol" min="0" max="100" value="${Math.round(media.volume * 100)}" aria-label="Âm lượng">` : ''}</div>
        <div class="mbtns">
          <button class="mbtn" data-act="m-prev" ${media.canPrev ? '' : 'disabled'} aria-label="Bài trước">${icon('prev', 22)}</button>
          <button class="mbtn big" data-act="m-toggle" id="mToggle" aria-label="Phát/Tạm dừng">${icon(media.status === 'playing' ? 'pause' : 'play', 26)}</button>
          <button class="mbtn" data-act="m-next" ${media.canNext ? '' : 'disabled'} aria-label="Bài tiếp">${icon('next', 22)}</button>
        </div>
        <div class="vol"></div>
      </div>
    </div>`;
  }

  // Height of the sliding view = tab bar + the page currently in view.
  function slideHeight() {
    const tabs = content.querySelector('.tabsbar');
    const pg = content.querySelectorAll('.page')[page];
    if (!tabs || !pg) return 200;
    // the translate boxes may still be on their way to their new height
    const pair = pg.querySelector('.trpair');
    return 10 + tabs.offsetHeight + 10 + pg.offsetHeight + (pair ? trH - pair.offsetHeight : 0) + 14;
  }

  // Slides the tab highlight to the current page. After the open view is rebuilt (a timer
  // button, a device coming online…) it is put straight in place, so it doesn't slide in again
  // from the left edge each time.
  function positionThumb(instant) {
    const btn = content.querySelectorAll('#seg button')[page];
    const th = document.getElementById('segThumb');
    if (!btn || !th) return;
    if (instant) th.style.transition = 'none';
    th.style.width = `${btn.offsetWidth}px`;
    th.style.transform = `translateX(${btn.offsetLeft - 3}px)`;
    if (instant) { void th.offsetWidth; th.style.transition = ''; }
  }

  function setPage(n) {
    n = Math.min(PAGES - 1, Math.max(0, Math.round(Number(n) || 0)));
    const tr = document.getElementById('strack');
    if (tr) { tr.classList.remove('dragging'); tr.style.transform = `translateX(${-n * 100}%)`; }
    if (n === page) return;
    page = n;
    try { localStorage.setItem('sf.page', String(n)); } catch { /* ignore */ }
    content.querySelectorAll('#seg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.page) === n));
    positionThumb();
    render();
  }

  const musicViews = {
    // Compact pill while music plays: album art, song title, equaliser.
    music() {
      return {
        key: `music|${media.title}|${media.artist}|${media.art.length}`,
        compact: true,
        w: Math.min(330, Math.max(250, 120 + media.title.length * 6.4)),
        h: 34,
        r: 17,
        html: `<div class="idle music-mini">${artHtml('sm')}<div class="mtitle">${esc(media.title)}</div>${eqHtml()}</div>`,
      };
    },

    track() {
      return {
        key: `toast|track|${toast.seq}`,
        w: 380,
        h: 64,
        r: 32,
        html: `<div class="toast"><div class="row">${artHtml('md')}
          <div class="grow"><div class="sub">Đang phát</div><div class="title">${esc(media.title)}${media.artist ? ` <span class="dim">· ${esc(media.artist)}</span>` : ''}</div></div>
          ${eqHtml()}</div></div>`,
      };
    },
  };

  // ---------- stopwatch & countdown ----------
  // Times are kept as timestamps, so they stay exact however often the screen is updated, and
  // they are saved so a restart of Pisland doesn't lose a running timer.
  const CD_PRESETS = [1, 3, 5, 10, 15, 25];
  const timer = {
    tab: 'sw', // which one the timer page shows: 'sw' stopwatch | 'cd' countdown
    sw: { running: false, start: 0, acc: 0, laps: [] },
    cd: { total: 5 * 60000, running: false, end: 0, left: 5 * 60000 },
  };
  try {
    const saved = JSON.parse(localStorage.getItem('sf.timer') || 'null');
    if (saved && saved.sw && saved.cd) Object.assign(timer, { tab: saved.tab === 'cd' ? 'cd' : 'sw', sw: saved.sw, cd: saved.cd });
    if (!timer.cd.running && !(timer.cd.left > 0)) timer.cd.left = timer.cd.total; // a finished countdown is ready again
  } catch { /* storage unavailable */ }
  const saveTimer = () => { try { localStorage.setItem('sf.timer', JSON.stringify(timer)); } catch { /* ignore */ } };

  const swElapsed = () => timer.sw.acc + (timer.sw.running ? Date.now() - timer.sw.start : 0);
  const cdLeft = () => Math.max(0, timer.cd.running ? timer.cd.end - Date.now() : timer.cd.left);
  const timerRunning = () => timer.sw.running || timer.cd.running;

  function fmtClock(ms, tenths) {
    const t = Math.max(0, ms);
    const s = Math.floor(t / 1000);
    const h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    const base = h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
    return tenths ? `${base}.${Math.floor((t % 1000) / 100)}` : base;
  }
  // a countdown shows whole seconds rounded up, so it reads 00:01 until the very end
  const cdText = () => fmtClock(Math.ceil(cdLeft() / 1000) * 1000, false);

  function timerCmd(cmd, arg) {
    const now = Date.now();
    const { sw, cd } = timer;
    if (cmd === 'tab') timer.tab = arg === 'cd' ? 'cd' : 'sw';
    else if (cmd === 'sw-toggle') {
      if (sw.running) { sw.acc += now - sw.start; sw.running = false; } else { sw.start = now; sw.running = true; }
    } else if (cmd === 'sw-lap') {
      if (sw.running) sw.laps = [swElapsed(), ...sw.laps].slice(0, 20);
    } else if (cmd === 'sw-reset') {
      Object.assign(sw, { running: false, start: 0, acc: 0, laps: [] });
    } else if (cmd === 'cd-toggle') {
      if (cd.running) { cd.left = Math.max(0, cd.end - now); cd.running = false; } else {
        if (cd.left <= 0) cd.left = cd.total;
        cd.end = now + cd.left; cd.running = true;
      }
    } else if (cmd === 'cd-reset') {
      Object.assign(cd, { running: false, left: cd.total });
    } else if (cmd === 'cd-set-ms') {
      const ms = Math.min(24 * 3600000, Math.max(1000, Math.round(Number(arg) / 1000) * 1000));
      Object.assign(cd, { total: ms, left: ms, running: false });
    } else if (cmd === 'cd-set') {
      const ms = Math.min(24 * 3600000, Math.max(60000, Number(arg) * 60000));
      Object.assign(cd, { total: ms, left: ms, running: false });
    } else if (cmd === 'cd-add') {
      const ms = Number(arg) * 60000;
      const MAX = 24 * 3600000;
      if (cd.running) {
        cd.end = Math.min(now + MAX, Math.max(now + 1000, cd.end + ms));
        cd.total = Math.max(cd.total, cd.end - now);
      } else if (cd.left === cd.total) { // not started yet: this sets the duration
        cd.total = Math.min(MAX, Math.max(60000, cd.total + ms));
        cd.left = cd.total;
      } else { // paused part-way
        cd.left = Math.min(MAX, Math.max(1000, cd.left + ms));
        cd.total = Math.max(cd.total, cd.left);
      }
    }
    saveTimer();
    syncTimerTick();
    render();
  }

  // Alarm: a soft repeating chime made with Web Audio (no sound file needed).
  let alarm = null;
  function startAlarm() {
    stopAlarm();
    try {
      const ctx = new AudioContext();
      const beep = (t, f) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.5);
      };
      const ring = () => { const t = ctx.currentTime; beep(t, 880); beep(t + 0.18, 1175); beep(t + 0.36, 1568); };
      ring();
      const iv = setInterval(ring, 1400);
      alarm = { ctx, iv, stopAt: setTimeout(stopAlarm, 60000) };
    } catch { /* no audio device */ }
  }
  function stopAlarm() {
    if (!alarm) return;
    clearInterval(alarm.iv); clearTimeout(alarm.stopAt);
    alarm.ctx.close().catch(() => {});
    alarm = null;
  }

  function checkCountdown() {
    if (!timer.cd.running || timer.cd.end > Date.now()) return;
    Object.assign(timer.cd, { running: false, left: timer.cd.total }); // ready to run again
    saveTimer();
    startAlarm();
    showToast({ kind: 'timer-done' }, 60000);
  }

  // While a timer runs the numbers are patched in place; nothing ticks when both are stopped.
  let timerTick = null;
  function syncTimerTick() {
    if (timerRunning() && !timerTick) timerTick = setInterval(() => { checkCountdown(); patchTimer(); if (!timerRunning()) syncTimerTick(); }, 100);
    else if (!timerRunning() && timerTick) { clearInterval(timerTick); timerTick = null; }
  }

  function patchTimer() {
    const set = (id, t) => { const el = document.getElementById(id); if (el && el.textContent !== t) el.textContent = t; };
    set('swTime', fmtClock(swElapsed(), true));
    set('cdTime', cdText());
    const tm = document.getElementById('tMini');
    if (tm) set('tMini', timer.cd.running ? cdText() : fmtClock(swElapsed(), false));
    const cb = document.getElementById('cdBar');
    if (cb) cb.style.width = `${timer.cd.total ? (cdLeft() / timer.cd.total) * 100 : 0}%`;
  }

  // Custom countdown length, typed into the time itself: "7:30" (m:ss), "1:20:00" (h:mm:ss),
  // "45" (minutes), or with units "1h30", "90s", "2p", "1 giờ 15 phút".
  function parseDuration(text) {
    let t = String(text || '').trim().toLowerCase()
      .replace(/giờ|tiếng/g, 'h').replace(/phút/g, 'm').replace(/giây/g, 's')
      .replace(/[gt]/g, 'h').replace(/p/g, 'm').replace(/,/g, '.').replace(/\s+/g, '');
    if (!t) return 0;
    if (t.includes(':')) {
      const parts = t.split(':');
      if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return 0;
      return parts.reduce((acc, p) => acc * 60 + Number(p), 0) * 1000;
    }
    if (!/^(\d+(\.\d+)?[hms]?)+$/.test(t)) return 0;
    let ms = 0;
    let prev = '';
    for (const [, num, unit] of t.matchAll(/(\d+(?:\.\d+)?)([hms]?)/g)) {
      // a bare number after "1h" means minutes, after "5m" seconds, otherwise minutes
      const u = unit || (prev === 'h' ? 'm' : prev === 'm' ? 's' : 'm');
      ms += Number(num) * { h: 3600000, m: 60000, s: 1000 }[u];
      prev = u;
    }
    return ms;
  }
  let cdEditing = false;
  let cdDraft = '';
  function startCdEdit() {
    if (timer.cd.running) return;
    cdEditing = true;
    cdDraft = '';
    render();
  }
  function endCdEdit(apply) {
    if (!cdEditing) return true;
    if (apply) {
      const ms = parseDuration(cdDraft);
      if (!(ms >= 1000 && ms <= 24 * 3600000)) {
        const inp = document.getElementById('cdInput');
        if (inp) { inp.classList.remove('bad'); void inp.offsetWidth; inp.classList.add('bad'); }
        return false;
      }
      cdEditing = false;
      timerCmd('cd-set-ms', ms);
    } else {
      cdEditing = false;
      render();
    }
    if (!inside) leave(); // the mouse left while typing
    return true;
  }

  function timerPage() {
    const { sw, cd } = timer;
    const seg = `<div class="tseg">
      <button data-act="t-tab" data-arg="sw" class="${timer.tab === 'sw' ? 'on' : ''}">${icon('timer', 13)}Bấm giờ</button>
      <button data-act="t-tab" data-arg="cd" class="${timer.tab === 'cd' ? 'on' : ''}">${icon('hourglass', 13)}Đếm ngược</button></div>`;
    let body;
    if (timer.tab === 'sw') {
      const laps = sw.laps.slice(0, 3).map((t, i) => `<div class="lap"><span>Vòng ${sw.laps.length - i}</span><b>${fmtClock(t, true)}</b></div>`).join('');
      body = `<div class="trow">
          <div class="grow"><div class="tbig" id="swTime">${fmtClock(swElapsed(), true)}</div>${laps ? `<div class="laps">${laps}</div>` : '<div class="sub">Đồng hồ bấm giờ</div>'}</div>
          <div class="tbtns">
            ${sw.running
    ? `<button class="mbtn" data-act="t" data-arg="sw-lap" aria-label="Ghi vòng" title="Ghi vòng">${icon('flag', 19)}</button>`
    : `<button class="mbtn" data-act="t" data-arg="sw-reset" ${swElapsed() ? '' : 'disabled'} aria-label="Đặt lại" title="Đặt lại">${icon('reset', 19)}</button>`}
            <button class="mbtn big${sw.running ? '' : ' go'}" data-act="t" data-arg="sw-toggle" aria-label="${sw.running ? 'Tạm dừng' : 'Bắt đầu'}">${icon(sw.running ? 'pause' : 'play', 24)}</button>
          </div></div>`;
    } else {
      const fresh = !cd.running && cd.left === cd.total;
      const presets = `<div class="presets">${CD_PRESETS.map((m) => `<button class="chip-btn${cd.total === m * 60000 && fresh ? ' on' : ''}" data-act="t" data-arg="cd-set" data-min="${m}">${m}′</button>`).join('')}
        <button class="chip-btn${fresh && !CD_PRESETS.some((m) => m * 60000 === cd.total) ? ' on' : ''}" data-act="cd-edit" ${cd.running ? 'disabled' : ''}>Tự chọn</button></div>`;
      body = `<div class="trow">
          <div class="grow">
            <div class="tline"><button class="mbtn sm" data-act="t" data-arg="cd-add" data-min="-1" aria-label="Bớt 1 phút" title="Bớt 1 phút">${icon('minus', 16)}</button>
              ${cdEditing
    ? `<input class="tbig tinput" id="cdInput" value="${esc(cdDraft)}" placeholder="${esc(cdText())}" maxlength="12" spellcheck="false" autocomplete="off" aria-label="Thời gian đếm ngược">`
    : `<button class="tbig tset" id="cdTime" data-act="cd-edit" ${cd.running ? 'disabled' : ''} title="Bấm để nhập thời gian">${cdText()}</button>`}
              <button class="mbtn sm" data-act="t" data-arg="cd-add" data-min="1" aria-label="Thêm 1 phút" title="Thêm 1 phút">${icon('plus', 16)}</button></div>
            ${cdEditing
    ? '<div class="thint">Nhập: 7:30 · 1:20:00 · 45 (phút) · 90s · 1h30 — Enter để đặt, Esc để huỷ</div>'
    : `<div class="ctrack"><i id="cdBar" style="width:${cd.total ? (cdLeft() / cd.total) * 100 : 0}%"></i></div>`}
          </div>
          <div class="tbtns">
            <button class="mbtn" data-act="t" data-arg="cd-reset" ${fresh ? 'disabled' : ''} aria-label="Đặt lại" title="Đặt lại">${icon('reset', 19)}</button>
            <button class="mbtn big${cd.running ? '' : ' go'}" data-act="t" data-arg="cd-toggle" aria-label="${cd.running ? 'Tạm dừng' : 'Bắt đầu'}">${icon(cd.running ? 'pause' : 'play', 24)}</button>
          </div></div>
        ${presets}`;
    }
    return `<div class="page" data-page="2">${seg}${body}</div>`;
  }

  // what the hover view must be rebuilt for (the running numbers are patched, not rebuilt)
  const timerKey = () => `${timer.tab}|${timer.sw.running}|${!!swElapsed()}|${timer.sw.laps.length}|${timer.cd.running}|${timer.cd.total}|${timer.cd.left === timer.cd.total}|${cdEditing}`;

  // ---------- translation ----------
  // Main talks to the translation service; this page only holds the text and what came back.
  // Text is translated while it is typed. Only the result box is updated then, so typing is never
  // disturbed; other changes rebuild the page (trSet).
  // `from`: the detected language; `need`: languages whose pack the last attempt lacked;
  // `menu`: which language list is open, 'source' | 'target'
  const tr = { text: '', out: '', from: '', error: '', need: [], slow: false, menu: '', rev: 0 };
  let trOther = 'en'; // the last language used besides Vietnamese, for turning the direction around
  const trConf = () => (state.settings && state.settings.translate) || { source: 'auto', target: 'vi', packs: [], sizes: {}, download: null };
  const trHas = (l) => l === 'auto' || l === 'en' || trConf().packs.includes(l);
  const trMissing = () => [...new Set([trConf().source, trConf().target, ...tr.need])].filter((l) => !trHas(l));
  const trKey = () => `${trConf().source}|${trConf().target}|${trConf().packs.length}|${trConf().download ? trConf().download.langs.join() : ''}|${tr.rev}`;
  const trInput = () => document.getElementById('trIn');
  // the box being typed in, on the translate or the AI page
  const typingIn = () => (document.activeElement && ['trIn', 'aiIn'].includes(document.activeElement.id) ? document.activeElement : null);
  // stay open while typing there, even with the mouse elsewhere
  const typeHold = () => document.hasFocus() && !!typingIn();
  function trSet(patch) {
    Object.assign(tr, patch);
    tr.rev++;
    render();
    trPhonetic();
  }

  function trLangs(source, target) {
    if (target !== 'vi') trOther = target;
    else if (source !== 'vi' && source !== 'auto') trOther = source;
    state = { ...state, settings: { ...state.settings, translate: { ...trConf(), source, target } } };
    tr.need = [];
    sf.invoke('translate:langs', source, target);
  }

  let trTimer = null;
  let trRunning = false;
  let trAgain = false;

  /** Translates in `wait` ms. Typing doesn't put it off, so the result keeps up with the keys. */
  function trGo(wait = 0) {
    if (trTimer && wait) return;
    clearTimeout(trTimer);
    trTimer = setTimeout(() => { trTimer = null; trRun(); }, wait);
  }

  async function trRun() {
    if (trRunning) { trAgain = true; return; } // one at a time; then again with the newest text
    const { text } = tr;
    const { source, target } = trConf();
    if (!text.trim()) { Object.assign(tr, { out: '', from: '', error: '', need: [] }); trPatch(); return; }
    trRunning = true;
    const slow = setTimeout(() => { tr.slow = true; trPatch(); }, 350);
    const r = await sf.invoke('translate:run', text, source, target).catch(() => ({ ok: false, error: 'Không dịch được, hãy thử lại' }));
    clearTimeout(slow);
    trRunning = false;
    tr.slow = false;
    const stale = trAgain || text !== tr.text || `${source}|${target}` !== `${trConf().source}|${trConf().target}`;
    trAgain = false;
    if (stale) { trPatch(); trGo(); return; }
    if (r.ok && source === 'auto' && r.source === target) {
      // already in the language it should become: the user wants the other direction
      trLangs('auto', target === 'vi' ? trOther : 'vi');
      trPatch();
      trGo();
      return;
    }
    // a word or two can look like many languages: don't ask for a download because of a guess
    const guess = source === 'auto' && r.need && !r.need.includes(target) && text.trim().split(/\s+/).length < 4;
    Object.assign(tr, guess ? { need: [], error: '' } : { out: r.text || '', from: r.source || '', error: r.error || '', need: r.need || [] });
    trPatch();
  }

  // Pronunciation: a line under each text, for the selected word or else a short text as a whole, and
  // a button that reads it out with the voices of Windows. 'in' is the left box, 'out' the right one.
  const PH_CHARS = 60;
  const VOICE = { zh: 'zh-CN', 'zh-hant': 'zh-TW' };
  const said = { in: { key: '', word: '', text: '' }, out: { key: '', word: '', text: '' } };
  let trPicked = { side: '', text: '' };
  let speaking = null; // { side, utter }
  const trLang = (side) => (side === 'out' ? trConf().target : trConf().source === 'auto' ? tr.from : trConf().source);
  const trWhole = (side) => (side === 'out' ? tr.out : tr.text).trim();
  const trWord = (side) => (trPicked.side === side && trWhole(side).includes(trPicked.text) ? trPicked.text : '');
  const phLine = (side) => said[side].html || `${said[side].word ? `<b>${esc(said[side].word)}</b> ` : ''}${esc(said[side].text)}`;
  const sayBtn = (side) => {
    const on = speaking && speaking.side === side;
    return `<button class="mbtn sm say${on ? ' on' : ''}" data-act="tr-say" data-arg="${side}" title="${on ? 'Dừng đọc' : 'Nghe phát âm. Bôi đen một từ để nghe riêng từ đó'}" aria-label="${on ? 'Dừng đọc' : 'Nghe phát âm'}">${icon(on ? 'stop' : 'volume', 14)}</button>`;
  };

  /** Looks up the pronunciation of what is on screen now; does nothing if it is known already. */
  function trPhonetic() {
    for (const side of ['in', 'out']) {
      const word = trWord(side);
      const text = word || trWhole(side);
      const lang = trLang(side);
      const key = text && lang ? `${lang}|${word ? 1 : 0}|${text}` : '';
      if (key === said[side].key) continue;
      const show = (t) => {
        if (said[side].key !== key) return; // changed meanwhile
        Object.assign(said[side], { word: t ? word : '', text: t, html: '' });
        phPatch(side);
      };
      said[side].key = key;
      if (!key || text.length > PH_CHARS) show('');
      else sf.invoke('translate:phonetic', text, lang).then(show, () => show(''));
    }
  }

  function phPatch(side) {
    const line = content.querySelector(`.trph[data-side="${side}"]`);
    if (!line) return;
    line.innerHTML = phLine(side);
    trGrow();
  }

  function sayPatch() {
    content.querySelectorAll('.say').forEach((b) => { b.outerHTML = sayBtn(b.dataset.arg); });
  }

  function trVoice(lang) {
    const want = (VOICE[lang] || lang).toLowerCase();
    const all = speechSynthesis.getVoices();
    const tag = (v) => v.lang.toLowerCase().replace('_', '-');
    return all.find((v) => tag(v) === want) || all.find((v) => tag(v).split('-')[0] === want.split('-')[0]);
  }
  speechSynthesis.getVoices(); // the list is loaded on first use

  function trSay(side) {
    const again = speaking && speaking.side === side;
    speaking = null;
    speechSynthesis.cancel();
    const text = trWord(side) || trWhole(side);
    const lang = trLang(side) || 'en';
    if (again || !text) { sayPatch(); return; }
    const voice = trVoice(lang);
    if (!voice) {
      said[side].html = `Máy chưa có giọng đọc cho ${esc(TR_LANGS[lang].replace(/^T/, 't'))}. <button data-act="tr-voice">Thêm trong Windows</button>`;
      sayPatch();
      phPatch(side);
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.voice = voice;
    utter.lang = voice.lang;
    utter.rate = 0.9; // a little slower, to hear the sounds
    const mine = { side, utter };
    utter.onend = utter.onerror = () => { if (speaking === mine) { speaking = null; sayPatch(); } };
    speaking = mine;
    if (said[side].html) { said[side].html = ''; phPatch(side); }
    speechSynthesis.speak(utter);
    sayPatch();
  }

  // the word selected in either box
  let pickTimer = null;
  document.addEventListener('selectionchange', () => {
    clearTimeout(pickTimer);
    pickTimer = setTimeout(() => {
      if (mode() !== 'hover' || page !== 3) return;
      const i = trInput();
      let side = '';
      let text = '';
      if (i && document.activeElement === i) { side = 'in'; text = i.value.slice(i.selectionStart, i.selectionEnd); } else {
        const s = getSelection();
        const box = s.rangeCount && s.anchorNode && s.anchorNode.parentElement && s.anchorNode.parentElement.closest('.trtext');
        if (box) { side = 'out'; text = String(s); }
      }
      text = text.trim();
      trPicked = text && text !== trWhole(side) ? { side, text } : { side: '', text: '' };
      trPhonetic();
    }, 200);
  });

  // The two boxes are one line high until there is something to read, then grow with the text.
  const TR_SLIM = 44;
  const TR_OPEN = 84;
  const TR_MAX = 138;
  let trH = TR_SLIM;

  /** Sets the height of the two boxes. While typing they only grow, so the island doesn't bob. */
  function trFit(typing) {
    const pair = content.querySelector('.trpair');
    if (!pair) return;
    const natural = (el) => {
      const top = el.scrollTop;
      el.style.height = el === trInput() ? '0' : 'auto'; // a textarea has no natural height of its own
      const h = el.scrollHeight;
      el.style.height = '';
      el.scrollTop = top;
      return h;
    };
    const msg = pair.querySelector('.trmsg');
    const out = pair.querySelector('.trtext');
    // the pronunciation takes its room from the text above it
    const line = (side) => {
      const el = pair.querySelector(`.trph[data-side="${side}"]`);
      const h = el && el.childNodes.length ? el.offsetHeight : 0;
      if (el) el.parentElement.style.setProperty('--ph', `${h}px`);
      return h;
    };
    const lines = [line('in'), line('out')];
    let h = TR_SLIM;
    if (tr.text) h = typing && trH === TR_MAX ? TR_MAX : Math.max(TR_OPEN, typing ? trH : 0, natural(trInput()) + lines[0], out ? natural(out) + lines[1] : 0);
    if (msg) h = Math.max(h, natural(msg));
    trH = Math.min(TR_MAX, h);
    pair.style.height = `${trH}px`;
    pair.classList.toggle('slim', !tr.text);
  }

  /** Same, and resizes the island to match without a redraw (which typing would hold back). */
  function trGrow() {
    const before = trH;
    trFit(true);
    if (trH !== before && page === 3) fitSlide();
  }

  /** Resizes the open island to its page after something on it changed height. */
  function fitSlide() {
    if (mode() !== 'hover') return;
    const h = slideHeight();
    const before = parseFloat(pill.style.height);
    if (h === before) return;
    pill.classList.toggle('shrinking', h < before);
    content.style.height = `${h}px`;
    pill.style.height = `${h}px`;
    sizeWindow(parseFloat(pill.style.width), h, PAD_BIG);
  }

  /** Shows the current result without touching the box being typed in. */
  function trPatch() {
    const box = content.querySelector('.trbox.out');
    if (!box) return;
    const old = box.querySelector('.trtext');
    const top = old ? old.scrollTop : 0;
    box.innerHTML = trResult();
    const now = box.querySelector('.trtext');
    if (now) now.scrollTop = top;
    const [from, to] = content.querySelectorAll('.trpick span');
    from.textContent = trSourceName();
    to.textContent = TR_LANGS[trConf().target];
    trGrow();
    trPhonetic();
  }

  const trSourceName = () => {
    const { source } = trConf();
    return source !== 'auto' ? TR_LANGS[source] : tr.from ? `${TR_LANGS[tr.from]} (phát hiện)` : 'Phát hiện ngôn ngữ';
  };

  // Turns the direction around. A translation already on screen changes places with its source,
  // so going back and forth costs nothing.
  function trSwap() {
    const { source, target } = trConf();
    let back = source === 'auto' ? tr.from || (target === 'vi' ? trOther : 'vi') : source;
    if (back === target) back = target === 'vi' ? trOther : 'vi';
    trLangs(target, back);
    trSet(tr.out ? { text: tr.out, out: tr.text, from: '', error: '', menu: '' } : { error: '', from: '', menu: '' });
  }

  function trPick(id) {
    let { source, target } = trConf();
    const before = `${source}|${target}`;
    // picking the language of the other side means: turn it around
    if (source !== 'auto' && id === (tr.menu === 'source' ? target : source)) { trSwap(); return; }
    if (tr.menu === 'target') target = id;
    else {
      source = id;
      if (source === target) target = target === 'vi' ? trOther : 'vi';
    }
    tr.menu = '';
    trLangs(source, target);
    // a translation on screen no longer matches the new languages
    trSet({});
    if (tr.text.trim() && before !== `${source}|${target}`) trGo();
  }

  async function trInstall() {
    const langs = trMissing();
    trSet({ error: '' });
    const r = await sf.invoke('translate:install', langs).catch(() => ({ ok: false, error: 'Không tải được, hãy thử lại' }));
    trSet({ error: r.error || '' });
    if (r.ok && r.done) trGo(); // what the user was about to translate
  }

  function patchDownload(d) {
    const pct = `${Math.floor((d.done / d.total) * 100)}%`;
    const b = document.getElementById('trDl');
    if (!b) return;
    b.style.width = pct;
    document.getElementById('trDlPct').textContent = pct;
  }
  sf.on('translate:progress', (d) => {
    if (trConf().download) Object.assign(trConf().download, d); // kept for the next rebuild
    patchDownload(d);
  });

  async function trAct(act, el) {
    if (act === 'tr-clear') {
      clearTimeout(trTimer);
      trTimer = null;
      trSet({ text: '', out: '', from: '', error: '', need: [] });
      if (trInput()) trInput().focus({ preventScroll: true });
    } else if (act === 'tr-copy') {
      await sf.invoke('clipboard:write', tr.out);
      const b = content.querySelector('[data-act="tr-copy"]');
      if (b) { b.innerHTML = icon('check', 14); setTimeout(() => { if (b.isConnected) b.innerHTML = icon('copy', 14); }, 1300); }
    } else if (act === 'tr-install') trInstall();
    else if (act === 'tr-say') trSay(el.dataset.arg);
    else if (act === 'tr-voice') sf.invoke('voices:add');
    else if (act === 'tr-cancel') sf.invoke('translate:cancel');
    else if (act === 'tr-swap') trSwap();
    else if (act === 'tr-menu') trSet({ menu: tr.menu === el.dataset.arg ? '' : el.dataset.arg });
    else if (act === 'tr-lang') trPick(el.dataset.arg);
    else if (act === 'tr-clip') {
      const text = await sf.invoke('clipboard:read');
      if (!text.trim()) { trSet({ out: '', error: 'Clipboard không có văn bản', menu: '' }); return; }
      trSet({ text, menu: '' });
      trGo();
    }
  }

  const mb = (n) => `${Math.round(n / 1e6)} MB`;

  /** The right-hand box: a download to make, its progress, an error or the translation. */
  function trResult() {
    const missing = trMissing();
    const { download: dl, sizes } = trConf();
    const names = (langs) => langs.map((l) => TR_LANGS[l]).join(' và ');
    const pct = dl ? `${Math.floor((dl.done / dl.total) * 100)}%` : '';
    return dl ? `<div class="trmsg"><span>Đang tải gói ${names(dl.langs)}… <b id="trDlPct">${pct}</b></span><div class="ctrack"><i id="trDl" style="width:${pct}"></i></div><button class="btn" data-act="tr-cancel">Huỷ</button></div>`
        : missing.length ? `<div class="trmsg${tr.error ? ' bad' : ''}"><span>${tr.error ? esc(tr.error) : `Cần gói ${names(missing)}. Chỉ tải một lần, sau đó dịch không cần Internet.`}</span><button class="btn primary" data-act="tr-install">${icon('download', 14)}${tr.error ? 'Thử lại' : 'Tải'} ${mb(missing.reduce((n, l) => n + sizes[l], 0))}</button></div>`
          : tr.error ? `<div class="trmsg bad"><span>${esc(tr.error)}</span></div>`
            : tr.out ? `<div class="trtext${tr.slow ? ' slow' : ''}">${esc(tr.out)}</div><button class="mbtn sm" data-act="tr-copy" title="Sao chép bản dịch" aria-label="Sao chép bản dịch">${icon('copy', 14)}</button>${sayBtn('out')}<div class="trph" data-side="out">${phLine('out')}</div>`
              : `<div class="trhint">${tr.slow ? 'Đang dịch…' : 'Bản dịch'}</div>`;
  }

  function translatePage() {
    const c = trConf();
    const pick = (which, name, label) => `<button class="trpick${tr.menu === which ? ' on' : ''}" data-act="tr-menu" data-arg="${which}" title="${label}" aria-expanded="${tr.menu === which}"><span>${name}</span>${icon(tr.menu === which ? 'chevUp' : 'chevDown', 14)}</button>`;
    const head = `<div class="trgrid">${pick('source', trSourceName(), 'Dịch từ')}
      <button class="mbtn sm" data-act="tr-swap" title="Đảo chiều dịch" aria-label="Đảo chiều dịch">${icon('swap', 16)}</button>
      ${pick('target', TR_LANGS[c.target], 'Dịch sang')}</div>`;
    if (tr.menu) {
      const list = Object.entries(tr.menu === 'source' ? { auto: 'Phát hiện', ...TR_LANGS } : TR_LANGS);
      return `<div class="page" data-page="3">${head}<div class="trmenu">${list.map(([id, name]) => `<button class="chip-btn${c[tr.menu] === id ? ' on' : ''}" data-act="tr-lang" data-arg="${id}" title="${trHas(id) ? '' : `Cần tải gói ${mb(c.sizes[id])}`}">${name}${trHas(id) ? '' : icon('download', 11)}</button>`).join('')}</div></div>`;
    }
    return `<div class="page" data-page="3">${head}
      <div class="trgrid trpair${tr.text ? '' : ' slim'}" style="height:${trH}px">
        <div class="trbox"><textarea id="trIn" spellcheck="false" placeholder="Nhập hoặc dán văn bản" aria-label="Văn bản cần dịch">\n${esc(tr.text)}</textarea>
          <button class="mbtn sm" data-act="tr-clear" title="Xoá" aria-label="Xoá">${icon('x', 14)}</button>${sayBtn('in')}<div class="trph" data-side="in">${phLine('in')}</div></div>
        <i></i>
        <div class="trbox out" aria-live="polite">${trResult()}</div>
      </div>
      <div class="tractions">
        <button class="btn" data-act="tr-clip" title="Lấy văn bản vừa sao chép và dịch">${icon('clipboard', 14)}Dịch clipboard</button>
      </div></div>`;
  }

  // ---------- questions to an AI ----------
  // Main talks to Ollama on this PC, or to a service on the Internet the user has picked. The conversation lives here only: it is never saved, and is gone when
  // Pisland quits. While an answer comes in only its own element is updated (aiPatch).
  // `log`: { role, content, pics?, error?, cut? }, or { role: 'note' } where the AI was changed to a service;
  // `info`: what main says about Ollama, its models, and `cloud`, the services
  // `pics`: pictures pasted for the next question, { data (base64 JPEG), thumb (data URL), w, h }
  const ai = { info: null, text: '', pics: [], note: '', log: [], busy: false, thinking: false, id: 0, menu: false, starting: false, asked: '', warmed: '', at: 0, rev: 0 };
  const aiInput = () => document.getElementById('aiIn');
  const aiKey = () => `${ai.rev}|${ai.busy}`;
  // { name, label, vision, thinking, provider? }. A service is only used when it is the one picked, never
  // because Ollama is off: the question would leave this PC.
  const aiCloud = () => (ai.info ? ai.info.cloud.filter((c) => c.ready).map((c) => ({ provider: c.provider, company: c.company, name: c.model, label: `${c.label} · ${c.name || c.model}`, vision: c.vision, thinking: false })) : []);
  const aiLocal = () => (ai.info && ai.info.status === 'ok' ? ai.info.models.map((m) => ({ ...m, label: m.name })) : []);
  const aiModel = () => {
    if (!ai.info) return null;
    if (ai.info.provider) return aiCloud().find((c) => c.provider === ai.info.provider) || null;
    const local = aiLocal();
    return local.find((m) => m.name === ai.info.model) || local[0] || null;
  };
  function aiSet(patch) {
    Object.assign(ai, patch);
    ai.rev++;
    render();
  }

  /** Looks up Ollama's models, at most every 5 s while the page is open. */
  async function aiCheck(force) {
    if (!force && Date.now() - ai.at < 5000) return;
    ai.at = Date.now();
    const info = await sf.invoke('ai:state').catch(() => null);
    if (info && JSON.stringify(info) !== JSON.stringify(ai.info)) aiSet({ info });
  }

  sf.on('ai:changed', () => aiCheck(true));

  function aiWarm() {
    const m = aiModel();
    if (!m || m.provider || ai.busy || (ai.warmed === m.name && Date.now() - ai.warmAt < 240_000)) return;
    ai.warmed = m.name;
    ai.warmAt = Date.now(); // Ollama unloads a model after 5 idle minutes
    sf.invoke('ai:warm', m.name);
  }

  const AI_PICS = 3; // per question: more would crowd the text out of the model's window
  const AI_PIXELS = 1.1e6;
  const aiBlind = () => ai.pics.length > 0 && !!aiModel() && !aiModel().vision;
  const aiCanSend = () => !!(ai.text.trim() || ai.pics.length) && !!aiModel() && !aiBlind();

  /** A pasted picture as the model gets it (scaled down, JPEG) and as the island shows it. */
  async function aiPicture(file) {
    const bmp = await createImageBitmap(file);
    const draw = (scale, quality) => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; // JPEG has no transparency
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return { url: c.toDataURL('image/jpeg', quality), w: c.width, h: c.height };
    };
    try {
      const full = draw(Math.min(1, Math.sqrt(AI_PIXELS / (bmp.width * bmp.height)), 2400 / Math.max(bmp.width, bmp.height)), 0.92);
      const small = draw(Math.min(1, 340 / bmp.width, 240 / bmp.height), 0.85); // shown at half this size
      return { data: full.url.slice(full.url.indexOf(',') + 1), thumb: small.url, w: small.w, h: small.h };
    } finally { bmp.close(); }
  }

  let aiAdding = Promise.resolve(); // Enter right after a paste waits for the picture
  function aiPaste(files) {
    aiAdding = aiAdding.then(async () => {
      const pics = [...ai.pics];
      let note = '';
      for (const f of files) {
        if (!f.type.startsWith('image/')) { note = 'Chỉ dán được ảnh vào đây'; continue; }
        if (pics.length >= AI_PICS) { note = `Mỗi câu hỏi gửi được tối đa ${AI_PICS} ảnh`; break; }
        try { pics.push(await aiPicture(f)); } catch { note = 'Không mở được ảnh này'; }
      }
      aiSet({ pics, note });
      if (aiInput()) aiInput().focus({ preventScroll: true });
      aiWarm();
    });
  }

  async function aiSend() {
    await aiAdding;
    const q = ai.text.trim();
    const m = aiModel();
    if (ai.busy || !aiCanSend()) return;
    if (!m.provider && ai.info.model !== m.name) { // stay with this model when another one is added to Ollama
      ai.info.model = m.name;
      sf.invoke('ai:set', { provider: '', model: m.name, think: ai.info.think });
    }
    // what was said to one AI is not passed on to a service the user turns to later
    if (m.provider && ai.asked !== m.provider && ai.log.length) ai.log.push({ role: 'note', content: `Từ đây ${m.company} trả lời. Phần phía trên không được gửi đi.` });
    ai.asked = m.provider || '';
    const id = ++ai.id;
    const answer = { role: 'assistant', content: '' };
    ai.log.push({ role: 'user', content: q, pics: ai.pics }, answer);
    aiSet({ text: '', pics: [], note: '', busy: true, thinking: false, menu: false });
    aiScroll(true);
    const messages = ai.log.slice(ai.log.findLastIndex((x) => x.role === 'note') + 1).filter((x) => (x.content || (x.pics && x.pics.length)) && !x.error).map(({ role, content: c, pics }) => ({
      role,
      content: c || 'Hãy xem ảnh và cho biết nội dung chính.',
      ...(m.vision && pics && pics.length ? { images: pics.map((p) => p.data) } : {}),
    }));
    const r = await sf.invoke('ai:ask', id, { provider: m.provider || '', model: m.name, think: m.thinking ? !!ai.info.think : undefined, messages })
      .catch(() => ({ ok: false, error: 'Không hỏi được AI, hãy thử lại' }));
    if (id !== ai.id) return; // the conversation was cleared meanwhile
    ai.warmAt = Date.now();
    if (!r.ok) { answer.error = r.error; aiCheck(true); }
    else if (r.cut) answer.cut = true;
    else if (r.stopped) answer.stopped = true;
    else if (!answer.content) answer.error = 'AI không trả lời, hãy thử hỏi lại';
    const near = aiNearEnd();
    aiSet({ busy: false, thinking: false });
    if (near) aiScroll(true);
    if (r.stopped) return;
    if (minimized()) { if (!hovered) { unread = true; render(); } } else if (!hovered || page !== 4) showToast({ kind: 'ai', text: r.ok ? answer.content : r.error, bad: !r.ok }, 7000);
  }

  sf.on('ai:delta', (d) => {
    if (d.id !== ai.id || !ai.busy) return;
    const answer = ai.log[ai.log.length - 1];
    answer.content += d.text;
    ai.thinking = d.thinking;
    const el = document.getElementById('aiLast');
    if (!el) return;
    const near = aiNearEnd();
    el.innerHTML = aiAnswer(answer, true);
    if (page === 4) fitSlide();
    if (near) aiScroll(true);
  });

  const aiLogBox = () => document.getElementById('aiLog');
  // reading further up is not disturbed by new text at the end
  const aiNearEnd = () => { const b = aiLogBox(); return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 40; };
  function aiScroll(end) { const b = aiLogBox(); if (b && end) b.scrollTop = b.scrollHeight; }

  /** The input is one line high until there is more to show. */
  function aiFit() {
    const el = aiInput();
    if (!el) return;
    const top = el.scrollTop;
    el.style.height = '0';
    el.style.height = `${Math.min(104, Math.max(44, ai.text ? el.scrollHeight : 0))}px`;
    el.scrollTop = top;
  }

  async function aiAct(act, el) {
    if (act === 'ai-send') aiSend();
    else if (act === 'ai-stop') sf.invoke('ai:stop');
    else if (act === 'ai-new') {
      sf.invoke('ai:stop');
      ai.id++;
      aiSet({ log: [], note: '', busy: false, thinking: false });
      if (aiInput()) aiInput().focus({ preventScroll: true });
    } else if (act === 'ai-unpic') {
      aiSet({ pics: ai.pics.filter((_, i) => i !== Number(el.dataset.arg)), note: '' });
      if (aiInput()) aiInput().focus({ preventScroll: true });
    } else if (act === 'ai-menu') aiSet({ menu: !ai.menu });
    else if (act === 'ai-model' || act === 'ai-think') {
      const provider = el.dataset.provider || '';
      const info = { ...ai.info, ...(act === 'ai-think' ? { think: !ai.info.think } : provider ? { provider } : { provider, model: el.dataset.arg }) };
      sf.invoke('ai:set', { provider: info.provider, model: info.model, think: info.think });
      aiSet({ info, menu: false });
    } else if (act === 'ai-cloud') {
      sf.invoke('open:panel', 'settings-ai');
      ai.menu = false;
    } else if (act === 'ai-copy') {
      const m = ai.log[Number(el.dataset.arg)];
      if (!m) return;
      await sf.invoke('clipboard:write', m.content);
      el.innerHTML = icon('check', 13);
      setTimeout(() => { if (el.isConnected) el.innerHTML = icon('copy', 13); }, 1300);
    } else if (act === 'ai-url') sf.invoke('open:url', el.dataset.url);
    else if (act === 'ai-launch') {
      aiSet({ starting: true });
      await sf.invoke('ai:launch').catch(() => false);
      ai.starting = false;
      ai.info = null;
      await aiCheck(true);
    } else if (act === 'ai-open') {
      toast = null;
      clearTimeout(toastTimer);
      hovered = true;
      setPage(4);
      render();
      aiScroll(true);
    }
  }

  function aiAnswer(m, live) {
    const wait = `<div class="aiwait"><i></i><i></i><i></i><span>${ai.thinking ? 'Đang suy nghĩ…' : ''}</span></div>`;
    return `${m.content ? SF.markdown(m.content) : live ? wait : ''}${m.error ? `<p class="aibad">${esc(m.error)}</p>` : ''}${m.cut ? '<p class="ainote">Câu trả lời bị cắt vì quá dài. Gõ “tiếp tục” để xem tiếp.</p>' : ''}${m.stopped ? '<p class="ainote">Đã dừng</p>' : ''}`;
  }

  function aiPage() {
    const m = aiModel();
    const status = ai.info && ai.info.status;
    const last = ai.log.length - 1;
    const log = ai.log.length ? `<div class="ailog${ai.menu || ai.pics.length ? ' short' : ''}" id="aiLog">${ai.log.map((x, i) => (x.role === 'note' ? `<div class="aiswitch">${esc(x.content)}</div>` : x.role === 'user'
      ? `${x.pics && x.pics.length ? `<div class="aisent">${x.pics.map((p) => `<img src="${p.thumb}" width="${Math.round(p.w / 2)}" height="${Math.round(p.h / 2)}" alt="Ảnh đã gửi" draggable="false">`).join('')}</div>` : ''}${x.content ? `<div class="aiq">${esc(x.content)}</div>` : ''}`
      : `<div class="aia"><div class="aitext"${i === last ? ' id="aiLast"' : ''}>${aiAnswer(x, ai.busy && i === last)}</div>${x.content && !(ai.busy && i === last) ? `<button class="mbtn sm" data-act="ai-copy" data-arg="${i}" title="Sao chép câu trả lời" aria-label="Sao chép câu trả lời">${icon('copy', 13)}</button>` : ''}</div>`)).join('')}</div>` : '';
    const chip = (x) => `<button class="chip-btn${m && x.name === m.name && x.provider === m.provider ? ' on' : ''}" data-act="ai-model" data-arg="${esc(x.name)}" data-provider="${x.provider || ''}"${x.provider ? ` title="Câu hỏi được gửi tới ${esc(x.company)}"` : ' title="Chạy trên máy này"'}>${x.provider ? icon('cloud', 13) : ''}${esc(x.label)}</button>`;
    const cloudChips = `${aiCloud().map(chip).join('')}<button class="chip-btn" data-act="ai-cloud" title="Kết nối ChatGPT, Gemini hoặc Claude trong Cài đặt">${icon('plus', 13)}AI cloud</button>`;
    // the service picked has lost its key or its session: say so, never answer with another AI instead
    const gone = ai.info && ai.info.provider && !m && ai.info.cloud.find((c) => c.provider === ai.info.provider);
    const setup = gone ? [`${gone.label} chưa kết nối`, gone.login ? 'Hãy đăng nhập lại, hoặc chọn AI khác bên dưới.' : 'Hãy thêm lại API key, hoặc chọn AI khác bên dưới.', `<button class="btn primary" data-act="ai-cloud">${gone.login ? 'Đăng nhập' : 'Mở Cài đặt'}</button>`] : ai.info && !ai.info.provider && {
      off: ['Ollama đang tắt', 'Pisland dùng Ollama để chạy AI trên máy này.', `<button class="btn primary" data-act="ai-launch"${ai.starting ? ' disabled' : ''}>${icon('play', 13)}${ai.starting ? 'Đang bật…' : 'Bật Ollama'}</button>`],
      missing: ['Chưa có Ollama', 'Cài Ollama (miễn phí) để chạy AI ngay trên máy này.', `<button class="btn primary" data-act="ai-url" data-url="https://ollama.com/download">${icon('download', 14)}Trang tải Ollama</button>`],
      empty: ['Ollama chưa có model nào', 'Mở Terminal và chạy: ollama pull qwen3.5:9b', `<button class="btn" data-act="ai-url" data-url="https://ollama.com/library">${icon('open', 14)}Xem các model</button>`],
    }[status];
    if (setup) {
      return `<div class="page" data-page="4">${log}<div class="row aisetup"><div class="badge blue">${icon('ai', 20)}</div><div class="grow"><div class="title">${setup[0]}</div><div class="sub">${setup[1]}</div></div>${setup[2]}</div><div class="aimenu">${aiLocal().map(chip).join('')}${cloudChips}</div></div>`;
    }
    const menu = ai.menu && ai.info ? `<div class="aimenu">${aiLocal().map(chip).join('')}${cloudChips}</div>` : '';
    const pics = ai.pics.length ? `<div class="aipics">${ai.pics.map((p, i) => `<div><img src="${p.thumb}" alt="Ảnh sẽ gửi" draggable="false"><button data-act="ai-unpic" data-arg="${i}" title="Bỏ ảnh này" aria-label="Bỏ ảnh này">${icon('x', 11)}</button></div>`).join('')}</div>` : '';
    const note = aiBlind() ? `${m.label} không đọc được ảnh, hãy chọn model khác` : ai.note;
    const hint = ai.pics.length ? 'Hỏi về ảnh này…' : ai.log.length ? 'Hỏi tiếp…' : m && m.vision ? 'Hỏi AI, hoặc dán ảnh vào đây…' : m && m.provider ? 'Hỏi AI…' : 'Hỏi AI trên máy của bạn…';
    return `<div class="page" data-page="4">${log}
      <div class="aibox">${pics}${note ? `<div class="aiwarn">${esc(note)}</div>` : ''}<textarea id="aiIn" rows="1" spellcheck="false" placeholder="${hint}" aria-label="Câu hỏi cho AI">\n${esc(ai.text)}</textarea>
        ${ai.busy ? `<button class="mbtn sm go" data-act="ai-stop" title="Dừng" aria-label="Dừng">${icon('stop', 15)}</button>` : `<button class="mbtn sm go" id="aiSend" data-act="ai-send" title="Gửi (Enter)" aria-label="Gửi"${aiCanSend() ? '' : ' disabled'}>${icon('up', 15)}</button>`}</div>
      ${menu}
      <div class="tractions">
        <button class="btn aimodel" data-act="ai-menu" title="${m && m.provider ? `Câu hỏi được gửi tới ${esc(m.company)}. Bấm để đổi` : 'Chọn AI'}"${ai.info ? '' : ' disabled'}>${m && m.provider ? icon('cloud', 14) : ''}<span>${m ? esc(m.label) : 'Đang tìm model…'}</span>${icon(ai.menu ? 'chevUp' : 'chevDown', 13)}</button>
        ${m && m.thinking ? `<button class="btn${ai.info.think ? ' sel' : ''}" data-act="ai-think" aria-pressed="${!!ai.info.think}" title="AI suy nghĩ trước khi trả lời: chậm hơn, hợp với câu khó">${icon('bulb', 14)}Nghĩ kỹ</button>` : ''}
        ${m && m.provider === 'chatgpt' ? `<button class="btn" data-act="ai-url" data-url="https://chatgpt.com/settings/usage" title="Đang dùng gói ChatGPT của bạn. Bấm để xem và quản lý hạn mức">${icon('open', 14)}Hạn mức</button>` : ''}
        ${ai.log.length ? `<button class="btn" data-act="ai-new" title="Xoá hội thoại này và bắt đầu lại">${icon('plus', 14)}Mới</button>` : ''}
      </div></div>`;
  }

  const views = {
    // Nothing going on: just the time and date, small enough to sit over a browser's tab strip.
    idle() {
      return {
        key: 'idle',
        compact: true,
        w: 118,
        h: 26,
        r: 13,
        html: `<div class="idle timeonly"><span class="clock" id="clock">${clock()}</span><span class="date" id="date">${dateText()}</span></div>`,
      };
    },

    // A stopwatch or countdown is running: its time, in place of the clock.
    timer() {
      const cd = timer.cd.running;
      return {
        key: `timer|${cd}`,
        compact: true,
        w: 124,
        h: 30,
        r: 15,
        html: `<div class="idle tmini${cd ? ' cd' : ''}">${icon(cd ? 'hourglass' : 'timer', 14)}<span id="tMini">${cd ? cdText() : fmtClock(swElapsed(), false)}</span></div>`,
      };
    },

    transfer() {
      const a = aggregate();
      const t = transfers[0];
      const name = transfers.length > 1 ? `${transfers.length} file đang chuyển` : t.name;
      const dirIcon = t.direction === 'in' ? 'down' : 'up';
      return {
        key: `transfer|${name}|${t.direction}`,
        compact: true,
        w: 360,
        h: 58,
        r: 29,
        bar: a.pct,
        html: `<div class="transfer">
          <div class="badge blue" style="width:36px;height:36px;border-radius:11px">${icon(dirIcon, 18)}</div>
          <div class="grow"><div class="title">${esc(name)}</div><div class="sub" id="tsub">${esc(transferSub(a))}</div></div>
          ${ring(a.pct)}
        </div>`,
      };
    },

    // Expanded: two sliding pages — 0 = send files, 1 = Spotify / now playing.
    hover() {
      const w = who();
      const on = state.devices.slice().sort((x, y) => y.online - x.online).slice(0, 4);
      const mOn = musicOn();
      const hasVol = mOn && media.volume >= 0;
      const hasTime = mOn && media.duration > 0;
      const musicKey = mOn
        ? `${media.title}|${media.artist}|${media.art.length}|${hasVol}|${hasTime}|${media.canPrev}|${media.canNext}|${media.canSeek}`
        : `off|${state.settings && state.settings.showMedia === false}`;
      const label = !mOn || media.isSpotify ? 'Spotify' : 'Nhạc';
      return {
        key: `hover|${w.text}|${state.qr.length}|${state.url}|${on.map((d) => d.id + d.online + d.name).join()}|${transfers.length}|${musicKey}|${timerKey()}|${trKey()}|${aiKey()}`,
        w: page >= 3 ? 600 : 440, // two boxes side by side, or room to read an answer
        h: 'slide',
        r: 30,
        html: `<div class="slide">
          <div class="tabsbar">
            <div class="seg2" id="seg"><i class="thumb" id="segThumb"></i>
              <button data-act="page" data-page="0" class="${page === 0 ? 'on' : ''}" title="Gửi file">${icon('up', 14)}<span class="lbl">Gửi file</span></button>
              <button data-act="page" data-page="1" class="${page === 1 ? 'on' : ''}" title="${label}">${icon('music', 14)}<span class="lbl">${label}</span>${mOn && media.status === 'playing' ? eqHtml() : ''}</button>
              <button data-act="page" data-page="2" class="${page === 2 ? 'on' : ''}" title="Bấm giờ · Đếm ngược">${icon('timer', 14)}<span class="lbl">Hẹn giờ</span>${timerRunning() ? '<i class="tdot"></i>' : ''}</button>
              <button data-act="page" data-page="3" class="${page === 3 ? 'on' : ''}" title="Dịch">${icon('translate', 14)}<span class="lbl">Dịch</span></button>
              <button data-act="page" data-page="4" class="${page === 4 ? 'on' : ''}" title="Hỏi AI">${icon('ai', 15)}<span class="lbl">Hỏi AI</span>${ai.busy ? '<i class="tdot"></i>' : ''}</button>
            </div>
            <button class="mini-btn" data-act="minimize" title="Thu nhỏ đảo">${icon('chevUp', 15)}</button>
          </div>
          <div class="viewport" id="viewport">
            <div class="strack" id="strack" style="transform:translateX(${-page * 100}%)">${filesPage(on)}${musicPage(hasVol, hasTime)}${timerPage()}${translatePage()}${aiPage()}</div>
          </div>
        </div>`,
      };
    },

    drag() {
      const on = online();
      if (!on.length) {
        return {
          key: 'drag|none',
          w: 400,
          h: 150,
          r: 30,
          html: `<div class="drop"><div class="row"><div class="qr" style="width:96px;height:96px">${state.qr ? `<img src="${state.qr}" alt="QR">` : ''}</div>
            <div class="grow"><div class="title">Chưa có thiết bị nào kết nối</div><div class="sub" style="white-space:normal">Quét mã QR bằng điện thoại, hoặc nối máy tính khác trong cửa sổ Pisland, rồi kéo file vào lại.</div></div></div></div>`,
        };
      }
      const targets = on.length > 1 ? [...on.slice(0, 3), { id: 'all', name: 'Tất cả' }] : on;
      return {
        key: `drag|${targets.map((t) => t.id).join()}`,
        w: Math.max(360, targets.length * 112 + 32),
        h: 140,
        r: 30,
        html: `<div class="drop"><div class="title">Thả để gửi${on.length === 1 ? ` tới ${esc(on[0].name)}` : ''}</div>
          <div class="targets">${targets.map((t) => `<div class="target${on.length === 1 ? ' hot' : ''}" data-target="${esc(t.id)}">${icon(t.id === 'all' ? 'send' : t.kind === 'pc' ? 'pc' : 'phone', 20)}<span>${esc(t.name)}</span></div>`).join('')}</div></div>`,
      };
    },

    // Minimized: a thin handle at the top edge. It fills with progress during transfers
    // and glows when something arrived.
    mini() {
      const a = transfers.length ? aggregate() : null;
      return {
        key: `mini|${unread}|${!!a}|${playing()}`,
        w: 84,
        h: 10,
        r: 5,
        compact: true,
        html: `<div class="mini${unread ? ' unread' : ''}${playing() ? ' playing' : ''}">${a ? `<i class="mfill" id="miniFill" style="width:${a.pct * 100}%"></i>` : ''}</div>`,
      };
    },

    miniHover() {
      const a = transfers.length ? aggregate() : null;
      let label = 'Mở đảo';
      if (a) label = `${Math.round(a.pct * 100)}% · đang chuyển`;
      else if (unread) label = 'Có mục mới';
      else if (playing()) label = media.title;
      return {
        key: `miniHover|${label}|${unread}`,
        w: Math.min(260, Math.max(150, 70 + label.length * 6.5)),
        h: 28,
        r: 14,
        compact: true,
        html: `<div class="mini-hover" data-act="restore" title="Mở rộng đảo (chuột phải để xem thêm)">
          ${unread ? '<i class="udot"></i>' : icon('chevDown', 14)}<span id="miniLabel">${esc(label)}</span></div>`,
      };
    },

    pair() {
      const p = state.pending[0];
      return {
        key: `pair|${p.id}`,
        w: 420,
        h: 112,
        r: 30,
        html: `<div class="toast"><div class="row">
            <div class="badge amber">${icon('phone', 20)}</div>
            <div class="grow"><div class="title">${esc(p.name)} muốn kết nối</div><div class="sub">Địa chỉ ${esc(p.ip)}${state.pending.length > 1 ? ` · +${state.pending.length - 1} yêu cầu khác` : ''}</div></div>
          </div>
          <div class="row" style="justify-content:flex-end;gap:6px">
            <button class="btn" data-act="deny" data-id="${esc(p.id)}">Từ chối</button>
            <button class="btn ok" data-act="allow" data-id="${esc(p.id)}">${icon('check', 14)}Cho phép</button>
          </div></div>`,
      };
    },

    toast() {
      const t = toast;
      if (t.kind === 'track') return musicViews.track();
      const base = { w: 400, h: 72, r: 30 };
      if (t.kind === 'timer-done') {
        return {
          ...base,
          key: `toast|timer-done|${t.seq}`,
          html: `<div class="toast"><div class="row"><div class="badge amber ringing">${icon('bell', 19)}</div>
            <div class="grow"><div class="title">Hết giờ!</div><div class="sub">Đếm ngược ${fmtClock(timer.cd.total, false)} đã xong</div></div>
            <div class="right"><button class="btn" data-act="t-more">+1 phút</button><button class="btn primary" data-act="t-stop">Tắt</button></div></div></div>`,
        };
      }
      if (t.kind === 'ai') {
        return {
          ...base,
          key: `toast|ai|${t.seq}`,
          html: `<div class="toast"><div class="row"><div class="badge ${t.bad ? 'red' : 'blue'}">${icon('ai', 20)}</div>
            <div class="grow"><div class="title">${t.bad ? 'AI chưa trả lời được' : 'AI đã trả lời'}</div><div class="sub">${esc(t.text.replace(/[*#`|>]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120))}</div></div>
            <div class="right"><button class="btn primary" data-act="ai-open">Xem</button></div></div></div>`,
        };
      }
      if (t.kind === 'received') {
        const n = t.entries.length;
        const e = t.entries[n - 1];
        return {
          ...base,
          key: `toast|received|${n}|${e.id}`,
          h: 76,
          html: `<div class="toast"><div class="row">
            <div class="thumbs">${t.entries.slice(-3).reverse().map(thumb).join('')}</div>
            <div class="grow"><div class="title">${n > 1 ? `Đã nhận ${n} file` : esc(e.name)}</div><div class="sub">Từ ${esc(e.deviceName)} · ${fmtBytes(t.entries.reduce((s, x) => s + (x.size || 0), 0))}</div></div>
            <div class="right">${n === 1 ? `<button class="btn" data-act="open" data-path="${esc(e.path)}">Mở</button>` : ''}
              <button class="btn icon" data-act="show" data-path="${esc(e.path)}" title="Mở thư mục">${icon('folder', 15)}</button></div>
          </div></div>`,
        };
      }
      if (t.kind === 'text') {
        const isUrl = URL_RE.test(t.entry.text.trim());
        return {
          ...base,
          key: `toast|text|${t.entry.id}`,
          h: 112,
          html: `<div class="toast"><div class="row"><div class="badge blue">${icon(isUrl ? 'link' : 'text', 19)}</div>
            <div class="grow"><div class="sub">${esc(t.entry.deviceName)} gửi ${isUrl ? 'một liên kết' : 'văn bản'}</div><div class="textpreview">${esc(t.entry.text)}</div></div></div>
            <div class="row" style="justify-content:flex-end;gap:6px">
              ${isUrl ? `<button class="btn" data-act="url" data-text="${esc(t.entry.text.trim())}">${icon('open', 14)}Mở link</button>` : ''}
              <button class="btn primary" data-act="copy" data-text="${esc(t.entry.text)}">${icon('copy', 14)}Sao chép</button></div></div>`,
        };
      }
      const simple = {
        offered: () => {
          const dev = t.devices.join(', ');
          const sub = t.offline.length === t.devices.length
            ? 'Thiết bị đang offline, file sẽ được gửi khi kết nối lại'
            : t.phones.length ? `Mở trang Pisland trên ${t.phones.join(', ')} để tải về` : 'File được lưu thẳng vào máy kia';
          return ['blue', 'up', t.count > 1 ? `Đã gửi ${t.count} file tới ${dev}` : `Đã gửi tới ${dev}`, t.count > 1 ? sub : `${t.names[0]} · ${sub}`];
        },
        delivered: () => ['green', 'check', `${t.entry.deviceName} đã nhận xong`, t.entry.name],
        paired: () => ['green', 'check', `${t.name} đã kết nối`, 'Ghép nối bằng mã 6 số'],
        'text-sent': () => ['blue', 'text', 'Đã gửi văn bản', `Tới ${t.devices.join(', ')}`],
        copied: () => ['green', 'check', 'Đã sao chép', 'Văn bản đã nằm trong clipboard'],
        unpaired: () => ['amber', 'x', `${t.name} đã ngắt ghép nối`, 'Muốn gửi tiếp thì ghép nối lại'],
        error: () => ['red', 'x', t.title || 'Không gửi được', t.message],
      }[t.kind];
      const [color, ic, title, sub] = simple ? simple() : ['blue', 'file', t.kind, ''];
      return {
        ...base,
        key: `toast|${t.kind}|${t.seq}`,
        html: `<div class="toast"><div class="row"><div class="badge ${color}">${icon(ic, 19)}</div>
          <div class="grow"><div class="title">${esc(title)}</div><div class="sub">${esc(sub)}</div></div></div></div>`,
      };
    },
  };

  // ---------- rendering ----------

  let shrinkTimer = null;
  let winSize = { w: 0, h: 0 };

  function sizeWindow(w, h, pad) {
    const W = w + pad[0];
    const H = h + pad[1];
    const grow = { w: Math.max(winSize.w, W), h: Math.max(winSize.h, H) };
    if (grow.w !== winSize.w || grow.h !== winSize.h) {
      winSize = grow;
      sf.invoke('island:resize', grow);
    }
    clearTimeout(shrinkTimer);
    shrinkTimer = setTimeout(() => {
      if (W !== winSize.w || H !== winSize.h) {
        winSize = { w: W, h: H };
        sf.invoke('island:resize', winSize);
      }
    }, 560);
  }

  // Natural height of a view's markup at a given width (cached per render key).
  const measured = new Map();
  function measure(v) {
    if (measured.has(v.key)) return measured.get(v.key);
    const box = document.createElement('div');
    box.style.cssText = `position:absolute;left:-9999px;top:0;width:${v.w}px;visibility:hidden`;
    box.innerHTML = v.html;
    const inner = box.firstElementChild;
    inner.style.height = 'auto';
    document.body.appendChild(box);
    const h = Math.ceil(inner.getBoundingClientRect().height);
    box.remove();
    if (measured.size > 50) measured.clear();
    measured.set(v.key, h);
    return h;
  }

  /** Leaves a non-interactive copy of the current content to fade out while the pill resizes. */
  function leaveOld() {
    document.querySelectorAll('.content.leaving').forEach((g) => g.remove());
    const ghost = content.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.classList.add('ghost');
    content.after(ghost);
    void ghost.offsetWidth;
    ghost.classList.add('leaving');
    setTimeout(() => ghost.remove(), 450);
  }

  let composing = false;
  let renderLater = false;
  function render() {
    if (composing && typingIn()) { renderLater = true; return; }
    composing = false;
    const m = mode();
    const v = (views[m] || musicViews[m])();
    if (v.h === 'auto') v.h = measure(v);
    // Content is laid out at the view's final width, centred in the pill, so it is
    // revealed (not squashed) while the pill grows — and can be measured right away.
    const changed = v.key !== renderedKey;
    // Switching to another view: the old content fades and shrinks with the pill instead
    // of vanishing in one frame, and the new one fades in. Refreshes of the same view
    // (new song, device came online…) swap in place so the island doesn't blink.
    const newView = changed && renderedKey.split('|')[0] !== v.key.split('|')[0];
    if (newView && content.childElementCount) leaveOld(); // before resizing, so it keeps its layout
    content.style.width = `${v.w}px`;
    content.style.marginLeft = `${-v.w / 2}px`;
    if (changed) {
      renderedKey = v.key;
      if (newView) {
        // start from hidden without animating there, otherwise the fade-in never shows
        content.style.transition = 'none';
        content.classList.remove('in');
      }
      // a rebuild (new result, a phone coming online…) must not interrupt typing
      const typing = typingIn();
      const caret = typing && [typing.selectionStart, typing.selectionEnd, typing.scrollTop];
      const logTop = aiNearEnd() ? 1e9 : aiLogBox().scrollTop; // stays at the newest answer, also when the box gets shorter
      content.innerHTML = v.html;
      if (aiLogBox()) aiLogBox().scrollTop = logTop;
      aiFit();
      const again = caret && document.getElementById(typing.id);
      if (again) {
        again.focus({ preventScroll: true });
        again.setSelectionRange(caret[0], caret[1]);
        again.scrollTop = caret[2];
      }
      if (newView) {
        void content.offsetWidth;
        content.style.transition = '';
        requestAnimationFrame(() => content.classList.add('in'));
      }
      if (v.h === 'slide') { trFit(); positionThumb(true); }
    }
    if (v.h === 'slide') v.h = slideHeight();
    content.style.height = `${v.h}px`;
    // Growing keeps the springy overshoot; shrinking settles without bouncing past the target.
    const prevH = parseFloat(pill.style.height) || v.h;
    if (v.h !== prevH) pill.classList.toggle('shrinking', v.h < prevH);
    pill.style.width = `${v.w}px`;
    pill.style.height = `${v.h}px`;
    pill.style.borderRadius = `${v.r}px`;
    pill.classList.toggle('compact', !!v.compact);
    pill.classList.toggle('is-mini', m === 'mini');
    sizeWindow(v.w, v.h, v.compact ? PAD_SMALL : PAD_BIG);
    if (m === 'hover' && page === 4) aiCheck();
    setPassive(PASSIVE.has(m) ? v : null);
    pill.classList.toggle('show-bar', v.bar != null);
    if (v.bar != null) bar.style.width = `${v.bar * 100}%`;
    patchLive();
  }

  // Passive views let clicks through to whatever is under the island (main polls the cursor).
  const PASSIVE = new Set(['idle', 'music', 'transfer', 'timer']);
  const STAGE_TOP = 6; // #stage padding-top
  let passiveKey = '';
  function setPassive(v) {
    const key = v ? `${v.w}x${v.h}` : '';
    if (key === passiveKey) return;
    passiveKey = key;
    sf.invoke('island:passive', v ? { w: v.w, h: v.h, top: STAGE_TOP } : null);
  }

  function focusCdInput() {
    const inp = document.getElementById('cdInput');
    if (!cdEditing || !inp || document.activeElement === inp) return;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
  content.addEventListener('input', (e) => { if (e.target.id === 'cdInput') { cdDraft = e.target.value; e.target.classList.remove('bad'); } });
  content.addEventListener('keydown', (e) => {
    if (e.target.id !== 'cdInput') return;
    if (e.key === 'Enter') { e.preventDefault(); endCdEdit(true); }
    else if (e.key === 'Escape') { e.preventDefault(); endCdEdit(false); }
  });
  content.addEventListener('focusout', (e) => {
    // clicking elsewhere in the island applies what was typed (or cancels if it's empty/invalid)
    if (e.target.id === 'cdInput' && cdEditing && !(e.relatedTarget && content.contains(e.relatedTarget))) setTimeout(() => { if (cdEditing && document.activeElement !== e.target) { if (!cdDraft.trim() || !endCdEdit(true)) endCdEdit(false); } }, 0);
  });

  function patchLive() {
    focusCdInput();
    const c = document.getElementById('clock');
    if (c) c.textContent = clock();
    const d = document.getElementById('date');
    if (d) d.textContent = dateText();
    patchOtp();
    patchMedia();
    if (!transfers.length) return;
    const a = aggregate();
    const mf = document.getElementById('miniFill');
    if (mf) mf.style.width = `${a.pct * 100}%`;
    const ml = document.getElementById('miniLabel');
    if (ml && minimized()) ml.textContent = `${Math.round(a.pct * 100)}% · đang chuyển`;
    const pct = document.getElementById('ringPct');
    if (pct) pct.textContent = `${Math.round(a.pct * 100)}%`;
    const arc = document.getElementById('ringArc');
    if (arc) arc.style.strokeDashoffset = `${2 * Math.PI * 14 * (1 - a.pct)}`;
    const sub = document.getElementById('tsub');
    if (sub) sub.textContent = transferSub(a);
    const mb = document.getElementById('miniBar');
    if (mb) mb.style.width = `${a.pct * 100}%`;
    const mp = document.getElementById('miniPct');
    if (mp) mp.textContent = `${Math.round(a.pct * 100)}%`;
  }

  function patchMedia() {
    if (!media.available) return;
    const pos = document.getElementById('mPos');
    if (pos) pos.textContent = fmtTime(mediaPos());
    const mb = document.getElementById('mBar');
    if (mb && media.duration) mb.style.width = `${(mediaPos() / media.duration) * 100}%`;
    if (mb) mb.parentElement.classList.toggle('playing', media.status === 'playing');
    const tg = document.getElementById('mToggle');
    const want = media.status === 'playing' ? 'pause' : 'play';
    if (tg && tg.dataset.icon !== want) { tg.dataset.icon = want; tg.innerHTML = icon(want, 26); }
    document.querySelectorAll('.eq').forEach((e) => e.classList.toggle('paused', media.status !== 'playing'));
    const vol = document.getElementById('mVol');
    if (vol && !volDragging && media.volume >= 0) vol.value = Math.round(media.volume * 100);
    const vi = document.getElementById('mVolIc');
    if (vi) {
      const v = vol ? Number(vol.value) : media.volume * 100;
      const name = v > 0 ? 'volume' : 'mute';
      if (vi.dataset.icon !== name) { vi.dataset.icon = name; vi.innerHTML = icon(name, 16); }
    }
  }

  sf.on('media', (m) => {
    const prev = media;
    media = m;
    updateAccent();
    // A short "now playing" toast when the song changes on its own (not on first load).
    if (m.available && prev.available && m.status === 'playing' && !hovered && !toast && !minimized()
      && (m.title !== prev.title || m.artist !== prev.artist) && musicOn()) {
      showToast({ kind: 'track' }, 3500);
      return;
    }
    render();
  });

  function mediaCmd(cmd, arg) {
    sf.invoke('media:cmd', cmd, arg);
    if (cmd === 'toggle') {
      // optimistic: flip right away, the helper confirms a moment later
      media = { ...media, position: mediaPos(), updatedAt: Date.now(), status: media.status === 'playing' ? 'paused' : 'playing' };
      patchMedia();
    }
  }

  let volTimer = null;
  content.addEventListener('input', (e) => {
    if (e.target.id !== 'mVol') return;
    volDragging = true;
    const v = Number(e.target.value) / 100;
    media = { ...media, volume: v };
    patchMedia();
    if (!volTimer) {
      volTimer = setTimeout(() => {
        volTimer = null;
        mediaCmd('volume', media.volume);
      }, 60);
    }
  });
  content.addEventListener('change', (e) => {
    if (e.target.id !== 'mVol') return;
    mediaCmd('volume', Number(e.target.value) / 100);
    setTimeout(() => { volDragging = false; }, 1500);
  });

  setInterval(() => { if (playing()) patchMedia(); }, 500);
  setInterval(() => { if (mode() === 'hover') patchOtp(); }, 1000);

  // ---------- switching pages: wheel / touchpad swipe and mouse drag ----------
  let wheelLock = 0;
  pill.addEventListener('wheel', (e) => {
    if (mode() !== 'hover' || e.target.closest('input, textarea')) return;
    const overTabs = !!e.target.closest('.tabsbar');
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (overTabs || e.shiftKey ? e.deltaY : 0);
    if (Math.abs(dx) < 12) return;
    e.preventDefault();
    if (Date.now() < wheelLock) return;
    wheelLock = Date.now() + 450;
    setPage(page + (dx > 0 ? 1 : -1));
  }, { passive: false });

  let drag = null;
  let suppressClick = false;
  pill.addEventListener('pointerdown', (e) => {
    if (mode() !== 'hover' || e.button !== 0) return;
    if (!e.target.closest('.viewport') || e.target.closest('button, input, textarea, .trtext, .ailog, .ptrack, img.qr-img')) return;
    drag = { x: e.clientX, id: e.pointerId, moved: false, width: document.getElementById('viewport').offsetWidth };
  });
  pill.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    let dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      try { pill.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }
    // rubber-band past the first/last page
    if ((page === 0 && dx > 0) || (page === PAGES - 1 && dx < 0)) dx *= 0.3;
    const tr = document.getElementById('strack');
    if (tr) {
      tr.classList.add('dragging');
      tr.style.transform = `translateX(${-page * drag.width + dx}px)`;
    }
  });
  const endDragPage = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const moved = drag.moved;
    drag = null;
    if (!moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);
    if (dx < -50) setPage(page + 1);
    else if (dx > 50) setPage(page - 1);
    else setPage(page); // snap back
  };
  pill.addEventListener('pointerup', endDragPage);
  pill.addEventListener('pointercancel', endDragPage);
  pill.addEventListener('click', (e) => { if (suppressClick) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);

  // ---------- toasts ----------

  let toastSeq = 0;
  function showToast(t, ms) {
    toast = { ...t, seq: ++toastSeq, ms };
    armToast();
    render();
  }

  function armToast() {
    clearTimeout(toastTimer);
    if (!toast || hovered) return;
    toastTimer = setTimeout(() => { if (toast && toast.kind === 'timer-done') stopAlarm(); toast = null; render(); }, toast.ms);
  }

  sf.on('notify', (n) => {
    if (minimized() && n.kind !== 'error') {
      if (n.kind === 'received' || n.kind === 'text') { unread = true; render(); }
      return;
    }
    if (n.kind === 'received') {
      if (toast && toast.kind === 'received' && toast.entries[0].deviceId === n.entry.deviceId) {
        toast.entries.push(n.entry);
        armToast();
        render();
      } else {
        showToast({ kind: 'received', entries: [n.entry] }, 7000);
      }
    } else if (n.kind === 'text') {
      showToast({ kind: 'text', entry: n.entry }, 12000);
    } else {
      showToast(n, n.kind === 'error' ? 5000 : 4000);
    }
  });

  // ---------- events ----------

  sf.on('state', (s) => {
    if (!s.islandMinimized) unread = false;
    state = s;
    transfers = s.transfers || transfers;
    render();
  });
  sf.on('transfers', (list) => {
    const before = transfers.length;
    transfers = list;
    if (!!before !== !!list.length || mode() === 'hover') render(); else patchLive();
    if (list.length && mode() === 'transfer') {
      const a = aggregate();
      bar.style.width = `${a.pct * 100}%`;
      // name may change when one transfer finishes and the next starts
      render();
    }
  });

  document.documentElement.addEventListener('mouseenter', () => {
    inside = true;
    // a passive pill opens after main sees the cursor rest on it, or on a click (below)
    if (ignoreHover || PASSIVE.has(mode())) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { hovered = true; clearTimeout(toastTimer); render(); }, 110);
  });
  function leave() {
    ignoreHover = false;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (cdEditing || typeHold()) return; // typing: stay open until Enter/Esc or a click elsewhere
      hovered = false;
      if (toast) { if (toast.kind !== 'timer-done') toast.ms = 2500; armToast(); }
      render();
    }, 320);
  }
  document.documentElement.addEventListener('mouseleave', () => { inside = false; leave(); });
  // clicking another window ends the typing that kept the island open
  window.addEventListener('blur', () => { if (hovered && !inside) leave(); });
  content.addEventListener('input', (e) => { if (e.target.id !== 'trIn') return;
    tr.text = e.target.value;
    trGrow();
    trGo(120);
  });
  content.addEventListener('input', (e) => {
    if (e.target.id !== 'aiIn') return;
    ai.text = e.target.value;
    if (ai.note) { ai.note = ''; if (!aiBlind()) document.querySelector('.aiwarn')?.remove(); }
    const b = document.getElementById('aiSend');
    if (b) b.disabled = !aiCanSend();
    aiFit();
    fitSlide();
    aiWarm(); // loading the model takes seconds: do it while the question is typed
  });
  // Pictures (a screenshot, "Copy image", files copied in Explorer) go with the question. Text keeps the
  // normal paste, also when a picture of it comes along, as from Excel.
  document.addEventListener('paste', (e) => {
    if (mode() !== 'hover' || page !== 4 || !aiInput() || !e.clipboardData) return;
    const files = [...e.clipboardData.files];
    if (!files.length || e.clipboardData.getData('text/plain').trim()) return;
    e.preventDefault();
    aiPaste(files);
  });
  // a Vietnamese or Asian input method builds a word in place: redraw only when it is finished
  content.addEventListener('compositionstart', (e) => { if (e.target === typingIn()) composing = true; });
  content.addEventListener('compositionend', () => { composing = false; if (renderLater) { renderLater = false; render(); } });
  content.addEventListener('keydown', (e) => {
    if (e.target !== typingIn() || e.isComposing) return;
    if (e.key === 'Enter' && e.target.id === 'aiIn' && !e.shiftKey) { e.preventDefault(); aiSend(); return; }
    if (e.key === 'Escape') { e.target.blur(); if (!inside) leave(); }
  });

  // From main's cursor poll. A passive pill opens when main says the cursor rested on it (or was
  // pushed against the top edge); the open island closes if the cursor left unnoticed.
  sf.on('island:pointer', (p) => {
    inside = p.over;
    if (p.passive) {
      if (!PASSIVE.has(mode())) return;
      if (p.expand) {
        pill.classList.remove('peek');
        clearTimeout(hoverTimer);
        hovered = true;
        clearTimeout(toastTimer);
        render();
      }
      return;
    }
    if (!p.over && hovered) leave(); // the cursor left without a mouseleave
  });

  pill.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !PASSIVE.has(mode())) return;
    clearTimeout(hoverTimer);
    hovered = true;
    clearTimeout(toastTimer);
    render();
  });

  // reading out a selected word must not lose the selection
  content.addEventListener('mousedown', (e) => { if (e.target.closest('.say')) e.preventDefault(); });

  pill.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) {
      if (mode() === 'idle' || mode() === 'transfer') sf.invoke('open:panel');
      return;
    }
    const act = el.dataset.act;
    if (act === 'minimize') {
      // collapse now and stay collapsed until the mouse leaves, even though it is still over us
      hovered = false;
      ignoreHover = true;
      state = { ...state, islandMinimized: true };
      render();
      sf.invoke('island:minimize', true);
      return;
    }
    if (act === 'restore') {
      unread = false;
      state = { ...state, islandMinimized: false };
      render();
      sf.invoke('island:minimize', false);
      return;
    }
    if (act === 'page') { setPage(Number(el.dataset.page)); return; }
    if (act === 't-tab') { timerCmd('tab', el.dataset.arg); return; }
    if (cdEditing && act !== 'cd-edit' && act !== 't' && !(cdDraft.trim() && endCdEdit(true))) endCdEdit(false);
    if (act.startsWith('tr-')) { trAct(act, el); return; }
    if (act.startsWith('ai-')) { aiAct(act, el); return; }
    if (act === 'cd-edit') { startCdEdit(); return; }
    if (act === 't') { if (cdEditing) endCdEdit(false); timerCmd(el.dataset.arg, el.dataset.min); return; }
    if (act === 't-stop' || act === 't-more') {
      stopAlarm();
      toast = null;
      clearTimeout(toastTimer);
      if (act === 't-more') { timerCmd('cd-set', 1); timerCmd('cd-toggle'); } else render();
      return;
    }
    if (act === 'open-spotify') { sf.invoke('media:open'); return; }
    if (act === 'settings') { sf.invoke('open:panel', 'settings'); return; }
    if (act === 'm-toggle') mediaCmd('toggle');
    else if (act === 'm-next') mediaCmd('next');
    else if (act === 'm-prev') mediaCmd('prev');
    else if (act === 'seek') {
      if (!media.canSeek || !media.duration) return;
      const r = el.getBoundingClientRect();
      const sec = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * media.duration;
      mediaCmd('seek', sec);
      media = { ...media, position: sec, updatedAt: Date.now() };
      patchMedia();
    } else if (act === 'qr') sf.invoke('open:panel', 'connect');
    else if (act === 'panel') sf.invoke('open:panel');
    else if (act === 'pick') {
      const paths = await sf.invoke('files:pick');
      if (paths.length) sf.invoke('send:files', paths, []);
    } else if (act === 'clip') sf.invoke('send:clipboard', []);
    else if (act === 'allow' || act === 'deny') sf.invoke('pair:respond', el.dataset.id, act === 'allow');
    else if (act === 'open') { sf.invoke('file:open', el.dataset.path); toast = null; render(); }
    else if (act === 'show') { sf.invoke('file:show', el.dataset.path); toast = null; render(); }
    else if (act === 'copy') {
      await sf.invoke('clipboard:write', el.dataset.text);
      showToast({ kind: 'copied' }, 1800);
    } else if (act === 'url') { sf.invoke('open:url', el.dataset.text); toast = null; render(); }
  });

  pill.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    sf.invoke('island:menu');
  });

  // Drag & drop: dragover fires continuously while a drag is over the window, so a short
  // timeout after the last one reliably tells us the drag has left.
  function endDrag() {
    dragging = false;
    hotTarget = null;
    pill.classList.remove('drop-hot');
    render();
  }

  document.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    clearTimeout(dragTimer);
    dragTimer = setTimeout(endDrag, 180);
    if (!dragging) { dragging = true; pill.classList.add('drop-hot'); render(); }
    const target = e.target.closest && e.target.closest('[data-target]');
    const id = target ? target.dataset.target : null;
    if (id !== hotTarget && online().length > 1) {
      hotTarget = id;
      document.querySelectorAll('.target').forEach((t) => t.classList.toggle('hot', t.dataset.target === id));
    }
  });

  document.addEventListener('drop', (e) => {
    e.preventDefault();
    clearTimeout(dragTimer);
    const on = online();
    let ids = [];
    if (on.length === 1) ids = [on[0].id];
    else {
      const target = e.target.closest && e.target.closest('[data-target]');
      const id = target ? target.dataset.target : 'all';
      ids = id === 'all' ? on.map((d) => d.id) : [id];
    }
    const files = [...(e.dataTransfer.files || [])];
    const paths = files.map((f) => { try { return sf.pathForFile(f); } catch { return ''; } }).filter(Boolean);
    const text = e.dataTransfer.getData('text/plain');
    endDrag();
    if (!on.length) return;
    if (paths.length) sf.invoke('send:files', paths, ids);
    else if (text) sf.invoke('send:text', text, ids);
  });

  setInterval(patchLive, 10_000);

  Promise.all([sf.invoke('state:get'), sf.invoke('media:get')]).then(([s, m]) => {
    state = s;
    transfers = s.transfers || [];
    media = m || { available: false };
    updateAccent();
    render();
    syncTimerTick(); // a timer saved as running keeps going (or rings if it ended meanwhile)
    checkCountdown();
  });
}());
