const $ = id => document.getElementById(id);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
const log = t => { const l = $('log'); l.textContent = (l.textContent + t + '\n').slice(-20000); l.scrollTop = l.scrollHeight; };
const PLATFORMS = { YouTube: 'rtmp://a.rtmp.youtube.com/live2', Twitch: 'rtmp://live.twitch.tv/app', Facebook: 'rtmps://live-api-s.facebook.com:443/rtmp/', TikTok: '', Kick: '', Custom: '' };

// ---------- Tabs ----------
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs button,.tab').forEach(x => x.classList.remove('on'));
  b.classList.add('on'); $(b.dataset.t).classList.add('on');
});

// ---------- Scenes & sources ----------
let scenes = [{ name: 'Scene 1', sources: [] }], cur = 0, selSrc = null;
const canvas = $('preview'), ctx = canvas.getContext('2d');
const sc = () => scenes[cur];

let thumbs = [], prog = 0, trans = null;
function renderScenes() {
  const box = $('scenes'); box.innerHTML = ''; thumbs = [];
  scenes.forEach((sn, i) => {
    const t = document.createElement('div'); t.className = 'tile' + (i === prog ? ' prog' : '') + (i === cur ? ' prev' : '');
    const c = document.createElement('canvas'); c.width = 160; c.height = 90; t.appendChild(c);
    const l = document.createElement('div'); l.className = 'tl'; l.textContent = (i + 1) + '  ' + sn.name; t.appendChild(l);
    t.onclick = () => { cur = i; selSrc = null; renderScenes(); renderSources(); };
    t.ondblclick = () => { prog = i; trans = null; renderScenes(); };
    t.oncontextmenu = e => { e.preventDefault(); const n = prompt('Nama scene', sn.name); if (n) { sn.name = n; renderScenes(); } };
    box.appendChild(t); thumbs.push([c, c.getContext('2d'), sn]);
  });
}
function doCut() { if (cur === prog) return; trans = null; [prog, cur] = [cur, prog]; selSrc = null; renderScenes(); renderSources(); }
function doFade() { if (cur === prog || trans) return; trans = { to: cur, start: performance.now(), dur: Math.max(50, +$('fadeDur').value || 500) }; }
$('btnCut').onclick = doCut; $('btnFade').onclick = doFade;
$('btnFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === ' ') { e.preventDefault(); doCut(); } else if (e.key === 'Enter') doFade();
  else if (/^[1-9]$/.test(e.key) && scenes[e.key - 1]) { cur = e.key - 1; selSrc = null; renderScenes(); renderSources(); }
});
$('addScene').onclick = () => { scenes.push({ name: 'Scene ' + (scenes.length + 1), sources: [] }); cur = scenes.length - 1; renderScenes(); renderSources(); };
$('delScene').onclick = () => { if (scenes.length < 2) return; const d = cur; scenes.splice(d, 1); if (prog === d) prog = 0; else if (prog > d) prog--; cur = Math.min(d, scenes.length - 1); trans = null; selSrc = null; renderScenes(); renderSources(); };

