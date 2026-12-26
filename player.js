// 針音の再生タブ。YouTube / SoundCloud の公式プレーヤーを開き、針音のタブからの指示で動かす
{
const $ = id => document.getElementById(id);
const parse = h => {
  const q = new URLSearchParams(h.replace(/^#/, '')), get = (k, re) => re.test(q.get(k) || '') ? q.get(k) : '';
  return {
    id: get('s', /^[\w-]{8,40}$/), v: get('v', /^[\w-]{11}$/), list: get('list', /^[\w-]{10,64}$/),
    start: +get('start', /^\d{1,6}$/) || 0, sc: get('sc', /^https:\/\/soundcloud\.com\/[^\s"'<>]+$/)
  };
};
let now = parse(location.hash), api = null;
const state = { ready: false, playing: false, time: 0, dur: 0, title: '', multi: false, error: '' };
const bc = new BroadcastChannel('harioto');
const tell = () => bc.postMessage({ from: now.id, state });
try { navigator.mediaDevices.setCaptureHandleConfig({ handle: now.id, permittedOrigins: [location.origin] }); } catch {}

const originUrl = () => now.sc || 'https://www.youtube.com/' + (now.v ? 'watch?v=' + now.v : 'playlist?list=' + now.list);
function fail(text) {
  state.error = text; state.playing = false;
  $('note').textContent = text;
  $('origin').href = originUrl(); $('origin').hidden = false;
  tell();
}
function linked() { // 針音から指示が届いた＝つながった
  if (state.error) return;
  $('head').textContent = '針音とつながっています';
  $('note').textContent = 'このタブは閉じずに置いておいてください。停止や曲の変更は針音でできます。';
}
if (opener) $('return').hidden = false;
$('return').onclick = () => { if (!opener || opener.closed) return; opener.focus(); window.open('', 'harioto-main'); }; // 名前で呼ぶと、開いている針音のタブが前に出る
function clearError() { state.error = ''; $('origin').hidden = true; }
const script = (src, onload) => {
  const s = document.createElement('script');
  s.src = src; s.onload = onload || null;
  s.onerror = () => fail('プレーヤーを読み込めませんでした。通信や広告ブロックの設定を確認してください。');
  document.head.append(s);
};

function youtube() {
  window.onYouTubeIframeAPIReady = () => {
    const vars = { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin };
    if (now.start) vars.start = now.start;
    if (now.list) { vars.listType = 'playlist'; vars.list = now.list; }
    const p = new YT.Player('yt', {
      width: '100%', height: '100%', ...(now.v ? { videoId: now.v } : {}), playerVars: vars,
      events: {
        onReady() { state.ready = true; poll(); setInterval(poll, 500); },
        onStateChange: poll,
        onError(e) {
          fail(e.data === 100 ? 'この動画は見つからないか、非公開です。'
            : e.data === 101 || e.data === 150 ? 'この曲は埋め込みが禁止されているため、針音からは操作できません。'
            : 'この曲をここでは再生できませんでした。');
        }
      }
    });
    function poll() {
      if (!p.getPlayerState) return;
      const s = p.getPlayerState();
      state.playing = s === 1 || (s === 3 && state.playing); // 読み込み待ちの間は前の状態のまま
      if (s === 1 && state.error) clearError();
      state.time = p.getCurrentTime?.() || 0;
      state.dur = p.getDuration?.() || 0;
      state.title = p.getVideoData?.()?.title || state.title;
      state.multi = (p.getPlaylist?.() || []).length > 1;
      tell();
    }
    api = {
      play: () => p.playVideo(), pause: () => p.pauseVideo(), next: () => p.nextVideo(),
      seek: t => p.seekTo(t, true),
      load: n => n.list && !n.v ? p.loadPlaylist({ list: n.list, listType: 'playlist' }) : p.loadVideoById({ videoId: n.v, startSeconds: n.start })
    };
  };
  script('https://www.youtube.com/iframe_api');
}

function soundcloud() {
  const f = document.createElement('iframe');
  f.allow = 'autoplay'; f.title = 'SoundCloud';
  f.src = 'https://w.soundcloud.com/player/?visual=true&auto_play=true&url=' + encodeURIComponent(now.sc);
  $('box').replaceChildren(f);
  script('https://w.soundcloud.com/player/api.js', () => {
    const w = SC.Widget(f), E = SC.Widget.Events;
    const info = () => {
      w.getDuration(d => { state.dur = d / 1000; tell(); });
      w.getCurrentSound(s => { state.title = s?.title || ''; tell(); });
      w.getSounds(a => { state.multi = (a || []).length > 1; tell(); });
    };
    w.bind(E.READY, () => { state.ready = true; info(); });
    w.bind(E.PLAY, () => { state.playing = true; clearError(); info(); });
    w.bind(E.PAUSE, () => { state.playing = false; tell(); });
    w.bind(E.FINISH, () => { state.playing = false; tell(); });
    w.bind(E.PLAY_PROGRESS, e => { state.time = e.currentPosition / 1000; });
    w.bind(E.SEEK, e => { state.time = e.currentPosition / 1000; tell(); });
    w.bind(E.ERROR, () => fail('この曲は埋め込みが禁止されているか、見つかりません。'));
    setInterval(tell, 500);
    api = {
      play: () => w.play(), pause: () => w.pause(), next: () => w.next(), seek: t => w.seekTo(t * 1000),
      load: n => w.load(n.sc, { auto_play: true, visual: true, callback: info })
    };
  });
}

bc.onmessage = ({ data }) => {
  if (!data || data.to !== now.id) return;
  if (data.cmd !== 'load') linked();
  if (data.cmd === 'load') {
    const n = parse(data.hash);
    n.id = now.id;
    if (!n.v && !n.list && !n.sc) return;
    const same = api && !!n.sc === !!now.sc && !(n.v && n.list); // 同じサイトなら、開き直さずに曲だけ替える
    now = n;
    Object.assign(state, { time: 0, dur: 0, title: '', multi: false });
    clearError();
    history.replaceState(null, '', '#' + data.hash);
    if (same) api.load(n); else location.reload();
  } else if (api && ['play', 'pause', 'next', 'seek'].includes(data.cmd)) api[data.cmd](+data.value || 0);
};
addEventListener('hashchange', () => location.reload());

if (now.id && now.sc) soundcloud();
else if (now.id && (now.v || now.list)) youtube();
else { $('note').textContent = '曲が指定されていません。針音のページでリンクを貼ってください。'; $('box').hidden = true; }
}
