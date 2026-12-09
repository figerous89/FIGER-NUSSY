// ===== Video Capture Device, Game Capture, Filter/LUT, Lower Third & Ticker =====

// ---------- Video capture device (kamera / capture card) ----------
async function pickDevice(kind) {
  document.querySelectorAll('.devpick').forEach(e => e.remove());
  try { (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop()); } catch (e) { log('Izin video ditolak/tidak ada perangkat: ' + e.message); }
  const devs = await navigator.mediaDevices.enumerateDevices();
  const vids = devs.filter(d => d.kind === 'videoinput'), auds = devs.filter(d => d.kind === 'audioinput');
  if (!vids.length) return log('Perangkat video tidak ditemukan');
  const cap = kind === 'capture', box = document.createElement('div'); box.className = 'devpick panel';
  const opt = (a, def) => a.map((d, i) => `<option value="${d.deviceId}">${d.label || def + ' ' + (i + 1)}</option>`).join('');
  box.innerHTML = `<label>${cap ? 'Capture device (HDMI/USB capture card)' : 'Kamera'}<select class="dv">${opt(vids, 'Video')}</select></label>
   <div class="grid"><label>Resolusi<select class="dr"><option value="1920x1080">1080p</option><option value="3840x2160">4K</option><option value="2560x1440">1440p</option><option value="1280x720">720p</option><option value="720x576">576p (SD)</option><option value="640x480">480p</option></select></label>
   <label>FPS<select class="df"><option>30</option><option>60</option><option>25</option><option>24</option></select></label></div>
   ${cap ? `<label>Audio dari device ini (opsional)<select class="da"><option value="">— Tanpa audio —</option>${opt(auds, 'Audio')}</select></label>` : ''}
   <button class="go ok">Tambah</button> <button class="cn">Batal</button>`;
  $('srcProps').before(box); box.querySelector('.cn').onclick = () => box.remove();
  box.querySelector('.ok').onclick = async () => {
    const sel = box.querySelector('.dv'), [w, h] = box.querySelector('.dr').value.split('x').map(Number), fps = +box.querySelector('.df').value, name = sel.selectedOptions[0].text.slice(0, 30);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: sel.value }, width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: fps } }, audio: false });
      const st = stream.getVideoTracks()[0].getSettings(); log(`${name}: ${st.width}x${st.height} @ ${Math.round(st.frameRate || 0)}fps`);
      const n = sc().sources.filter(x => x.type === kind).length;
      sc().sources.push(cap ? { type: 'capture', name, stream, el: mkVideo(stream), x: 0, y: 0, w: 1, h: 1, fit: true }
        : { type: 'cam', name, stream, el: mkVideo(stream), x: .72 - n * .02, y: .66 - n * .02, w: .26, h: .3, mirror: false });
      const aid = cap && box.querySelector('.da').value;
      if (aid) { const as = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: aid }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        const g = newGain(); actx.createMediaStreamSource(as).connect(g); addAudRow({ icon: '🎞', name: name + ' (audio)', gain: g, stop: () => as.getTracks().forEach(t => t.stop()) }); }
      box.remove(); renderSources();
    } catch (e) { log('Gagal membuka perangkat (mungkin dipakai aplikasi lain): ' + e.message); }
  };
}
$('addCam').onclick = () => pickDevice('cam');
$('addCapture').onclick = () => pickDevice('capture');

// ---------- Game capture (capture jendela game, FPS tinggi) ----------
$('addGame').onclick = async () => {
  document.querySelectorAll('.devpick').forEach(e => e.remove());
  const list = (await api.sources()).filter(s => s.id.startsWith('window:'));
  const box = document.createElement('div'); box.className = 'devpick panel';
  box.innerHTML = '<b>Game Capture</b> <span class="hint">pilih jendela game</span><label>FPS<select class="gf"><option>60</option><option>30</option><option>120</option></select></label><div class="srcpick"></div><p class="hint">Game memakai capture jendela (bukan hook). Untuk game fullscreen eksklusif, ganti ke mode Borderless/Windowed, atau pakai + Layar. Aktifkan "Audio sistem" di tab Audio untuk suara game.</p><button class="cn">Batal</button>';
  const grid = box.querySelector('.srcpick');
  if (!list.length) grid.textContent = 'Tidak ada jendela terdeteksi.';
  list.forEach(s => { const img = new Image(); img.src = s.thumb; img.title = s.name; img.onclick = async () => {
    const fps = +box.querySelector('.gf').value;
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: s.id, minFrameRate: 30, maxFrameRate: fps, maxWidth: 3840, maxHeight: 2160 } } });
      sc().sources.push({ type: 'game', name: s.name.slice(0, 30), stream, el: mkVideo(stream), x: 0, y: 0, w: 1, h: 1, fit: true }); box.remove(); renderSources(); } catch (e) { log('Game capture gagal: ' + e.message); } };
    grid.appendChild(img); });
  box.querySelector('.cn').onclick = () => box.remove();
  $('srcProps').before(box);
};