function srcIcon(s) { return { text: '🅣', image: '🖼', cam: '📷', screen: '🖥', capture: '🎞', game: '🎮' }[s.type] || '▫'; }
function renderSources() {
  const ul = $('sourceList'); ul.innerHTML = '';
  sc().sources.forEach((s, i) => {
    const li = document.createElement('li'); if (s === selSrc) li.className = 'sel';
    li.innerHTML = `<span>${srcIcon(s)} ${s.name}</span><span></span>`;
    li.onclick = () => { selSrc = s; renderSources(); };
    const sp = li.lastChild;
    [['▲', () => { if (i < sc().sources.length - 1) [sc().sources[i], sc().sources[i + 1]] = [sc().sources[i + 1], sc().sources[i]]; }],
     ['▼', () => { if (i > 0) [sc().sources[i], sc().sources[i - 1]] = [sc().sources[i - 1], sc().sources[i]]; }],
     ['👁', () => s.hidden = !s.hidden],
     ['✕', () => { if (s.stream) s.stream.getTracks().forEach(t => t.stop()); sc().sources.splice(i, 1); selSrc = null; }]]
      .forEach(([t, f]) => { const b = document.createElement('button'); b.textContent = t; b.onclick = e => { e.stopPropagation(); f(); renderSources(); }; sp.appendChild(b); });
    ul.appendChild(li);
  });
  renderProps();
}
function renderProps() {
  const p = $('srcProps'); p.innerHTML = ''; if (!selSrc) return;
  const s = selSrc, f = (label, key, min, max, step) => { const l = document.createElement('label'); l.textContent = label; const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = s[key]; r.oninput = () => s[key] = +r.value; l.appendChild(r); p.appendChild(l); };
  f('X', 'x', 0, 1, .005); f('Y', 'y', 0, 1, .005); f('Lebar', 'w', .02, 1, .005); f('Tinggi', 'h', .02, 1, .005);
  if (s.type === 'text') {
    const t = document.createElement('input'); t.value = s.text; t.oninput = () => s.text = t.value; p.appendChild(t);
    const c = document.createElement('input'); c.type = 'color'; c.value = s.color; c.oninput = () => s.color = c.value; p.appendChild(c);
    f('Ukuran font', 'size', 10, 200, 1);
  }
  if (['cam', 'screen', 'capture', 'game'].includes(s.type)) { const l = document.createElement('label'); l.className = 'chk'; const c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!s.round; c.onchange = () => s.round = c.checked; l.append(c, ' Bulat'); p.appendChild(l); }
  if (s.type === 'cam' || s.type === 'capture') { const l = document.createElement('label'); l.className = 'chk'; const c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!s.mirror; c.onchange = () => s.mirror = c.checked; l.append(c, ' Cermin (mirror)'); p.appendChild(l); }
  if (typeof extraProps === 'function') extraProps(s, p);
}
function mkVideo(stream) { const v = document.createElement('video'); v.srcObject = stream; v.muted = true; v.play(); return v; }

$('addScreen').onclick = async () => {
  const list = await api.sources(); const box = document.createElement('div'); box.className = 'srcpick';
  list.forEach(s => { const img = new Image(); img.src = s.thumb; img.title = s.name; img.onclick = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: s.id, maxFrameRate: 60 } } });
    sc().sources.push({ type: 'screen', name: s.name.slice(0, 30), stream, el: mkVideo(stream), x: 0, y: 0, w: 1, h: 1, fit: true }); box.remove(); renderSources(); }; box.appendChild(img); });
  $('srcProps').before(box);
};
$('addCam').onclick = async () => {
  document.querySelectorAll('.campick').forEach(e => e.remove());
  try { (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop()); } catch (e) { return log('Izin kamera ditolak/tidak ada kamera: ' + e.message); }
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  if (!cams.length) return log('Kamera tidak ditemukan');
  const box = document.createElement('div'); box.className = 'campick panel';
  box.innerHTML = '<label>Pilih kamera<select id="camSel">' + cams.map((c, i) => `<option value="${c.deviceId}">${c.label || 'Kamera ' + (i + 1)}</option>`).join('') + '</select></label><label>Resolusi<select id="camRes"><option value="1280x720">720p</option><option value="1920x1080">1080p</option><option value="640x480">480p</option></select></label><button id="camOk" class="go">Tambah Kamera</button> <button id="camCancel">Batal</button>';
  $('srcProps').before(box);
  $('camCancel').onclick = () => box.remove();
  $('camOk').onclick = async () => {
    const [w, h] = $('camRes').value.split('x').map(Number), id = $('camSel').value, name = $('camSel').selectedOptions[0].text.slice(0, 30);
    try { const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id }, width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 30 } }, audio: false });
      const n = sc().sources.filter(x => x.type === 'cam').length;
      sc().sources.push({ type: 'cam', name, stream, el: mkVideo(stream), x: .72 - n * .02, y: .66 - n * .02, w: .26, h: .3, mirror: false }); box.remove(); renderSources(); } catch (e) { log('Kamera gagal dibuka (mungkin dipakai aplikasi lain): ' + e.message); }
  };
};
$('addImage').onclick = () => $('imgFile').click();
$('imgFile').onchange = e => { const f = e.target.files[0]; if (!f) return; const img = new Image(); img.src = URL.createObjectURL(f); img.onload = () => { sc().sources.push({ type: 'image', name: f.name.slice(0, 30), el: img, x: .02, y: .02, w: .2, h: .2 }); renderSources(); }; e.target.value = ''; };
$('addText').onclick = () => { sc().sources.push({ type: 'text', name: 'Teks', text: 'Halo Dunia!', color: '#ffffff', size: 48, x: .05, y: .45, w: .5, h: .1 }); renderSources(); };

