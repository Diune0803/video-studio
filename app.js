// Video Studio dashboard — tĩnh, đọc data/*.json do app ghi, góp ý qua GitHub Issues.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const app = $('#app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE = {
    running: 'Đang làm', done: 'Xong', blocked: 'Cần sửa kịch bản', paused: 'Tạm dừng', error: 'Lỗi', review: 'Chờ duyệt storyboard',
    waiting: 'Chờ', rendering: 'Đang render', failed: 'Lỗi', changed: 'Đã sửa – chờ render', todo: 'Chưa tới',
  };
  const W = { voice: 5, check: 2, stills: 10, render: 70, audio: 5, final: 8 };
  let CFG = {}, INDEX = null, CUR = null, ISSUES = [], filter = 'all', modalN = null;
  let lastOk = 0, timer = null;

  const fmtT = (s) => s == null ? '–' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const ago = (iso) => {
    if (!iso) return '';
    const d = (Date.now() - new Date(iso).getTime()) / 1000;
    if (d < 45) return 'vừa xong';
    if (d < 3600) return `${Math.round(d / 60)} phút trước`;
    if (d < 86400) return `${Math.round(d / 3600)} giờ trước`;
    return `${Math.round(d / 86400)} ngày trước`;
  };
  const unq = (t) => String(t ?? '').trim().replace(/^["“”']+|["“”']+$/g, '');
  const chip = (st) => `<span class="chip c-${esc(st)}"><i></i>${esc(STATE[st] || st)}</span>`;
  const get = async (u) => { const r = await fetch(`${u}${u.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2600); };

  function progress(st) {
    let p = 0;
    for (const s of st.stages || []) {
      const w = W[s.key] || 0;
      if (s.state === 'done') p += w;
      else if (s.key === 'render' && st.shots?.length) p += w * st.shots.filter((x) => x.state === 'done').length / st.shots.length;
    }
    return Math.min(100, Math.round(p));
  }
  const TK = 'studio_token';
  const token = () => { try { return localStorage.getItem(TK) || ''; } catch (e) { return ''; } };
  const api = async (path, opt = {}) => {
    const h = { Accept: 'application/vnd.github+json' };
    if (token()) h.Authorization = `Bearer ${token()}`;
    if (opt.body) h['Content-Type'] = 'application/json';
    const r = await fetch(`https://api.github.com${path}`, { ...opt, headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined });
    if (!r.ok) { let m = r.status; try { m = (await r.json()).message || m; } catch (e) {} throw new Error(m); }
    return r.status === 204 ? null : r.json();
  };
  async function postIssue(title, body, labels) {
    const it = await api(`/repos/${CFG.repo}/issues`, { method: 'POST', body: { title, body, labels } });
    await loadIssues();
    return it;
  }
  const issueUrl = (title, body, labels) => CFG.repo ? `https://github.com/${CFG.repo}/issues/new?` + new URLSearchParams({ title, body, labels }).toString() : null;
  const fbFor = (slug, n) => ISSUES.filter((i) => i.slug === slug && (n == null ? i.shot == null : i.shot === n));

  async function loadIssues() {
    if (!CFG.repo) return;
    try {
      const r = await fetch(`https://api.github.com/repos/${CFG.repo}/issues?state=all&labels=studio&per_page=100&t=${Date.now()}`, token() ? { headers: { Authorization: `Bearer ${token()}` } } : {});
      if (!r.ok) return;
      ISSUES = (await r.json()).filter((i) => !i.pull_request).map((i) => {
        const m = i.title.match(/^\[([^\]]+)\]\s*(.*)$/); const sm = i.title.match(/shot\s*#?\s*(\d+)/i);
        return { n: i.number, slug: m ? m[1] : null, title: m ? m[2] : i.title, body: i.body || '', shot: sm ? +sm[1] : null,
          approve: i.labels.some((l) => l.name === 'approve') || i.title.includes('✅'), open: i.state === 'open', url: i.html_url, at: i.created_at };
      });
    } catch (e) { /* bỏ qua khi hết lượt API */ }
  }

  // ---------------- HOME ----------------
  function home() {
    const ps = INDEX?.projects || [];
    const cards = ps.map((p) => {
      const thumb = p.thumb ? `data/${p.slug}/${p.thumb}` : '';
      const pct = p.state === 'done' ? 100 : Math.round(((p.stages || []).filter((s) => s.state === 'done').reduce((a, s) => a + (W[s.key] || 0), 0)) + (p.stages?.find((s) => s.key === 'render')?.state === 'running' && p.shots ? W.render * p.done / p.shots : 0));
      return `<a class="pcard" href="#/p/${esc(p.slug)}">
        <div class="pthumb" style="background-image:url('${esc(thumb)}')">${chip(p.state)}<span class="dur">${fmtT(p.duration)}</span></div>
        <div class="pbody"><h3>${esc(p.title)}</h3>
          <div class="minidots">${(p.stages || []).map((s) => `<span class="${esc(s.state)}"></span>`).join('')}</div>
          <div class="meta"><span>${p.done}/${p.shots} shot · ${pct}%</span><span>${ago(p.updated)}</span></div></div></a>`;
    }).join('');
    app.innerHTML = `<section class="hero"><div><h1>Các video đang dựng</h1><div class="muted">${ps.length} dự án · tự làm mới mỗi 20 giây</div></div></section>
      ${ps.length ? `<div class="grid-p">${cards}</div>` : `<div class="empty"><h2>Chưa có video nào</h2>Đưa ý tưởng cho Muse — khi Muse chạy <code>studio submit</code>, video sẽ hiện ở đây.</div>`}`;
  }

  // ---------------- PROJECT ----------------
  function project(st) {
    const pct = st.state === 'done' ? 100 : progress(st);
    const shots = st.shots || [];
    const done = shots.filter((s) => s.state === 'done').length;
    const fbOpen = ISSUES.filter((i) => i.slug === st.slug && i.open && !i.approve);
    const approvedAll = ISSUES.some((i) => i.slug === st.slug && i.approve && i.shot == null);
    const counts = {
      all: shots.length, done, rendering: shots.filter((s) => s.state === 'rendering').length,
      waiting: shots.filter((s) => s.state === 'waiting' || s.state === 'changed').length,
      fb: new Set(fbOpen.filter((i) => i.shot).map((i) => i.shot)).size,
    };
    const show = shots.filter((s) => filter === 'all' || (filter === 'fb' ? fbOpen.some((i) => i.shot === s.n) : filter === 'waiting' ? (s.state === 'waiting' || s.state === 'changed') : s.state === filter));
    const base = `data/${st.slug}/`;
    const media = st.preview
      ? `<video src="${base}${esc(st.preview)}" controls preload="metadata" poster="${st.thumb ? base + esc(st.thumb) : ''}"></video>`
      : st.thumb ? `<img src="${base}${esc(st.thumb)}">`
      : shots.find((s) => s.still) ? `<img src="${base}${esc(shots.find((s) => s.still).still)}"><div class="ph" style="position:absolute;bottom:10px;background:rgba(0,0,0,.6);border-radius:8px;padding:4px 10px">Bản xem thử sẽ có khi render xong</div>`
      : `<div class="ph">Bản xem thử sẽ có khi render xong</div>`;
    const steps = (st.stages || []).map((s, i) => `<div class="step ${esc(s.state)}"><div class="dot">${s.state === 'done' ? '✓' : s.state === 'error' ? '!' : i + 1}</div>
      <div><b>${esc(s.label)}</b><small>${esc(s.detail || STATE[s.state] || '')}</small></div>${s.state === 'running' ? chip('running') : ''}</div>`).join('');
    const warn = (st.warnings || []).length ? `<div class="warnbox"><b>⚠ Muse cần sửa trước khi render tiếp</b><ul>${st.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '';
    const approveUrl = issueUrl(`[${st.slug}] ✅ Duyệt cả video`, `Video "${st.title}" (lượt ${st.version}) đã ổn, có thể đăng.`, 'studio,approve');
    const fbUrl = issueUrl(`[${st.slug}] Góp ý chung: `, `Video: ${st.title} (lượt ${st.version})\n\nGóp ý:\n- `, 'studio,feedback');
    const tab = (k, l) => `<button class="tab ${filter === k ? 'on' : ''}" data-f="${k}">${l}<em>${counts[k]}</em></button>`;
    const shotCards = show.map((s) => {
      const fb = fbOpen.filter((i) => i.shot === s.n).length;
      const ap = ISSUES.some((i) => i.slug === st.slug && i.approve && i.shot === s.n && i.open !== false || (i.slug === st.slug && i.approve && i.shot === s.n));
      return `<div class="scard ${fb ? 'has-fb' : ''} ${ap && !fb ? 'approved' : ''}" data-n="${s.n}">
        <div class="sthumb">${s.still ? `<img loading="lazy" src="${base}${esc(s.still)}">` : `<div class="noimg">chưa có ảnh</div>`}
          <span class="num">#${s.n}</span>${chip(s.state)}
          <div class="badges">${fb ? `<span class="badge fb">${fb} góp ý</span>` : ''}${ap ? '<span class="badge ap">✓ duyệt</span>' : ''}</div>
          ${s.clip ? '<span class="play"></span>' : ''}</div>
        <div class="sinfo"><div class="t"><span class="mono">${fmtT(s.start)}–${fmtT(s.end)}</span><span>${(s.end - s.start).toFixed(1)}s · ${esc(s.set || '')}</span></div>
          <div class="q">${s.text ? '“' + esc(unq(s.text)) + '”' : '<span class="dim">(không lời)</span>'}</div>
          ${s.vi ? `<div class="vi">${s.viWhole ? '' : '<em>cả câu · </em>'}${esc(s.vi)}</div>` : ''}
          <div class="m">${esc(s.before || '')}${s.after ? ' → ' + esc(s.after) : ''}</div></div></div>`;
    }).join('');
    const lines = (st.lines || []).map((l) => `<p><b class="mono">${fmtT(l.start)}</b>${esc(l.text)}${l.vi ? `<span class="vi">${esc(l.vi)}</span>` : ''}</p>`).join('');
    const log = [...(st.log || [])].reverse().map((l) => `<div><time class="mono">${esc((l.t || '').slice(11, 16))}</time><span>${esc(l.msg)}</span></div>`).join('');
    const fbAll = ISSUES.filter((i) => i.slug === st.slug);

    app.innerHTML = `<a class="crumb" href="#/">← Tất cả video</a>
      <section class="phead">
        <div class="panel">
          <div class="titleRow"><h1>${esc(st.title)}</h1>${chip(st.state)}${approvedAll ? '<span class="chip c-done">✓ Đã duyệt</span>' : ''}</div>
          <div class="dim">Lượt ${st.version} · cập nhật ${ago(st.updated)} · engine ${esc(st.engine)}</div>
          <div class="stats">
            <div class="stat"><b>${fmtT(st.duration)}</b><span>Thời lượng</span></div>
            <div class="stat"><b>${done}/${shots.length}</b><span>Shot đã render</span></div>
            <div class="stat"><b>${st.lufs ?? '–'}</b><span>LUFS (chuẩn −14)</span></div>
            <div class="stat"><b>${st.balance != null ? st.balance + ' dB' : '–'}</b><span>Giọng nổi hơn nền</span></div>
          </div>
          <div class="barRow"><span>Tiến độ tổng</span><b>${pct}%</b></div>
          <div class="bar"><div style="width:${pct}%"></div></div>
          <div class="steps">${steps}</div>
          ${warn}
        </div>
        <div class="panel">
          <div class="player">${media}</div>
          <div class="actions">
            ${approveUrl ? `<button class="btn okb" data-act="ap-video" ${approvedAll ? 'disabled' : ''}>${approvedAll ? '✓ Đã duyệt' : '✓ Duyệt cả video'}</button><button class="btn" data-act="fb-video">✎ Góp ý chung</button>` : '<span class="dim">Nối GitHub để duyệt / góp ý từ đây.</span>'}
            ${st.preview ? `<a class="btn ghost" href="${base}${esc(st.preview)}" download>⬇ Bản xem thử</a>` : ''}
            ${st.thumb ? `<a class="btn ghost" href="${base}${esc(st.thumb)}" target="_blank">🖼 Thumbnail</a>` : ''}
          </div>
          ${st.outfile ? `<div class="dim" style="margin-top:10px;font-size:13px">Bản đầy đủ 1080p nằm ở máy Muse: <span class="mono">${esc(st.outfile.split('/').pop())}</span> — bảo Muse gửi file.</div>` : ''}
        </div>
      </section>
      <section>
        <div class="secHead"><h2>Storyboard · ${shots.length} shot</h2>
          <div class="tabs">${tab('all', 'Tất cả')}${tab('done', 'Xong')}${tab('rendering', 'Đang render')}${tab('waiting', 'Chờ')}${tab('fb', 'Có góp ý')}</div></div>
        ${show.length ? `<div class="grid-s">${shotCards}</div>` : `<div class="empty">Không có shot nào ở mục này.</div>`}
      </section>
      <section class="two">
        <div class="panel"><h2>Lời kể</h2><div class="script loglist">${lines || '<span class="dim">Chưa có.</span>'}</div></div>
        <div class="panel"><h2>Nhật ký & góp ý</h2><div class="loglist">
          ${fbAll.map((i) => `<div><time class="mono">${i.open ? '●' : '✓'} #${i.n}</time><span><a href="${i.url}" target="_blank"><b>${esc(i.title)}</b></a> ${i.open ? '' : '<span class="dim">(đã xử lý)</span>'}</span></div>`).join('')}
          ${log}</div></div>
      </section>`;
    app.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => act(b.dataset.act, null, { approveUrl, fbUrl })));
    app.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { filter = b.dataset.f; project(CUR); }));
    app.querySelectorAll('.scard').forEach((c) => (c.onclick = () => openShot(+c.dataset.n)));
    app.querySelectorAll('.scard').forEach((c) => {
      const s = shots[+c.dataset.n - 1];
      if (!s?.clip) return;
      let v;
      c.onmouseenter = () => { v = document.createElement('video'); v.src = base + s.clip; v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; $('.sthumb', c).prepend(v); const im = $('img', c); if (im) im.style.display = 'none'; };
      c.onmouseleave = () => { v?.remove(); const im = $('img', c); if (im) im.style.display = ''; };
    });
  }

  function openShot(n) {
    const st = CUR, s = st.shots[n - 1];
    if (!s) return;
    modalN = n;
    const base = `data/${st.slug}/`;
    const fbs = fbFor(st.slug, n);
    const fbUrl = issueUrl(`[${st.slug}] Shot ${n}: `, `Shot ${n} (${fmtT(s.start)}–${fmtT(s.end)}, lượt ${st.version})\nLời: "${unq(s.text)}"${s.vi ? `\nDịch: ${s.vi}` : ''}\n\nGóp ý:\n- `, 'studio,feedback');
    const apUrl = issueUrl(`[${st.slug}] ✅ Shot ${n}`, `Shot ${n} ổn.`, 'studio,approve');
    $('#modalBody').innerHTML = `<div class="mgrid">
      <div class="mmedia">${s.clip ? `<video src="${base}${esc(s.clip)}" controls autoplay loop muted playsinline></video>` : s.still ? `<img src="${base}${esc(s.still)}">` : '<div class="ph dim">Chưa có hình</div>'}</div>
      <div class="mside">
        <div style="display:flex;gap:10px;align-items:center"><h3>Shot #${n}</h3>${chip(s.state)}</div>
        ${s.text ? `<div class="quote">“${esc(unq(s.text))}”${s.vi ? `<div class="vi big">🇻🇳 ${s.viWhole ? '' : '<em>(dịch cả câu) </em>'}${esc(s.vi)}</div>` : ''}</div>` : ''}
        <div class="kv"><span>Thời gian</span><b class="mono">${fmtT(s.start)} – ${fmtT(s.end)} (${(s.end - s.start).toFixed(1)}s)</b>
          <span>Bối cảnh</span><b>${esc(s.set || '–')}</b>
          <span>Kiểu shot</span><b>${esc(s.kind || '–')}</b>
          <span>Trước</span><span style="color:var(--tx)">${esc(s.before || '–')}</span>
          <span>Sau</span><span style="color:var(--tx)">${esc(s.after || '–')}</span>
          ${s.label ? `<span>Nhãn</span><b>${esc(s.label)}</b>` : ''}</div>
        <div class="actions" style="margin:0">${fbUrl ? `<button class="btn pri" data-sact="fb-shot">✎ Góp ý shot này</button><button class="btn okb" data-sact="ap-shot" ${ISSUES.some((i) => i.slug === st.slug && i.approve && i.shot === n) ? 'disabled' : ''}>${ISSUES.some((i) => i.slug === st.slug && i.approve && i.shot === n) ? '✓ Đã duyệt' : '✓ Duyệt'}</button>` : '<span class="dim">Nối GitHub để góp ý.</span>'}</div>
        <div id="fbForm"></div>
        ${fbUrl && !token() ? '<div class="dim" style="font-size:12.5px">Mẹo: dán token ở ⚙ Cài đặt để góp ý / duyệt ngay trên trang, không phải sang GitHub.</div>' : ''}
        ${fbs.length ? `<div><h2 style="font-size:15px;margin:6px 0 8px">Góp ý</h2><div class="fbl">${fbs.map((i) => `<a class="fb ${i.open ? '' : 'closed'}" href="${i.url}" target="_blank"><div class="h"><span>#${i.n} ${i.approve ? '✓ duyệt' : 'góp ý'}</span><span>${i.open ? 'đang chờ Muse' : 'đã xử lý'} · ${ago(i.at)}</span></div>${esc(i.title)}${i.body && !i.approve ? `<div class="dim" style="white-space:pre-wrap;margin-top:4px">${esc(i.body.split('Góp ý:').pop().trim()).slice(0, 400)}</div>` : ''}</a>`).join('')}</div></div>` : ''}
      </div></div>
      <div class="mnav"><button class="btn ghost sm" data-go="-1" ${n <= 1 ? 'disabled' : ''}>← Shot ${n - 1}</button><span class="dim" style="align-self:center">phím ← → để chuyển</span><button class="btn ghost sm" data-go="1" ${n >= st.shots.length ? 'disabled' : ''}>Shot ${n + 1} →</button></div>`;
    $('#modal').hidden = false;
    $('#modalBody').querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => openShot(n + +b.dataset.go)));
    $('#modalBody').querySelectorAll('[data-sact]').forEach((b) => (b.onclick = () => act(b.dataset.sact, n, { fbUrl, apUrl })));
  }

  // ---------------- GÓP Ý / DUYỆT NGAY TRÊN TRANG ----------------
  function form(target, { title, hint, placeholder, send, ok }) {
    target.innerHTML = `<div class="fform"><b>${esc(title)}</b>${hint ? `<div class="dim" style="font-size:12.5px">${esc(hint)}</div>` : ''}
      <textarea rows="4" placeholder="${esc(placeholder)}"></textarea>
      <div class="row"><button class="btn pri sm" data-send>${esc(send)}</button><button class="btn ghost sm" data-cancel>Huỷ</button><span class="dim msg"></span></div></div>`;
    const ta = $('textarea', target), msg = $('.msg', target);
    ta.focus();
    $('[data-cancel]', target).onclick = () => (target.innerHTML = '');
    const go = async () => {
      const v = ta.value.trim();
      if (!v) { msg.textContent = 'Nhập nội dung trước đã.'; return; }
      const b = $('[data-send]', target); b.disabled = true; msg.textContent = 'Đang gửi…';
      try { await ok(v); target.innerHTML = ''; } catch (e) { b.disabled = false; msg.textContent = 'Lỗi: ' + e.message + (String(e.message).match(/401|Bad credentials/) ? ' — token sai/hết hạn, vào ⚙ Cài đặt.' : ''); }
    };
    $('[data-send]', target).onclick = go;
    ta.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go(); };
  }
  async function act(kind, n, urls) {
    const st = CUR;
    if (!token()) {
      const u = { 'fb-shot': urls.fbUrl, 'ap-shot': urls.apUrl, 'fb-video': urls.fbUrl, 'ap-video': urls.approveUrl }[kind];
      if (u) window.open(u, '_blank');
      return;
    }
    const s = n ? st.shots[n - 1] : null;
    const head = n ? `Shot ${n} (${fmtT(s.start)}–${fmtT(s.end)}, lượt ${st.version})\nLời: "${unq(s.text)}"${s.vi ? `\nDịch: ${s.vi}` : ''}` : `Video: ${st.title} (lượt ${st.version})`;
    if (kind === 'ap-shot' || kind === 'ap-video') {
      try {
        await postIssue(`[${st.slug}] ✅ ${n ? `Shot ${n}` : 'Duyệt cả video'}`, n ? `${head}\n\nShot ổn.` : `${head}\n\nVideo đã ổn, có thể đăng.`, ['studio', 'approve']);
        toast(n ? `Đã duyệt shot ${n}` : 'Đã duyệt cả video — Muse sẽ gửi bản cuối');
        n ? openShot(n) : project(CUR);
      } catch (e) { toast('Lỗi: ' + e.message); }
      return;
    }
    const send = async (v) => {
      const first = v.split('\n')[0].slice(0, 70);
      await postIssue(`[${st.slug}] ${n ? `Shot ${n}` : 'Góp ý chung'}: ${first}`, `${head}\n\nGóp ý:\n${v}`, ['studio', 'feedback']);
      toast('Đã gửi góp ý cho Muse');
      n ? openShot(n) : (closeModal(), project(CUR));
    };
    if (n) form($('#fbForm'), { title: `Góp ý shot ${n}`, hint: 'Ghi rõ cần sửa gì: hình, chữ, nhịp, lời… (Ctrl+Enter để gửi)', placeholder: 'Vd: nhân vật bị che mặt, cho đứng lệch sang phải; chữ −30 °C to quá…', send: 'Gửi góp ý', ok: send });
    else {
      modalN = -1;
      $('#modalBody').innerHTML = `<div class="mside" style="padding:26px"><h3>Góp ý chung — ${esc(st.title)}</h3><div id="fbForm"></div></div>`;
      $('#modal').hidden = false;
      form($('#fbForm'), { title: 'Nội dung', hint: 'Góp ý cho cả video: kịch bản, nhịp, giọng, nhạc nền, thumbnail…', placeholder: 'Vd: đoạn giữa hơi chậm, cắt bớt 2 câu về Yudin…', send: 'Gửi góp ý', ok: send });
    }
  }
  function settings() {
    modalN = -1;
    const has = !!token();
    $('#modalBody').innerHTML = `<div class="mside" style="padding:26px;max-width:720px">
      <h3>⚙ Cài đặt — góp ý ngay trên trang</h3>
      <div class="muted" style="font-size:14px">Dán <b>token GitHub</b> để gửi góp ý / duyệt ngay tại đây, không phải chuyển sang GitHub. Token chỉ lưu trong trình duyệt này.</div>
      <ol class="guide">
        <li>Mở <a href="https://github.com/settings/personal-access-tokens/new" target="_blank">github.com/settings/personal-access-tokens/new</a> (đăng nhập tài khoản ${esc((CFG.repo || '').split('/')[0])}).</li>
        <li><b>Token name</b>: <span class="mono">video-studio</span> · <b>Expiration</b>: chọn 90 ngày hoặc lâu hơn.</li>
        <li><b>Repository access</b> → <i>Only select repositories</i> → chọn <span class="mono">${esc(CFG.repo || '')}</span>.</li>
        <li><b>Permissions</b> → <i>Repository permissions</i> → <b>Issues</b> → <i>Read and write</i>. Không cần cấp gì khác.</li>
        <li>Bấm <b>Generate token</b>, chép chuỗi <span class="mono">github_pat_…</span> dán vào ô dưới.</li>
      </ol>
      <input id="tk" type="password" placeholder="github_pat_…" value="${has ? '••••••••••••••••' : ''}">
      <div class="row"><button class="btn pri sm" id="tkSave">Lưu & kiểm tra</button>${has ? '<button class="btn ghost sm" id="tkDel">Xoá token</button>' : ''}<span class="dim msg" id="tkMsg">${has ? 'Đang dùng token đã lưu.' : ''}</span></div>
    </div>`;
    $('#modal').hidden = false;
    $('#tk').onfocus = (e) => { if (e.target.value.startsWith('•')) e.target.value = ''; };
    $('#tkSave').onclick = async () => {
      const v = $('#tk').value.trim();
      if (!v || v.startsWith('•')) { $('#tkMsg').textContent = 'Dán token mới vào ô trước.'; return; }
      const old = token();
      try { localStorage.setItem(TK, v); } catch (e) {}
      $('#tkMsg').textContent = 'Đang kiểm tra…';
      try {
        await api(`/repos/${CFG.repo}/issues?per_page=1`);
        toast('Token hợp lệ — giờ góp ý ngay trên trang được rồi');
        $('#tkMsg').textContent = '✓ Hợp lệ. Đã lưu.';
        updateGear();
      } catch (e) {
        try { old ? localStorage.setItem(TK, old) : localStorage.removeItem(TK); } catch (x) {}
        $('#tkMsg').textContent = 'Token không dùng được: ' + e.message;
      }
    };
    if (has) $('#tkDel').onclick = () => { try { localStorage.removeItem(TK); } catch (e) {} toast('Đã xoá token'); updateGear(); settings(); };
  }
  function updateGear() { const g = $('#gearBtn'); if (g) g.classList.toggle('on', !!token()); }
  const closeModal = () => { const was = modalN; $('#modal').hidden = true; $('#modalBody').innerHTML = ''; modalN = null; if (was != null && CUR && location.hash.startsWith('#/p/')) { const y = scrollY; project(CUR); scrollTo(0, y); } };
  document.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (modalN == null) return;
    if (e.key === 'Escape') closeModal();
    if (modalN < 1 || e.target.matches('textarea,input')) return;
    if (e.key === 'ArrowRight' && modalN < CUR.shots.length) openShot(modalN + 1);
    if (e.key === 'ArrowLeft' && modalN > 1) openShot(modalN - 1);
  });

  // ---------------- ROUTER + POLL ----------------
  async function tick(force) {
    const m = location.hash.match(/^#\/p\/([^/?]+)/);
    try {
      if (m) {
        const st = await get(`data/${m[1]}/status.json`);
        const changed = !CUR || CUR.updated !== st.updated || CUR.slug !== st.slug || force;
        CUR = st;
        if (changed && modalN == null) { const y = scrollY; project(st); scrollTo(0, y); }
      } else {
        CUR = null;
        const idx = await get('data/index.json');
        if (!INDEX || INDEX.updated !== idx.updated || force) { INDEX = idx; home(); }
      }
      lastOk = Date.now();
    } catch (e) {
      if (m && !CUR) app.innerHTML = `<a class="crumb" href="#/">← Tất cả video</a><div class="empty">Chưa thấy dữ liệu của video này. Nếu Muse vừa gửi, đợi 1–2 phút để trang cập nhật.</div>`;
      else if (!m && !INDEX) app.innerHTML = `<div class="empty"><h2>Chưa có dữ liệu</h2>Trang sẽ tự hiện khi Muse gửi video đầu tiên.</div>`;
    }
    const live = $('#live'); const ok = Date.now() - lastOk < 60000;
    live.classList.toggle('off', !ok); $('#liveText').textContent = ok ? 'Trực tiếp' : 'Mất kết nối';
  }
  function route() { filter = 'all'; closeModal(); app.innerHTML = '<div class="skel"></div>'; INDEX = null; CUR = null; tick(true); }
  async function init() {
    try { CFG = await get('config.json'); } catch (e) { CFG = {}; }
    $('#repoName').textContent = CFG.repo ? CFG.repo : 'trên máy';
    await loadIssues();
    route();
    window.addEventListener('hashchange', route);
    $('#gearBtn').onclick = settings; updateGear();
    if (!CFG.repo) $('#gearBtn').hidden = true;
    $('#refreshBtn').onclick = async () => { await loadIssues(); tick(true); toast('Đã làm mới'); };
    timer = setInterval(() => tick(false), 20000);
    setInterval(async () => { await loadIssues(); if (CUR && modalN == null) project(CUR); }, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(false); });
  }
  init();
})();
