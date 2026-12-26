{
const $ = id => document.getElementById(id);
const PRESETS = {
  'すっきり': { warm: 35, dull: 22, wow: 24, room: 6, crackle: 0, hiss: 0, amp: 0 },
  '真空管の温かさ': { warm: 68, dull: 45, wow: 42, room: 16, crackle: 16, hiss: 14, amp: 0 },
  '古い喫茶店': { warm: 90, dull: 78, wow: 62, room: 45, crackle: 32, hiss: 28, amp: 0 },
  '安いプレーヤー': { warm: 45, dull: 35, wow: 48, room: 10, crackle: 16, hiss: 12, amp: 65 }
};
const SLIDERS = [
  ['warm', '真空管の温かみ', '低音がふくらみ、音に厚みと軽いひずみが出る'],
  ['amp', '安いアンプ', '低音が抜け、小さなスピーカーが割れ気味に鳴る。0で切れる'],
  ['dull', '針のにじみ', '鋭い高音がにじんで、やわらかくなる'],
  ['wow', '回転の揺れ', '盤が1周するごとに音程が揺れる'],
  ['room', 'スピーカーの響き', '部屋でスピーカーを鳴らしているように聴こえる'],
  ['crackle', 'パチパチ', 'ほこりや傷の音。0で消える'],
  ['hiss', '盤のざらつき', 'サーッという音。0で消える'],
  ['volume', '音量', '']
];
const settings = { ...PRESETS['真空管の温かさ'], volume: 80 };
try {
  const saved = JSON.parse(localStorage.getItem('harioto-3') || '{}');
  for (const k in settings) if (saved[k] >= 0 && saved[k] <= 100) settings[k] = +saved[k];
} catch {}

let ctx, vinyl, volume, tabGain, stream, tabSource, linkUrl = '', tabOn = false;
let queue = [], index = -1, objectUrl = '';
const audio = new Audio();
audio.crossOrigin = 'anonymous'; // 許可のない音源は無音にならず、エラーとして検出できる

function engine() { // 音の回路は最初の操作のときに作る（ブラウザの自動再生制限のため）
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' });
    vinyl = createVinyl(ctx);
    volume = ctx.createGain();
    tabGain = ctx.createGain();
    vinyl.output.connect(volume).connect(ctx.destination);
    ctx.createMediaElementSource(audio).connect(vinyl.input);
    tabGain.connect(vinyl.input);
    vinyl.bypass($('ab').getAttribute('aria-pressed') === 'true');
    apply();
  }
  ctx.resume();
}
function apply() {
  if (!ctx) return;
  vinyl.set(settings);
  volume.gain.setTargetAtTime(Math.pow(settings.volume / 100, 1.6), ctx.currentTime, .03);
}

// ---- 表示 ----
const say = t => { $('msg').textContent = t; };
const mmss = s => isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '--:--';
let brakeTimer = 0;
const isPlaying = () => brakeTimer ? false : stream ? tabOn : index >= 0 && !audio.paused && !audio.error;
let wasPlaying = false;
function refresh() {
  const on = isPlaying(), known = isFinite(audio.duration) && audio.duration > 0;
  $('deck').classList.toggle('playing', on);
  $('play').textContent = on ? '針を上げる' : '針を下ろす';
  $('play').disabled = !stream && index < 0;
  $('next').hidden = !!stream || index >= queue.length - 1;
  $('eject').hidden = !stream;
  $('seekbox').hidden = !!stream || index < 0 || !known;
  const p = !stream && known ? audio.currentTime / audio.duration : 0;
  $('arm').style.transform = `rotate(${on ? 29.5 + p * 21 : 0}deg)`;
  $('time').textContent = mmss(audio.currentTime) + ' / ' + mmss(audio.duration);
  if (document.activeElement !== $('seek') || on) $('seek').value = p * 1000;
  if (ctx) vinyl.progress(stream ? .4 : p);
  if (ctx && on !== wasPlaying) { vinyl.needle(on); if (on) vinyl.thunk(); }
  wasPlaying = on;
}
['play', 'pause', 'timeupdate', 'durationchange', 'emptied'].forEach(e => audio.addEventListener(e, refresh));