// ---------- Rendering ----------
let broadcastOv = null; // {msg, style, until, start}
function setRes() { const [w, h] = $('res').value.split('x').map(Number); canvas.width = w; canvas.height = h; $('resInfo').textContent = $('res').value + ' @ ' + $('fps').value + 'fps'; }
$('res').onchange = setRes; $('fps').onchange = setRes;
function drawSource(s, cv = canvas, cx = ctx) {
  if (s.hidden) return; const W = cv.width, H = cv.height, x = s.x * W, y = s.y * H, w = s.w * W, h = s.h * H;
  cx.save();
  if (s.type === 'text') { cx.font = `bold ${s.size * H / 720}px Segoe UI, sans-serif`; cx.fillStyle = s.color; cx.shadowColor = '#000'; cx.shadowBlur = 6; cx.textBaseline = 'top'; cx.fillText(s.text, x, y); cx.restore(); return; }
  if (s.round) { cx.beginPath(); cx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); cx.clip(); }
  if (s.mirror) { cx.translate(x * 2 + w, 0); cx.scale(-1, 1); }
  const el = (typeof applyFilters === 'function' && applyFilters(s)) || s.el, ew = el.videoWidth || el.naturalWidth || el.width, eh = el.videoHeight || el.naturalHeight || el.height;
  if (ew && eh) {
    if (s.fit) { const k = Math.min(w / ew, h / eh); cx.drawImage(el, x + (w - ew * k) / 2, y + (h - eh * k) / 2, ew * k, eh * k); }
    else { const k = Math.max(w / ew, h / eh), cw = w / k, ch = h / k; cx.drawImage(el, (ew - cw) / 2, (eh - ch) / 2, cw, ch, x, y, w, h); }
  }
  cx.restore();
}
function drawBroadcast(now) {
  const b = broadcastOv; if (!b) return; if (now > b.until) { broadcastOv = null; return; }
  const W = canvas.width, H = canvas.height, fs = H * 0.045; ctx.save(); ctx.font = `bold ${fs}px Segoe UI, sans-serif`; ctx.textBaseline = 'middle';
  const a = Math.min(1, (now - b.start) / 300, (b.until - now) / 300); ctx.globalAlpha = Math.max(0, a);
  if (b.style === 'ticker') {
    const bh = fs * 1.6, y = H - bh; ctx.fillStyle = 'rgba(224,36,94,.92)'; ctx.fillRect(0, y, W, bh);
    const tw = ctx.measureText(b.msg).width, t = (now - b.start) / (b.until - b.start); ctx.fillStyle = '#fff'; ctx.globalAlpha = 1;
    ctx.fillText(b.msg, W - t * (W + tw), y + bh / 2);
  } else {
    const bh = fs * 1.9, y = b.style === 'top' ? H * .04 : H * .8; ctx.fillStyle = 'rgba(0,0,0,.72)'; ctx.fillRect(W * .05, y, W * .9, bh);
    ctx.fillStyle = '#e0245e'; ctx.fillRect(W * .05, y, 10, bh); ctx.fillStyle = '#fff';
    let m = b.msg; while (ctx.measureText(m).width > W * .86 && m.length > 4) m = m.slice(0, -2); if (m !== b.msg) m += '…';
    ctx.fillText(m, W * .05 + 28, y + bh / 2);
  }
  ctx.restore();
}
const pcv = $('pvw'), pctx = pcv.getContext('2d');
function drawScene(cv, cx, scene) { cx.fillStyle = '#000'; cx.fillRect(0, 0, cv.width, cv.height); scene.sources.forEach(x => drawSource(x, cv, cx)); }
function frame() {
  window.__fid = (window.__fid || 0) + 1; const now = performance.now();
  drawScene(canvas, ctx, scenes[prog] || scenes[0]);
  if (trans) {
    const t = Math.min(1, (now - trans.start) / trans.dur);
    ctx.globalAlpha = t; drawScene(canvas, ctx, scenes[trans.to]); ctx.globalAlpha = 1;
    if (t >= 1) { const old = prog; prog = trans.to; cur = old; trans = null; selSrc = null; renderScenes(); renderSources(); }
  }
  drawBroadcast(now);
  if (typeof drawGraphics === 'function') drawGraphics(now);
  if (pcv.width !== canvas.width) { pcv.width = canvas.width; pcv.height = canvas.height; }
  drawScene(pcv, pctx, scenes[cur]);
  setTimeout(frame, 1000 / (+$('fps').value || 30));
}
setInterval(() => thumbs.forEach(([c, x, sn]) => drawScene(c, x, sn)), 250);