// ---------- Filter: LUT (.cube) + brightness/contrast/saturation (WebGL) ----------
function parseCube(txt) {
  let N = 0; const d = [];
  for (let line of txt.split(/\r?\n/)) {
    line = line.trim(); if (!line || line[0] === '#') continue;
    if (line.startsWith('LUT_3D_SIZE')) N = +line.split(/\s+/)[1];
    else if (line.startsWith('LUT_1D_SIZE')) throw new Error('LUT 1D tidak didukung (pakai 3D .cube)');
    else if (/^[A-Za-z_]/.test(line)) continue;
    else { const p = line.split(/\s+/).map(Number); if (p.length >= 3 && !p.slice(0, 3).some(isNaN)) d.push(p[0], p[1], p[2]); }
  }
  if (!N || d.length !== N * N * N * 3) throw new Error('File .cube tidak valid');
  const W = N * N, out = new Uint8Array(W * N * 4), c = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const i = (r + g * N + b * N * N) * 3, o = (g * W + b * N + r) * 4;
    out[o] = c(d[i]); out[o + 1] = c(d[i + 1]); out[o + 2] = c(d[i + 2]); out[o + 3] = 255;
  }
  return { size: N, data: out };
}
const VS = 'attribute vec2 p;varying vec2 v;void main(){v=(p+1.)*.5;gl_Position=vec4(p,0.,1.);}';
const FS = `precision mediump float;varying vec2 v;uniform sampler2D uTex,uLut;uniform float uSize,uHas,uAmt,uBr,uCo,uSa;
vec3 lut(vec3 c){c=clamp(c,0.,1.)*(uSize-1.);float b0=floor(c.b),b1=min(b0+1.,uSize-1.),fb=c.b-b0,W=uSize*uSize;
 vec2 u0=vec2((b0*uSize+c.r+.5)/W,(c.g+.5)/uSize),u1=vec2((b1*uSize+c.r+.5)/W,(c.g+.5)/uSize);
 return mix(texture2D(uLut,u0).rgb,texture2D(uLut,u1).rgb,fb);}
void main(){vec3 c=texture2D(uTex,v).rgb;c+=uBr;c=(c-.5)*uCo+.5;float l=dot(c,vec3(.2126,.7152,.0722));c=clamp(mix(vec3(l),c,uSa),0.,1.);
 if(uHas>.5)c=mix(c,lut(c),uAmt);gl_FragColor=vec4(c,1.);}`;
function initGL(s) {
  const c = document.createElement('canvas'), gl = c.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false });
  if (!gl) return false;
  const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)); [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)); return t; };
  s._gl = { c, gl, pr, tex: mk(), lutTex: mk(), u: n => gl.getUniformLocation(pr, n), lutKey: null };
  s._fxCanvas = c; return true;
}
function fxActive(s) { const f = s.fx; return !!f && (f.lut || f.bright || f.contrast !== 1 || f.sat !== 1); }
function applyFilters(s) {
  if (!s.el || !fxActive(s)) return null;
  if (s._fxFrame === window.__fid) return s._fxCanvas;
  const el = s.el, w0 = el.videoWidth || el.naturalWidth, h0 = el.videoHeight || el.naturalHeight; if (!w0 || !h0) return null;
  if (!s._gl && !initGL(s)) return null;
  const { c, gl, u } = s._gl, k = Math.min(1, 1920 / w0), w = Math.round(w0 * k), h = Math.round(h0 * k);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  gl.viewport(0, 0, w, h);
  const f = s.fx;
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s._gl.lutTex);
  if (f.lut && s._gl.lutKey !== f.lut) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, f.lut.size * f.lut.size, f.lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, f.lut.data); s._gl.lutKey = f.lut; }
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s._gl.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); } catch { return null; }
  gl.uniform1i(u('uTex'), 0); gl.uniform1i(u('uLut'), 1);
  gl.uniform1f(u('uSize'), f.lut ? f.lut.size : 2); gl.uniform1f(u('uHas'), f.lut ? 1 : 0); gl.uniform1f(u('uAmt'), f.lutAmt);
  gl.uniform1f(u('uBr'), f.bright); gl.uniform1f(u('uCo'), f.contrast); gl.uniform1f(u('uSa'), f.sat);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); s._fxFrame = window.__fid; return c;
}
function extraProps(s, p) {
  if (!s.el) return;
  const fx = s.fx = s.fx || { lut: null, lutName: '', lutAmt: 1, bright: 0, contrast: 1, sat: 1 };
  const h = document.createElement('h3'); h.textContent = 'Filter / LUT'; p.appendChild(h);
  const row = document.createElement('div'); row.className = 'row';
  const file = document.createElement('input'); file.type = 'file'; file.accept = '.cube'; file.hidden = true;
  const b1 = document.createElement('button'); b1.textContent = '📂 Muat LUT (.cube)'; b1.onclick = () => file.click();
  const b2 = document.createElement('button'); b2.textContent = 'Hapus LUT'; b2.onclick = () => { fx.lut = null; fx.lutName = ''; renderProps(); };
  file.onchange = async e => { const f = e.target.files[0]; if (!f) return; try { fx.lut = parseCube(await f.text()); fx.lutName = f.name; log(`LUT dimuat: ${f.name} (${fx.lut.size}³)`); } catch (er) { log('LUT gagal: ' + er.message); } renderProps(); };
  row.append(b1, b2, file); p.appendChild(row);
  const info = document.createElement('div'); info.className = 'hint'; info.textContent = fx.lut ? '✔ ' + fx.lutName : 'Belum ada LUT'; p.appendChild(info);
  const sl = (label, key, min, max, step) => { const l = document.createElement('label'); l.textContent = label; const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = fx[key]; r.oninput = () => fx[key] = +r.value; l.appendChild(r); p.appendChild(l); };
  sl('Intensitas LUT', 'lutAmt', 0, 1, .01); sl('Brightness', 'bright', -.5, .5, .01); sl('Kontras', 'contrast', .5, 2, .01); sl('Saturasi', 'sat', 0, 2, .01);
  const rs = document.createElement('button'); rs.textContent = 'Reset filter'; rs.onclick = () => { Object.assign(fx, { lut: null, lutName: '', lutAmt: 1, bright: 0, contrast: 1, sat: 1 }); renderProps(); }; p.appendChild(rs);
}

