/* The "island": a black pill at the top of the screen that grows to show what's happening. */
(function () {
  const { icon, kindIcon, fmtBytes, kindOfName, esc, URL_RE } = window.SF;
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
    if (dragging) return 'drag';
    if (minimized()) return hovered ? 'miniHover' : 'mini';
    if (toast && !(hovered && toast.kind === 'track')) return 'toast';
    if (hovered) return 'hover';
    if (transfers.length) return 'transfer';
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
  try { page = localStorage.getItem('sf.page') === '1' ? 1 : 0; } catch { /* storage unavailable */ }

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
      : '<div class="sub">Mở camera điện thoại và quét mã này</div>';
    return `<div class="page" data-page="0">
      ${miniTransferHtml()}
      <div class="row" style="align-items:stretch">
        <div class="qr">${state.qr ? `<img src="${state.qr}" alt="QR">` : ''}</div>
        <div class="grow" style="display:flex;flex-direction:column;gap:8px;justify-content:space-between">
          <div><div class="title">Quét QR hoặc nhập mã</div><div class="url">${esc((state.url || '').replace(/\?t=.*/, ''))}</div>
            <div class="otp-line" title="Mở địa chỉ trên bằng trình duyệt điện thoại rồi nhập mã này">Mã <b id="otpCode">${otpText()}</b><span id="otpLeft">${otpLeft()}</span></div></div>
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
        <div class="ptrack${media.canSeek ? ' seekable' : ''}" data-act="seek"><i id="mBar" style="width:${(mediaPos() / media.duration) * 100}%"></i></div>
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
    return 10 + tabs.offsetHeight + 10 + pg.offsetHeight + 14;
  }

  function positionThumb() {
    const btn = content.querySelectorAll('#seg button')[page];
    const th = document.getElementById('segThumb');
    if (!btn || !th) return;
    th.style.width = `${btn.offsetWidth}px`;
    th.style.transform = `translateX(${btn.offsetLeft - 3}px)`;
  }

  function setPage(n) {
    n = n ? 1 : 0;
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

  const views = {
    idle() {
      const w = who();
      return {
        key: `idle|${w.text}|${w.cls}`,
        compact: true,
        w: Math.min(300, Math.max(200, 120 + w.text.length * 6.6)),
        h: 34,
        r: 17,
        html: `<div class="idle"><div class="who">${avatar(w.cls)}<span>${esc(w.text)}</span></div><div class="clock" id="clock">${clock()}</div></div>`,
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
        key: `hover|${w.text}|${state.qr.length}|${state.url}|${on.map((d) => d.id + d.online + d.name).join()}|${transfers.length}|${musicKey}`,
        w: 440,
        h: 'slide',
        r: 30,
        html: `<div class="slide">
          <div class="tabsbar">
            <div class="seg2" id="seg"><i class="thumb" id="segThumb"></i>
              <button data-act="page" data-page="0" class="${page === 0 ? 'on' : ''}">${icon('up', 13)}Gửi file</button>
              <button data-act="page" data-page="1" class="${page === 1 ? 'on' : ''}">${icon('music', 13)}${label}${mOn && media.status === 'playing' ? eqHtml() : ''}</button>
            </div>
            <div class="tabs-right">
              <span class="who-mini" data-act="panel" title="Mở Pisland">${avatar(w.cls)}<span>${esc(w.text)}</span></span>
              <span class="clock" id="clock">${clock()}</span>
              <button class="mini-btn" data-act="minimize" title="Thu nhỏ đảo">${icon('chevUp', 15)}</button>
            </div>
          </div>
          <div class="viewport" id="viewport">
            <div class="strack" id="strack" style="transform:translateX(${-page * 100}%)">${filesPage(on)}${musicPage(hasVol, hasTime)}</div>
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
            <div class="grow"><div class="title">Chưa có điện thoại nào kết nối</div><div class="sub" style="white-space:normal">Quét mã QR bằng điện thoại để kết nối, rồi kéo file vào lại.</div></div></div></div>`,
        };
      }
      const targets = on.length > 1 ? [...on.slice(0, 3), { id: 'all', name: 'Tất cả' }] : on;
      return {
        key: `drag|${targets.map((t) => t.id).join()}`,
        w: Math.max(360, targets.length * 112 + 32),
        h: 140,
        r: 30,
        html: `<div class="drop"><div class="title">Thả để gửi${on.length === 1 ? ` tới ${esc(on[0].name)}` : ''}</div>
          <div class="targets">${targets.map((t) => `<div class="target${on.length === 1 ? ' hot' : ''}" data-target="${esc(t.id)}">${icon(t.id === 'all' ? 'send' : 'phone', 20)}<span>${esc(t.name)}</span></div>`).join('')}</div></div>`,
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
            ? 'Điện thoại đang offline — file sẽ hiện khi kết nối lại'
            : `Mở trang Pisland trên ${dev} để tải về`;
          return ['blue', 'up', t.count > 1 ? `Đã gửi ${t.count} file tới ${dev}` : `Đã gửi tới ${dev}`, t.count > 1 ? sub : `${t.names[0]} · ${sub}`];
        },
        delivered: () => ['green', 'check', `${t.entry.deviceName} đã tải xong`, t.entry.name],
        paired: () => ['green', 'check', `${t.name} đã kết nối`, 'Ghép nối bằng mã 6 số'],
        'text-sent': () => ['blue', 'text', 'Đã gửi văn bản', `Tới ${t.devices.join(', ')}`],
        copied: () => ['green', 'check', 'Đã sao chép', 'Văn bản đã nằm trong clipboard'],
        error: () => ['red', 'x', 'Không gửi được', t.message],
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

  function render() {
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
      content.innerHTML = v.html;
      if (newView) {
        void content.offsetWidth;
        content.style.transition = '';
        requestAnimationFrame(() => content.classList.add('in'));
      }
      if (v.h === 'slide') requestAnimationFrame(positionThumb);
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
    pill.classList.toggle('show-bar', v.bar != null);
    if (v.bar != null) bar.style.width = `${v.bar * 100}%`;
    patchLive();
  }

  function patchLive() {
    const c = document.getElementById('clock');
    if (c) c.textContent = clock();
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
    if (mode() !== 'hover' || e.target.closest('input')) return;
    const overTabs = !!e.target.closest('.tabsbar');
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (overTabs || e.shiftKey ? e.deltaY : 0);
    if (Math.abs(dx) < 12) return;
    e.preventDefault();
    if (Date.now() < wheelLock) return;
    wheelLock = Date.now() + 450;
    setPage(dx > 0 ? 1 : 0);
  }, { passive: false });

  let drag = null;
  let suppressClick = false;
  pill.addEventListener('pointerdown', (e) => {
    if (mode() !== 'hover' || e.button !== 0) return;
    if (!e.target.closest('.viewport') || e.target.closest('button, input, .ptrack, img.qr-img')) return;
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
    if ((page === 0 && dx > 0) || (page === 1 && dx < 0)) dx *= 0.3;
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
    if (dx < -50) setPage(1);
    else if (dx > 50) setPage(0);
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
    toastTimer = setTimeout(() => { toast = null; render(); }, toast.ms);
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
    if (ignoreHover) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { hovered = true; clearTimeout(toastTimer); render(); }, 110);
  });
  document.documentElement.addEventListener('mouseleave', () => {
    ignoreHover = false;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      hovered = false;
      if (toast) { toast.ms = 2500; armToast(); }
      render();
    }, 320);
  });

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
  });
}());