// ---------- Audio mixer ----------
let actx, dest, micGain, sysGain, analyser, micStream, sysStream;
async function initAudio() {
  actx = new AudioContext({ sampleRate: 48000 }); dest = actx.createMediaStreamDestination();
  micGain = actx.createGain(); sysGain = actx.createGain(); analyser = actx.createAnalyser(); analyser.fftSize = 512;
  micGain.connect(dest); sysGain.connect(dest); micGain.connect(analyser); sysGain.connect(analyser);
  const osc = actx.createOscillator(), z = actx.createGain(); z.gain.value = 0; osc.connect(z).connect(dest); osc.start(); // jaga track audio selalu ada
  try { await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())); } catch {}
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  $('micDev').innerHTML = devs.map(d => `<option value="${d.deviceId}">${d.label || 'Mic'}</option>`).join('');
  await applyMic(); setInterval(meter, 80);
}
async function applyMic() {
  if (micStream) micStream.getTracks().forEach(t => t.stop()); micStream = null; micGain.gain.value = 0;
  if (!$('micOn').checked) return;
  try { micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: $('micDev').value ? { exact: $('micDev').value } : undefined, echoCancellation: true, noiseSuppression: true } });
    actx.createMediaStreamSource(micStream).connect(micGain); micGain.gain.value = $('micVol').value / 100; } catch (e) { log('Mic gagal: ' + e.message); }
}
async function applySys() {
  if (sysStream) sysStream.getTracks().forEach(t => t.stop()); sysStream = null; sysGain.gain.value = 0;
  if (!$('sysOn').checked) return;
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video: { mandatory: { chromeMediaSource: 'desktop' } } });
    s.getVideoTracks().forEach(t => t.stop()); sysStream = s; actx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(sysGain); sysGain.gain.value = $('sysVol').value / 100; } catch (e) { log('Audio sistem gagal: ' + e.message); }
}
$('micOn').onchange = applyMic; $('micDev').onchange = applyMic; $('sysOn').onchange = applySys;
$('micVol').oninput = () => micGain && micStream && (micGain.gain.value = $('micVol').value / 100);
$('sysVol').oninput = () => sysGain && sysStream && (sysGain.gain.value = $('sysVol').value / 100);
function meter() { const d = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(d); let m = 0; d.forEach(v => m = Math.max(m, Math.abs(v - 128))); $('meterBar').style.width = Math.min(100, m / 128 * 140) + '%'; }


// ---------- Sumber audio tambahan ----------
const audSources = [];
function addAudRow(a) {
  const row = document.createElement('div'); row.className = 'dest';
  row.innerHTML = `<label class="chk"><input type="checkbox" checked> ${a.icon} ${a.name}</label><label>Volume<input type="range" min="0" max="200" value="100"></label><button>Hapus</button>`;
  const [c, r] = row.querySelectorAll('input'), del = row.querySelector('button');
  const apply = () => a.gain.gain.value = c.checked ? r.value / 100 : 0;
  c.onchange = apply; r.oninput = apply;
  del.onclick = () => { a.stop(); a.gain.disconnect(); audSources.splice(audSources.indexOf(a), 1); row.remove(); };
  $('audList').appendChild(row); audSources.push(a);
}
function newGain() { const g = actx.createGain(); g.connect(dest); g.connect(analyser); return g; }
$('addAudDev').onclick = async () => {
  document.querySelectorAll('.audpick').forEach(e => e.remove());
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch (e) { return log('Izin audio ditolak: ' + e.message); }
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const box = document.createElement('div'); box.className = 'audpick dest';
  box.innerHTML = '<label>Perangkat<select>' + devs.map((d, i) => `<option value="${d.deviceId}">${d.label || 'Audio ' + (i + 1)}</option>`).join('') + '</select></label><label class="chk"><input type="checkbox"> Filter noise/echo</label><button class="go">Tambah</button> <button>Batal</button>';
  $('audList').before(box);
  const [sel, chk, ok, cancel] = [box.querySelector('select'), box.querySelector('input'), ...box.querySelectorAll('button')];
  cancel.onclick = () => box.remove();
  ok.onclick = async () => {
    try { const st = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: sel.value }, echoCancellation: chk.checked, noiseSuppression: chk.checked, autoGainControl: false } });
      const g = newGain(); actx.createMediaStreamSource(st).connect(g);
      addAudRow({ icon: '🎙', name: sel.selectedOptions[0].text.slice(0, 30), gain: g, stop: () => st.getTracks().forEach(t => t.stop()) }); box.remove(); } catch (e) { log('Audio gagal dibuka: ' + e.message); }
  };
};
$('addAudFile').onclick = () => $('audFile').click();
$('audFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return; e.target.value = '';
  const el = new Audio(URL.createObjectURL(f)); el.loop = true; await actx.resume();
  const g = newGain(); actx.createMediaElementSource(el).connect(g); el.play().catch(er => log('Putar audio gagal: ' + er.message));
  addAudRow({ icon: '🎵', name: f.name.slice(0, 30), gain: g, stop: () => { el.pause(); el.src = ''; } });
};