// ---------- Grafik: Lower Third & Ticker ----------
const gfx = { lt: { p: 0, target: 0, last: 0, autoAt: 0 }, tk: { on: false, start: 0 } };
const LT_FIELDS = ['ltTitle', 'ltSub', 'ltStyle', 'ltPos', 'ltAccent', 'ltBg', 'ltFg', 'ltDur'], TK_FIELDS = ['tkText', 'tkLabel', 'tkPos', 'tkSpeed', 'tkSize', 'tkSep', 'tkBg', 'tkFg', 'tkLabelColor'];
[...LT_FIELDS, ...TK_FIELDS].forEach(id => { const v = store.get('g_' + id, null); if (v !== null) $(id).value = v; $(id).oninput = () => store.set('g_' + id, $(id).value); });
const ltData = () => Object.fromEntries(LT_FIELDS.map(k => [k, $(k).value]));
function ltShow(auto = true) { gfx.lt.target = 1; const d = +$('ltDur').value; gfx.lt.autoAt = auto && d > 0 ? performance.now() + d * 1000 + 450 : 0; gfx.lt.last = performance.now(); }
function ltHide() { gfx.lt.target = 0; gfx.lt.autoAt = 0; gfx.lt.last = performance.now(); }
function tkToggle(on) { gfx.tk.on = on; if (on) gfx.tk.start = performance.now(); }
$('ltShow').onclick = () => ltShow(); $('ltHide').onclick = ltHide; $('tkStart').onclick = () => tkToggle(true); $('tkStop').onclick = () => tkToggle(false);
let lts = store.get('lts', []);
function renderLts() {
  const box = $('ltList'); box.innerHTML = '';
  lts.forEach((d, i) => { const r = document.createElement('div'); r.className = 'dest row'; r.innerHTML = `<span style="flex:1"><b></b><br><small class="hint"></small></span><button class="go">▶</button><button>✕</button>`;
    r.querySelector('b').textContent = d.ltTitle; r.querySelector('small').textContent = d.ltSub;
    const [pl, del] = r.querySelectorAll('button');
    pl.onclick = () => { LT_FIELDS.forEach(k => { $(k).value = d[k]; $(k).oninput(); }); ltShow(); };
    del.onclick = () => { lts.splice(i, 1); store.set('lts', lts); renderLts(); }; box.appendChild(r); });
}
$('ltSave').onclick = () => { lts.push(ltData()); store.set('lts', lts); renderLts(); }; renderLts();
document.addEventListener('keydown', e => { if (e.key === 'F1') { e.preventDefault(); gfx.lt.target ? ltHide() : ltShow(); } else if (e.key === 'F2') { e.preventDefault(); tkToggle(!gfx.tk.on); } });