// ---- ファイルと直接リンク ----
async function playAt(i) {
  endBrake();
  stopShare();
  index = i;
  const item = queue[i];
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = item.blob ? URL.createObjectURL(item.blob) : '';
  audio.src = objectUrl || item.url;
  $('title').textContent = item.name;
  say('');
  engine();
  try { await audio.play(); return true; }
  catch (e) {
    if (e.name === 'AbortError' || queue[index] !== item) return true; // 別の曲に切り替えられた
    if (e.name === 'NotAllowedError') { say('「針を下ろす」を押すと始まります。'); return true; }
    if (item.blob) say('このファイルは再生できませんでした。別の形式（MP3やWAVなど）で試してください。');
    return false;
  } finally { refresh(); }
}
function addFiles(files) {
  const ok = [...files].filter(f => /^(audio|video)\//.test(f.type) || /\.(mp3|m4a|aac|wav|flac|ogg|opus|webm|mp4)$/i.test(f.name));
  if (!ok.length) return say('音楽ファイルが見つかりませんでした。');
  $('capture').hidden = true;
  queue = ok.map(f => ({ name: f.name.replace(/\.[^.]+$/, ''), blob: f }));
  playAt(0);
}
audio.addEventListener('ended', () => index < queue.length - 1 ? playAt(index + 1) : refresh());
$('file').onchange = e => { if (e.target.files.length) addFiles(e.target.files); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => {
  e.preventDefault(); document.body.classList.remove('over');
  if (e.dataTransfer.files.length) return addFiles(e.dataTransfer.files);
  const t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (t) { $('url').value = t.split('\n')[0]; $('linkform').requestSubmit(); }
});
$('demo').onclick = async () => {
  engine(); say('曲を用意しています…');
  const blob = await renderDemo();
  $('capture').hidden = true;
  queue = [{ name: '試し聴き用の曲', blob }];
  playAt(0);
};

// ---- リンク ----
const SITES = /(^|\.)(youtube\.com|youtu\.be|spotify\.com|soundcloud\.com|music\.apple\.com|nicovideo\.jp|nico\.ms|bandcamp\.com|music\.amazon\.(co\.jp|com)|line\.me|awa\.fm|tidal\.com|deezer\.com|mixcloud\.com|vimeo\.com|bilibili\.com|tiktok\.com)$/;
const canShare = !!(navigator.mediaDevices?.getDisplayMedia && navigator.mediaDevices.getSupportedConstraints().suppressLocalAudioPlayback);
$('linkform').onsubmit = async e => {
  e.preventDefault();
  let text = $('url').value.trim(), u;
  if (text && !/^[a-z][a-z\d+.-]*:/i.test(text)) text = 'https://' + text;
  try { u = new URL(text); } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return say('曲のリンク（https://…）を入れてください。');
  linkUrl = u.href;
  $('capture').hidden = true;
  if (!SITES.test(u.hostname)) { // まず音源ファイルへの直接リンクとして試す
    let name = u.pathname.split('/').pop() || u.hostname;
    try { name = decodeURIComponent(name); } catch {}
    const item = { name, url: linkUrl };
    queue = [item];
    if (await playAt(0) || queue[0] !== item) return;
    queue = []; index = -1; audio.removeAttribute('src'); audio.load();
    $('title').textContent = 'まだ何も載っていません';
    refresh();
  }
  $('open').href = linkUrl;
  $('capsteps').hidden = !canShare;
  $('capnote').textContent = canShare
    ? 'このリンクの曲は、あと2つの操作で流せます。'
    : 'このブラウザでは、このリンクの曲を流せません。パソコンのChromeかEdgeで開くか、音楽ファイルを選んでください。';
  $('capture').hidden = false;
};

if (!canShare) {
  $('sharetab').disabled = true;
  $('tabnote').textContent = 'タブの音をつなぐには、パソコンのChromeかEdgeが必要です。';
}
$('share').onclick = $('sharetab').onclick = async () => {
  engine(); say('');
  let s;
  const opts = {
    video: { frameRate: 1 },
    audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'exclude', surfaceSwitching: 'exclude', systemAudio: 'exclude'
  };
  if (window.CaptureController?.prototype.setFocusBehavior) {
    opts.controller = new CaptureController();
  }
  try {
    const pending = navigator.mediaDevices.getDisplayMedia(opts);
    s = await pending;
    try { opts.controller?.setFocusBehavior('no-focus-change'); } catch {}
  } catch (e) {
    return say(e.name === 'NotAllowedError' ? 'タブの共有がキャンセルされました。' : 'タブの音をつなげませんでした。もう一度試してください。');
  }
  const track = s.getAudioTracks()[0];
  if (!track) {
    s.getTracks().forEach(t => t.stop());
    return say('音声が含まれていませんでした。曲のタブを選び、「タブの音声も共有」をオンにしてください。');
  }
  stopShare();
  audio.pause(); queue = []; index = -1;
  stream = s;
  tabSource = ctx.createMediaStreamSource(new MediaStream([track]));
  tabSource.connect(tabGain);
  s.getTracks().forEach(t => t.addEventListener('ended', () => { if (stream === s) { stopShare(); say('タブの共有が終わりました。'); } }));
  $('title').textContent = '共有中のタブの曲';
  $('capture').hidden = true;
  setTab(true);
  say(track.getSettings().suppressLocalAudioPlayback === false
    ? '元のタブの音も一緒に聞こえる場合があります。ブラウザを最新版にしてください。'
    : '曲が止まっていたら、元のタブで再生してください。早送りや曲の変更も元のタブでできます。');
};
function setTab(on) {
  tabOn = on;
  tabGain.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, .03);
  refresh();
}
function stopShare() {
  if (!stream) return;
  endBrake();
  const s = stream;
  stream = null; tabOn = false;
  tabSource.disconnect();
  s.getTracks().forEach(t => t.stop());
  $('title').textContent = 'まだ何も載っていません';
  refresh();
}
$('eject').onclick = () => { stopShare(); say('共有をやめました。元のタブの音が戻ります。'); };

