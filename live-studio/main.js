const { app, BrowserWindow, ipcMain, desktopCapturer, dialog } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const tls = require('tls');

let ffmpegPath = require('ffmpeg-static');
if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');

let win, ff = null, irc = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, backgroundColor: '#14151a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), webviewTag: true, backgroundThrottling: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile('renderer/index.html');
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => { stopFF(); app.quit(); });

ipcMain.handle('sources', async () => {
  const s = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 240, height: 135 } });
  return s.map(x => ({ id: x.id, name: x.name, thumb: x.thumbnail.toDataURL() }));
});
ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

// ---- FFmpeg: stdin(webm) -> tee: multi RTMP + local file ----
function stopFF() { if (ff) { try { ff.stdin.end(); } catch {} setTimeout(() => ff && ff.kill('SIGKILL'), 4000); } }

ipcMain.handle('ff-start', (e, o) => {
  if (ff) return { ok: false, error: 'Sudah berjalan' };
  const outs = [];
  (o.urls || []).forEach(u => outs.push(`[f=flv:onfail=ignore]${u}`));
  if (o.recordPath) outs.push(`[f=matroska:onfail=ignore]${o.recordPath}`);
  if (!outs.length) return { ok: false, error: 'Tidak ada tujuan (RTMP/rekam)' };
  const fps = o.fps || 30;
  const args = ['-hide_banner', '-loglevel', 'info', '-fflags', '+genpts', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0',
    '-c:v', 'libx264', '-preset', o.preset || 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p',
    '-b:v', `${o.vbitrate}k`, '-maxrate', `${o.vbitrate}k`, '-bufsize', `${o.vbitrate * 2}k`,
    '-r', String(fps), '-g', String(fps * 2),
    '-c:a', 'aac', '-b:a', `${o.abitrate || 128}k`, '-ar', '44100',
    '-f', 'tee', outs.join('|')];
  ff = spawn(ffmpegPath, args, { windowsHide: true });
  ff.stderr.on('data', d => win && win.webContents.send('ff-log', d.toString()));
  ff.on('close', code => { ff = null; win && win.webContents.send('ff-exit', code); });
  ff.on('error', err => { win && win.webContents.send('ff-log', 'ERROR: ' + err.message); });
  ff.stdin.on('error', () => {});
  return { ok: true };
});
ipcMain.on('ff-data', (e, buf) => { if (ff && ff.stdin.writable) ff.stdin.write(Buffer.from(buf)); });
ipcMain.handle('ff-stop', () => { stopFF(); return true; });

// ---- Twitch IRC (untuk broadcast pesan ke chat) ----
ipcMain.handle('irc-connect', (e, { channel, user, token }) => new Promise(res => {
  if (irc) irc.destroy();
  irc = tls.connect(6697, 'irc.chat.twitch.tv', () => {
    irc.write(`PASS ${token.startsWith('oauth:') ? token : 'oauth:' + token}\r\nNICK ${user}\r\nJOIN #${channel.toLowerCase()}\r\n`);
  });
  let done = false;
  irc.on('data', d => {
    const t = d.toString();
    if (t.startsWith('PING')) irc.write('PONG :tmi.twitch.tv\r\n');
    if (!done && /Welcome|:tmi.twitch.tv 001/.test(t)) { done = true; res({ ok: true }); }
    if (!done && /Login authentication failed/.test(t)) { done = true; res({ ok: false, error: 'Login gagal' }); }
    win && win.webContents.send('irc-line', t);
  });
  irc.on('error', er => { if (!done) { done = true; res({ ok: false, error: er.message }); } });
  setTimeout(() => { if (!done) { done = true; res({ ok: false, error: 'Timeout' }); } }, 10000);
}));
ipcMain.handle('irc-say', (e, { channel, msg }) => {
  if (!irc || irc.destroyed) return false;
  irc.write(`PRIVMSG #${channel.toLowerCase()} :${msg.replace(/[\r\n]/g, ' ')}\r\n`); return true;
});