const tkBarH = () => canvas.height * (+$('tkSize').value || 30) / 720 * 1.9;
function drawGraphics(now) { drawLT(now); drawTicker(now); }
function drawLT(now) {
  const L = gfx.lt;
  if (L.autoAt && now > L.autoAt) ltHide();
  const dt = now - L.last; L.last = now; L.p = Math.max(0, Math.min(1, L.p + Math.sign(L.target - L.p) * dt / 450));
  if (L.p <= 0) return;
  const e = 1 - Math.pow(1 - L.p, 3), d = ltData(), W = canvas.width, H = canvas.height, x0 = W * .05, c = ctx;
  const fsT = H * .052, fsS = H * .034, pad = H * .022, hasSub = !!d.ltSub.trim();
  c.save(); c.textBaseline = 'middle';
  c.font = `bold ${fsT}px Segoe UI, sans-serif`; const tw = c.measureText(d.ltTitle).width;
  c.font = `${fsS}px Segoe UI, sans-serif`; const sw = hasSub ? c.measureText(d.ltSub).width : 0;
  const bw = Math.min(W * .9, Math.max(tw, sw) + pad * 2.4), th = fsT * 1.35, sh = hasSub ? fsS * 1.5 : 0, bh = th + sh + pad * .6;
  const tkOff = gfx.tk.on && $('tkPos').value === d.ltPos ? tkBarH() : 0;
  const y = d.ltPos === 'top' ? H * .06 + tkOff : H * .9 - bh - tkOff, x = x0 - (1 - e) * (bw + x0);
  c.globalAlpha = e;
  const text = (t, tx, ty, fs, bold, col) => { c.font = `${bold ? 'bold ' : ''}${fs}px Segoe UI, sans-serif`; c.fillStyle = col; c.fillText(t, tx, ty); };
  if (d.ltStyle === 'bar') {
    c.globalAlpha = e * .9; c.fillStyle = d.ltBg; c.fillRect(x, y, bw, bh); c.globalAlpha = e; c.fillStyle = d.ltAccent; c.fillRect(x, y, H * .012, bh);
    text(d.ltTitle, x + pad * 1.2, y + pad * .3 + th / 2, fsT, true, d.ltFg); if (hasSub) text(d.ltSub, x + pad * 1.2, y + pad * .3 + th + sh / 2, fsS, false, d.ltFg);
  } else if (d.ltStyle === 'box') {
    c.fillStyle = d.ltAccent; c.fillRect(x, y, bw, th + pad * .3); text(d.ltTitle, x + pad, y + (th + pad * .3) / 2, fsT, true, d.ltFg);
    if (hasSub) { c.globalAlpha = e * .9; c.fillStyle = d.ltBg; c.fillRect(x, y + th + pad * .3, bw, sh + pad * .3); c.globalAlpha = e; text(d.ltSub, x + pad, y + th + pad * .3 + (sh + pad * .3) / 2, fsS, false, d.ltFg); }
  } else {
    c.shadowColor = '#000'; c.shadowBlur = 8; text(d.ltTitle, x, y + th / 2, fsT, true, d.ltFg); if (hasSub) text(d.ltSub, x, y + th + sh / 2, fsS, false, d.ltFg);
    c.shadowBlur = 0; c.fillStyle = d.ltAccent; c.fillRect(x, y + th + sh + pad * .1, Math.max(tw, sw) * .7, H * .006);
  }
  c.restore();
}
function drawTicker(now) {
  const t = gfx.tk; if (!t.on) return;
  const items = $('tkText').value.split('\n').map(x => x.trim()).filter(Boolean); if (!items.length) return;
  const W = canvas.width, H = canvas.height, k = H / 720, fs = (+$('tkSize').value || 30) * k, bh = fs * 1.9, y = $('tkPos').value === 'top' ? 0 : H - bh, c = ctx;
  c.save(); c.fillStyle = $('tkBg').value; c.globalAlpha = .92; c.fillRect(0, y, W, bh); c.globalAlpha = 1;
  c.font = `bold ${fs}px Segoe UI, sans-serif`; c.textBaseline = 'middle';
  const label = $('tkLabel').value.trim(); let lx = 0;
  if (label) lx = c.measureText(label).width + fs * 1.4;
  const sep = $('tkSep').value, full = items.join(sep) + sep, tw = c.measureText(full).width;
  c.beginPath(); c.rect(lx, y, W - lx, bh); c.clip(); c.fillStyle = $('tkFg').value;
  let x = lx - (((now - t.start) / 1000 * (+$('tkSpeed').value || 120) * k) % tw);
  for (; x < W; x += tw) c.fillText(full, x, y + bh / 2 + fs * .05);
  c.restore();
  if (label) { c.save(); c.fillStyle = $('tkLabelColor').value; c.fillRect(0, y, lx, bh); c.fillStyle = '#fff'; c.font = `bold ${fs}px Segoe UI, sans-serif`; c.textBaseline = 'middle'; c.fillText(label, fs * .7, y + bh / 2 + fs * .05); c.restore(); }
}