// ---------- Destinations ----------
let dests = store.get('dests', [{ platform: 'YouTube', url: PLATFORMS.YouTube, key: '', on: true }]);
function renderDests() {
  $('dests').innerHTML = '';
  dests.forEach((d, i) => {
    const el = document.createElement('div'); el.className = 'dest';
    el.innerHTML = `<label class="chk"><input type="checkbox" ${d.on ? 'checked' : ''}> Aktif</label><select>${Object.keys(PLATFORMS).map(p => `<option ${p === d.platform ? 'selected' : ''}>${p}</option>`).join('')}</select><input placeholder="Server RTMP" value="${d.url}"><input type="password" placeholder="Stream key" value="${d.key}"><button>Hapus</button>`;
    const [c, sel, url, key, del] = [el.querySelector('input[type=checkbox]'), el.querySelector('select'), ...el.querySelectorAll('input:not([type=checkbox])'), el.querySelector('button')];
    c.onchange = () => { d.on = c.checked; saveDests(); }; sel.onchange = () => { d.platform = sel.value; d.url = PLATFORMS[sel.value] || d.url; url.value = d.url; saveDests(); };
    url.oninput = () => { d.url = url.value; saveDests(); }; key.oninput = () => { d.key = key.value; saveDests(); }; del.onclick = () => { dests.splice(i, 1); saveDests(); renderDests(); };
    $('dests').appendChild(el);
  });
}
const saveDests = () => store.set('dests', dests);
$('addDest').onclick = () => { dests.push({ platform: 'Custom', url: '', key: '', on: true }); saveDests(); renderDests(); };
$('pickDir').onclick = async () => { const d = await api.pickFolder(); if (d) { $('recDir').value = d; store.set('recDir', d); } };
$('recDir').value = store.get('recDir', '');

// ---------- Streaming ----------
let recorder = null, t0 = 0, timerI = null, bytes = 0, mode = null, stopTimer = null;
const pad = n => String(n).padStart(2, '0');
async function start(m) {
  if (recorder) return; mode = m; const urls = [];
  if (m === 'live') dests.filter(d => d.on && d.url).forEach(d => urls.push(d.url.replace(/\/$/, '') + (d.key ? '/' + d.key : '')));
  if (m === 'live' && !urls.length) return alert('Isi minimal satu tujuan RTMP + stream key.');
  const now = new Date(), stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const dir = $('recDir').value, sep = dir.includes('\\') ? '\\' : '/';
  const recordPath = (m === 'rec' || $('recOn').checked) ? (dir ? dir + sep : '') + `rekaman_${stamp}.mkv` : null;
  if (m === 'rec' && !dir) return alert('Pilih folder rekaman dulu.');
  const r = await api.ffStart({ urls, recordPath, vbitrate: +$('vbr').value, abitrate: +$('abr').value, fps: +$('fps').value, preset: $('preset').value });
  if (!r.ok) return alert(r.error);
  await actx.resume();
  const vs = canvas.captureStream(+$('fps').value), ms = new MediaStream([...vs.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  recorder = new MediaRecorder(ms, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: +$('vbr').value * 1000 * 1.2 });
  bytes = 0; recorder.ondataavailable = async e => { if (e.data.size) { bytes += e.data.size; api.ffData(await e.data.arrayBuffer()); } };
  recorder.start(250); t0 = Date.now();
  $('live').className = 'badge ' + (m === 'live' ? 'on' : 'rec'); $('live').textContent = m === 'live' ? 'LIVE' : 'REC';
  $('btnGo').disabled = $('btnRec').disabled = true; $('btnStop').disabled = false;
  timerI = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $('timer').textContent = `${pad(s / 3600 | 0)}:${pad(s / 60 % 60 | 0)}:${pad(s % 60)}`; $('stats').textContent = (bytes * 8 / 1000 / Math.max(1, s)).toFixed(0) + ' kbps'; }, 1000);
  log(`Mulai ${m} → ${urls.length} tujuan${recordPath ? ', rekam ' + recordPath : ''}`);
}
async function stop() {
  if (!recorder) return; recorder.stop(); recorder = null; clearInterval(timerI); clearTimeout(stopTimer);
  setTimeout(() => api.ffStop(), 500);
}
api.onLog(t => { if (/error|fail|refused|denied/i.test(t) || /^frame=/.test(t)) log(t.trim().slice(-300)); });
api.onExit(c => { log('FFmpeg selesai, kode ' + c); if (recorder) { recorder.stop(); recorder = null; clearInterval(timerI); }
  $('live').className = 'badge off'; $('live').textContent = 'OFFLINE'; $('btnGo').disabled = $('btnRec').disabled = false; $('btnStop').disabled = true; });