// ---- 操作 ----
const BRAKE = .9;
function endBrake() {
  if (!brakeTimer) return;
  clearTimeout(brakeTimer); brakeTimer = 0;
  vinyl.release();
}
function brake(stop) { // 音程を落としながら止め、止まりきってから曲を止める
  if ($('ab').getAttribute('aria-pressed') === 'true') return stop();
  vinyl.brake(BRAKE);
  brakeTimer = setTimeout(() => { stop(); brakeTimer = setTimeout(() => { endBrake(); refresh(); }, 250); }, BRAKE * 1000);
  refresh();
}
$('play').onclick = () => {
  engine();
  if (stream) {
    if (brakeTimer) { endBrake(); setTab(true); return say(''); }
    if (tabOn) brake(() => setTab(false)); else setTab(true);
    say(isPlaying() ? '' : '音だけ止めています。曲は元のタブで進んでいます。');
  } else if (brakeTimer) { endBrake(); audio.play().catch(() => {}); refresh(); }
  else if (audio.paused) { say(''); audio.play().catch(() => say('再生できませんでした。')); }
  else brake(() => { audio.pause(); if (audio.currentTime > BRAKE / 2) audio.currentTime -= BRAKE / 2; });
};
$('next').onclick = () => playAt(index + 1);
$('seek').oninput = e => { if (isFinite(audio.duration)) audio.currentTime = e.target.value / 1000 * audio.duration; };
$('ab').onclick = () => {
  const on = $('ab').getAttribute('aria-pressed') !== 'true';
  $('ab').setAttribute('aria-pressed', on);
  $('ab').textContent = on ? '原音を再生中（戻す）' : '原音と聴き比べる';
  if (ctx) vinyl.bypass(on);
};

$('grooves').innerHTML = [72, 84, 95, 108, 119, 133, 146, 158, 171, 180].map((r, i) => `<circle cx="235" cy="220" r="${r}" stroke-width="${i % 3 ? 1 : 2.5}"/>`).join('');
$('sliders').innerHTML = SLIDERS.map(([k, name, note]) => `<label><b>${name}</b><output id="o-${k}"></output><input type="range" id="s-${k}" min="0" max="100"><small>${note}</small></label>`).join('');
$('presets').innerHTML = Object.keys(PRESETS).map(n => `<button data-p="${n}">${n}</button>`).join('');
function sync() {
  for (const [k] of SLIDERS) { $('s-' + k).value = settings[k]; $('o-' + k).textContent = settings[k]; }
  for (const b of $('presets').children) b.setAttribute('aria-pressed', Object.entries(PRESETS[b.dataset.p]).every(([k, v]) => settings[k] === v));
  try { localStorage.setItem('harioto-3', JSON.stringify(settings)); } catch {}
  apply();
}
for (const [k] of SLIDERS) $('s-' + k).oninput = e => { settings[k] = +e.target.value; sync(); };
$('presets').onclick = e => { const p = PRESETS[e.target.dataset.p]; if (p) { Object.assign(settings, p); sync(); } };
sync(); refresh();
}
