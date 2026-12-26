{
const $ = id => document.getElementById(id);
window.name = 'harioto-main'; // 再生タブの「針音に戻る」がこのタブを見つけるための名前
const PRESETS = {
  'すっきり': { warm: 35, dull: 22, wow: 24, room: 6, crackle: 0, hiss: 0, amp: 0 },
  '真空管の温かさ': { warm: 68, dull: 45, wow: 42, room: 16, crackle: 16, hiss: 14, amp: 0 },
  '古い喫茶店': { warm: 90, dull: 78, wow: 62, room: 45, crackle: 32, hiss: 28, amp: 0 },
  '安いプレーヤー': { warm: 45, dull: 35, wow: 48, room: 10, crackle: 16, hiss: 12, amp: 65 }
};
const SLIDERS = [
  ['age', '録音の古さ', 'レコードにする前の、曲の録音そのものを古くする。0で切れる'],
  ['warm', '真空管の温かみ', '低音がふくらみ、音に厚みと軽いひずみが出る'],
  ['amp', '安いアンプ', '低音が抜け、小さなスピーカーが割れ気味に鳴る。0で切れる'],
  ['dull', '針のにじみ', '鋭い高音がにじんで、やわらかくなる'],
  ['wow', '回転の揺れ', '盤が1周するごとに音程が揺れる'],
  ['room', 'スピーカーの響き', '部屋でスピーカーを鳴らしているように聴こえる'],
  ['crackle', 'パチパチ', '小さく続く音と、たまに拾うほこりの音。0で消える'],
  ['hiss', '盤のざらつき', '強弱のあるサーッという音。0で消える'],
  ['volume', '音量', '']
];
const settings = { ...PRESETS['真空管の温かさ'], age: 0, volume: 80 }; // age と volume は「音の質感」を選び直しても変わらない
const era = v => v + (v === 0 ? '（今の録音）' : v <= 25 ? '（1970年代風）' : v <= 50 ? '（1950年代風）' : v <= 78 ? '（1930年代風）' : '（ラッパ録音の頃）');
try {
  const saved = JSON.parse(localStorage.getItem('harioto-3') || '{}');
  for (const k in settings) if (saved[k] >= 0 && saved[k] <= 100) settings[k] = +saved[k];
} catch {}

let ctx, vinyl, volume, tabGain, stream, tabSource, linkUrl = '', tabOn = false;
let queue = [], index = -1, objectUrl = '';
// 再生タブ（player.html）との連絡。remote は今つないでいる再生タブの番号
const myId = crypto.randomUUID(), bc = new BroadcastChannel('harioto');
let remote = '', far = { playing: false, time: 0, dur: 0, title: '', multi: false }, holdUntil = 0, dragging = false;
const send = (cmd, value) => bc.postMessage({ to: remote, cmd, value });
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
const isPlaying = () => brakeTimer ? false : stream ? (remote ? far.playing : tabOn) : index >= 0 && !audio.paused && !audio.error;
let wasPlaying = false;
function refresh() {
  const on = isPlaying(), [cur, dur] = remote ? [far.time, far.dur] : [audio.currentTime, audio.duration], known = isFinite(dur) && dur > 0;
  $('deck').classList.toggle('playing', on);
  $('play').textContent = stream && !remote ? (on ? '音を消す' : '音を出す') : on ? '停止' : '再生'; // 普通のタブは音しか操作できない
  $('play').disabled = !stream && index < 0;
  $('next').hidden = stream ? !(remote && far.multi) : index >= queue.length - 1;
  $('eject').hidden = !stream;
  $('seekbox').hidden = !known || (stream ? !remote : index < 0);
  $('back').hidden = $('fwd').hidden = $('seekbox').hidden;
  const p = (!stream || remote) && known ? Math.min(1, cur / dur) : 0;
  $('arm').style.transform = `rotate(${on ? 29.5 + p * 21 : 0}deg)`;
  $('time').textContent = mmss(cur) + ' / ' + mmss(dur);
  if (!dragging && (document.activeElement !== $('seek') || on)) $('seek').value = p * 1000;
  if (ctx) vinyl.progress(stream && !remote ? .4 : p);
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
    if (e.name === 'NotAllowedError') { say('「再生」を押すと始まります。'); return true; }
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
// 公式の操作の仕組みがあるサイトなら、再生タブに渡す指定を返す
function controllable(u) {
  const host = u.hostname.replace(/^(www|m|music)\./, ''), path = u.pathname.split('/').filter(Boolean), q = new URLSearchParams();
  if (host === 'youtube.com' || host === 'youtu.be') {
    const v = host === 'youtu.be' ? path[0] : ['shorts', 'live', 'embed'].includes(path[0]) ? path[1] : u.searchParams.get('v');
    const list = u.searchParams.get('list') || '';
    if (/^[\w-]{11}$/.test(v || '')) q.set('v', v);
    if (/^(PL|OLAK5uy_|UU|FL)[\w-]{8,60}$/.test(list)) q.set('list', list); // 自動ミックスや非公開のリストは渡せない
    const t = /^(\d{1,6})s?$/.exec(u.searchParams.get('t') || '');
    if (t) q.set('start', t[1]);
    return q.has('v') || q.has('list') ? q : null;
  }
  if (host === 'soundcloud.com' && path.length > 1 && !['you', 'discover', 'search', 'charts'].includes(path[0])) {
    q.set('sc', 'https://soundcloud.com/' + path.join('/'));
    return q;
  }
  return null;
}
const canShare = !!(navigator.mediaDevices?.getDisplayMedia && navigator.mediaDevices.getSupportedConstraints().suppressLocalAudioPlayback);
$('linkform').onsubmit = async e => {
  e.preventDefault();
  let text = $('url').value.trim(), u;
  if (text && !/^[a-z][a-z\d+.-]*:/i.test(text)) text = 'https://' + text;
  try { u = new URL(text); } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return say('曲のリンク（https://…）を入れてください。');
  linkUrl = u.href;
  $('capture').hidden = true;
  const ctl = canShare && controllable(u);
  if (ctl && stream && remote) { // もう再生タブとつながっているので、曲だけ替える
    ctl.set('s', remote);
    engine(); endBrake(); tabLevel(true);
    bc.postMessage({ to: remote, cmd: 'load', hash: ctl.toString() });
    $('url').value = '';
    return say('');
  }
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
  if (ctl) ctl.set('s', myId);
  $('open').href = ctl ? 'player.html#' + ctl : linkUrl;
  $('open').target = ctl ? 'harioto-player' : '_blank';
  $('open').rel = ctl ? '' : 'noopener noreferrer';
  $('open').textContent = ctl ? '再生タブを開く' : '曲のページを別タブで開く';
  $('sharehint').textContent = ctl
    ? '出てくる画面で「針音の再生タブ」を選び、「タブの音声も共有」をオンにします。'
    : '出てくる画面で曲のタブを選び、「タブの音声も共有」をオンにします。';
  $('capsteps').hidden = !canShare;
  $('capnote').textContent = canShare
    ? (ctl ? 'あと2つの操作で流せます。つないだあとは、停止も再生もここでできます。' : 'このリンクの曲は、あと2つの操作で流せます。')
    : 'このブラウザでは、このリンクの曲を流せません。パソコンのChromeかEdgeで開くか、音楽ファイルを選んでください。';
  $('capture').hidden = false;
  if (ctl && window.open($('open').href, 'harioto-player')) { // 再生タブはここで開いてしまい、残りをつなぐ操作だけにする
    $('open').textContent = '再生タブを開き直す';
    $('capnote').textContent = '再生タブを開きました。2 のボタンでつなぐと流れます。つなぐのは最初の1回だけです。';
  }
};
$('url').addEventListener('paste', () => { if (stream && remote) setTimeout(() => $('linkform').requestSubmit()); });
document.addEventListener('visibilitychange', () => { // 再生タブから戻ったら、Enter だけでつなげるようにする
  if (!document.hidden && !$('capture').hidden && canShare) $('share').focus();
});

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
  // 共有されたのが再生タブかどうかは、タブが名乗る番号で見分ける
  const video = s.getVideoTracks()[0], adopt = () => {
    if (stream !== s) return;
    const id = video?.getCaptureHandle?.()?.handle || '';
    if (id === remote) return;
    endBrake();
    remote = id;
    far = { playing: false, time: 0, dur: 0, title: '', multi: false };
    if (!id) $('title').textContent = '共有中のタブの曲';
    setTab(true);
    if (id) { $('url').value = ''; $('url').placeholder = '次の曲のリンクを貼ると、すぐ替わります'; startRemote(); }
  };
  video?.addEventListener('capturehandlechange', adopt);
  setTab(true);
  adopt();
  if (remote) return say('');
  say(track.getSettings().suppressLocalAudioPlayback === false
    ? '元のタブの音も一緒に聞こえる場合があります。ブラウザを最新版にしてください。'
    : '曲が止まっていたら、元のタブで再生してください。早送りや曲の変更も元のタブでできます。');
};
const tabLevel = on => tabGain.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, .03);
let playCheck = 0;
function startRemote() {
  tabLevel(true); send('play');
  clearTimeout(playCheck);
  playCheck = setTimeout(() => { if (remote && !far.playing && !brakeTimer && !far.error) say('曲が始まらないときは、「針音の再生タブ」で再生ボタンを一度押してください。'); }, 4000);
}
bc.onmessage = ({ data }) => {
  if (!data?.state || !stream || !remote || data.from !== remote) return;
  const s = data.state, was = far.playing, num = v => Number.isFinite(v) ? v : 0;
  // 操作した直後は、行き違いの古い知らせで表示が戻らないようにする
  const playing = performance.now() < holdUntil ? was : !!s.playing;
  far = { playing, time: num(s.time), dur: num(s.dur), title: String(s.title || ''), multi: !!s.multi, error: String(s.error || '') };
  if (playing && !was) { if (!brakeTimer) tabLevel(true); say(''); }
  $('title').textContent = far.title || '共有中のタブの曲';
  if (far.error) say(far.error + '「針音の再生タブ」にあるボタンから元のページを開くと、つないだまま流せます。');
  refresh();
};
function setTab(on) {
  tabOn = on;
  tabLevel(on);
  refresh();
}
function stopShare() {
  if (!stream) return;
  endBrake();
  const s = stream;
  if (remote) { send('pause'); remote = ''; }
  $('url').placeholder = 'YouTubeやSoundCloudなどのURL';
  clearTimeout(playCheck);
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
  if (remote) {
    const go = () => { far.playing = true; holdUntil = performance.now() + 1500; startRemote(); refresh(); };
    say('');
    if (brakeTimer) { endBrake(); go(); }
    else if (far.playing) brake(() => { send('pause'); tabLevel(false); far.playing = false; holdUntil = performance.now() + 1000; });
    else go();
  } else if (stream) {
    if (brakeTimer) { endBrake(); setTab(true); return say(''); }
    if (tabOn) brake(() => setTab(false)); else setTab(true);
    say(isPlaying() ? '' : '音だけ止めています。曲は元のタブで進んでいます。');
  } else if (brakeTimer) { endBrake(); audio.play().catch(() => {}); refresh(); }
  else if (audio.paused) { say(''); audio.play().catch(() => say('再生できませんでした。')); }
  else brake(() => { audio.pause(); if (audio.currentTime > BRAKE / 2) audio.currentTime -= BRAKE / 2; });
};
$('next').onclick = () => remote ? send('next') : playAt(index + 1);
$('seek').onchange = e => {
  dragging = false;
  if (remote && far.dur) { far.time = e.target.value / 1000 * far.dur; send('seek', far.time); refresh(); }
};
$('seek').oninput = e => { if (remote) dragging = true; else if (isFinite(audio.duration)) audio.currentTime = e.target.value / 1000 * audio.duration; };
function skip(sec) {
  if ($('seekbox').hidden) return;
  if (remote) { far.time = Math.max(0, Math.min(far.dur, far.time + sec)); send('seek', far.time); }
  else audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + sec));
  refresh();
}
$('back').onclick = () => skip(-10);
$('fwd').onclick = () => skip(10);
addEventListener('keydown', e => { // ボタンや入力欄を使っていないときだけ、スペースと左右キーで操作する
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input, button, a')) return;
  if (e.key === ' ' && !$('play').disabled) { e.preventDefault(); if (!e.repeat) $('play').click(); }
  else if (e.key === 'ArrowLeft') skip(-10);
  else if (e.key === 'ArrowRight') skip(10);
});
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
  for (const [k] of SLIDERS) { $('s-' + k).value = settings[k]; $('o-' + k).textContent = k === 'age' ? era(settings[k]) : settings[k]; }
  for (const b of $('presets').children) b.setAttribute('aria-pressed', Object.entries(PRESETS[b.dataset.p]).every(([k, v]) => settings[k] === v));
  try { localStorage.setItem('harioto-3', JSON.stringify(settings)); } catch {}
  apply();
}
for (const [k] of SLIDERS) $('s-' + k).oninput = e => { settings[k] = +e.target.value; sync(); };
$('presets').onclick = e => { const p = PRESETS[e.target.dataset.p]; if (p) { Object.assign(settings, p); sync(); } };
sync(); refresh();
}