$('btnGo').onclick = () => start('live'); $('btnRec').onclick = () => start('rec'); $('btnStop').onclick = stop;

// ---------- Broadcast ----------
let tw = false, loopI = null, tpls = store.get('tpls', ['Follow & subscribe ya! 🙏', 'Terima kasih sudah menonton! ❤️']);
async function broadcast(msg, o = {}) {
  msg = (msg || '').trim(); if (!msg) return;
  if ($('bcOverlay').checked) { const n = performance.now(); broadcastOv = { msg, style: $('bcStyle').value, start: n, until: n + (+$('bcDur').value || 10) * 1000 }; }
  if ($('bcChat').checked) { const ok = tw && await api.ircSay({ channel: $('twCh').value, msg }); if (!ok) log('Broadcast chat Twitch gagal (belum terhubung)'); }
  log('📢 ' + msg);
}
$('bcSend').onclick = () => broadcast($('bcMsg').value);
$('bcLoop').onclick = () => {
  if (loopI) { clearInterval(loopI); loopI = null; $('bcLoop').textContent = 'Mulai Loop'; return; }
  const go = () => broadcast($('bcMsg').value); go(); loopI = setInterval(go, Math.max(1, +$('bcEvery').value) * 60000); $('bcLoop').textContent = 'Stop Loop';
};
function renderTpl() { $('bcTpl').innerHTML = ''; tpls.forEach((t, i) => { const b = document.createElement('button'); b.textContent = t.slice(0, 28); b.onclick = () => $('bcMsg').value = t; b.oncontextmenu = e => { e.preventDefault(); tpls.splice(i, 1); store.set('tpls', tpls); renderTpl(); }; $('bcTpl').appendChild(b); }); }
$('bcSaveTpl').onclick = () => { if ($('bcMsg').value.trim()) { tpls.push($('bcMsg').value.trim()); store.set('tpls', tpls); renderTpl(); } };
['twCh', 'twUser'].forEach(k => { $(k).value = store.get(k, ''); $(k).oninput = () => store.set(k, $(k).value); });
$('twConn').onclick = async () => { const r = await api.ircConnect({ channel: $('twCh').value, user: $('twUser').value, token: $('twTok').value }); tw = r.ok; $('twSt').textContent = r.ok ? '✅ Terhubung' : '❌ ' + r.error; };

// ---------- Chat ----------
$('chatLoad').onclick = () => { $('chatView').src = $('chatUrl').value; store.set('chatUrl', $('chatUrl').value); };
$('chatUrl').value = store.get('chatUrl', '');

// ---------- Schedule ----------
let schedT = null;
$('schedSet').onclick = () => {
  const at = new Date($('schedAt').value); const ms = at - Date.now(); if (isNaN(ms) || ms < 0) return alert('Waktu tidak valid');
  clearTimeout(schedT); schedT = setTimeout(async () => { $('schedInfo').textContent = 'Jadwal berjalan.'; await start('live'); const d = +$('schedDur').value; if (d > 0) stopTimer = setTimeout(stop, d * 60000); }, ms);
  $('schedInfo').textContent = 'Live otomatis pada ' + at.toLocaleString();
};
$('schedClear').onclick = () => { clearTimeout(schedT); $('schedInfo').textContent = 'Jadwal dibatalkan.'; };

// ---------- Init ----------
setRes(); renderScenes(); renderSources(); renderDests(); renderTpl(); initAudio().then(frame).catch(e => { log('Audio init: ' + e.message); frame(); });
