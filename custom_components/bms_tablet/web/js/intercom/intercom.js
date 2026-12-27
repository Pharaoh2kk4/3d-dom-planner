// Голосовой и видеозвонок между устройствами «BMS Дом»: звук и картинка идут
// напрямую (WebRTC), Home Assistant только пересылает короткие сигналы
// (bms_tablet/intercom/*).
//
// Состояния: idle → calling (я звоню) | incoming (мне звонят) → connected → idle.
// Работает, пока приложение открыто. Микрофон и камеру браузер даёт только на
// https:// (или localhost).

const RING_TIMEOUT_MS = 45000;
const ID_KEY = 'bms-intercom-id';
const NAME_KEY = 'bms-intercom-name';
const HISTORY_KEY = 'bms-intercom-history';
const HISTORY_MAX = 30;
const GONE_GRACE_MS = 15000; // столько ждём, если собеседник на миг пропал из списка во время разговора

// Мелодии: [частота или несколько, начало с, длительность с, громкость].
const TONES = {
  // Входящий: электронный звонок, как у обычного телефона. Два «трр-трр» подряд, потом пауза.
  // warble — тон, который быстро перескакивает между двумя частотами (rate раз в секунду).
  incoming: { warble: [{ start: 0, dur: 0.85, lo: 1100, hi: 1400, rate: 16, gain: 0.07 }, { start: 1.05, dur: 0.85, lo: 1100, hi: 1400, rate: 16, gain: 0.07 }], every: 4000, vibrate: [400, 200, 400] },
  // Гудки как на городском телефоне (США): двойной тон 440+480 Гц, звучит долго, пауза короткая.
  ringback: { seq: [[[440, 480], 0, 3.0, 0.1]], every: 4000 },
  connect: { seq: [[800, 0, 0.09, 0.12], [1000, 0.11, 0.12, 0.12]] },
  end: { seq: [[1000, 0, 0.09, 0.12], [800, 0.11, 0.14, 0.12]] },
  // «Занято»: тот же двойной тон, но короткими гудками (480+620 Гц), три раза.
  busy: { seq: [[[480, 620], 0, 0.5, 0.1], [[480, 620], 1.0, 0.5, 0.1], [[480, 620], 2.0, 0.5, 0.1]] },
};

/** Дверной звонок: «дин-дон», чтобы не спутать со звонком с другого планшета. */
TONES.door = { seq: [[[660, 1320], 0, 0.55, 0.12], [[520, 1040], 0.6, 0.9, 0.12]], every: 3500, vibrate: [300, 150, 300] };

export function micAvailable() {
  return Boolean(globalThis.isSecureContext && navigator.mediaDevices?.getUserMedia && globalThis.RTCPeerConnection);
}

function deviceId() {
  let id = null;
  try { id = localStorage.getItem(ID_KEY); } catch { /* приватный режим */ }
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    id = 'web-' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(ID_KEY, id); } catch { /* не запомнится — не беда */ }
  }
  return id;
}

function deviceKind() {
  const ua = navigator.userAgent || '';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  return 'браузер';
}

function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter((e) => e && typeof e.at === 'number').slice(0, HISTORY_MAX) : [];
  } catch { return []; }
}

function newCallId() {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * @param conn  клиент из ha/connection.js
 * @param onChange вызывается при любом изменении состояния (перерисовать экран)
 */
export function createIntercom({ conn, onChange }) {
  const id = deviceId();
  const secure = micAvailable();
  const state = {
    id, secure, phase: 'idle', peers: [], peer: null, callId: null,
    muted: false, camOff: false, error: '', since: 0, ready: false,
    route: '',             // как идёт звонок: по локальной сети / напрямую / через ретранслятор
    relayConfigured: false,
    push: 'unknown',       // уведомления о звонке: unsupported / blocked / denied / off / on
    media: 'unknown',      // доступ к микрофону и камере: granted / prompt / denied / unknown
    video: false,          // в этом звонке есть моя камера
    incomingVideo: false,  // входящий вызов — видеозвонок
    remoteVideo: false,    // от собеседника идёт картинка
    history: loadHistory(), // последние вызовы этого устройства
    unseen: 0,             // пропущенных, которые ещё не открывали
  };
  state.unseen = state.history.filter((e) => e.outcome === 'missed' && !e.seen).length;

  let name = '';
  let pc = null;
  let stream = null;
  let pendingOffer = null;
  let pendingIce = [];
  let iceServers = [];
  let ringTimer = null;
  let goneTimer = null;
  let call = null; // сведения о текущем вызове для истории
  let tickTimer = null;
  let unsubscribe = null;
  let audioCtx = null;
  let toneLoop = null;
  let ctl = null;          // канал управления между устройствами (сообщает о камере)
  let videoSender = null;  // отправитель видео: нужен, чтобы выключить камеру совсем
  let wake = null;         // не даём экрану погаснуть во время разговора

  // Скрытый элемент для звука собеседника и сцена с видео (вне перерисовки экрана).
  const audio = document.createElement('audio');
  audio.autoplay = true;
  audio.setAttribute('playsinline', '');
  audio.style.display = 'none';
  document.body.appendChild(audio);

  const stage = document.createElement('div');
  stage.id = 'ic-stage';
  const remoteEl = document.createElement('video');
  remoteEl.className = 'remote';
  remoteEl.autoplay = true;
  remoteEl.muted = true; // звук играет отдельный <audio>, чтобы не удваивался
  remoteEl.setAttribute('playsinline', '');
  const localEl = document.createElement('video');
  localEl.className = 'local';
  localEl.autoplay = true;
  localEl.muted = true;
  localEl.setAttribute('playsinline', '');
  stage.append(remoteEl, localEl);
  document.body.appendChild(stage);

  function syncStage() {
    const active = state.video || state.remoteVideo;
    const show = active && ['calling', 'connected'].includes(state.phase);
    stage.classList.toggle('on', show);
    document.body.classList.toggle('ic-video', show);
    stage.classList.toggle('no-remote', show && !state.remoteVideo);
    localEl.style.display = state.video && !state.camOff ? '' : 'none';
  }

  const change = () => {
    syncStage();
    try { onChange(); } catch (error) { console.error('[bms] intercom', error); }
  };

  // ------------------------------------------------------------ звуки

  function unlockAudio() {
    try {
      audioCtx ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (audioCtx.state === 'running') {
        for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) document.removeEventListener(type, unlockAudio, true);
      }
    } catch { /* без звука — только экран */ }
  }
  // Закрыли вкладку или приложение посреди звонка — сообщаем собеседнику сразу.
  addEventListener('pagehide', () => {
    if (state.phase !== 'idle' && state.peer) {
      conn.sendMessage({ type: 'bms_tablet/intercom/signal', from: id, to: state.peer.id, call_id: state.callId, kind: 'hangup' }).catch(() => {});
    }
  });
  // Автозвук разрешают только после касания: слушаем, пока контекст не заработает.
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) document.addEventListener(type, unlockAudio, true);

  function playOnce(spec) {
    if (!audioCtx || audioCtx.state !== 'running') return;
    const now = audioCtx.currentTime;
    for (const w of spec.warble || []) {
      const osc = audioCtx.createOscillator();
      const lowpass = audioCtx.createBiquadFilter();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 2600; // без резкого «писка»: звук мягче, но остаётся звонком
      for (let t = 0, high = true; t < w.dur; t += 1 / (2 * w.rate), high = !high) {
        osc.frequency.setValueAtTime(high ? w.hi : w.lo, now + w.start + t);
      }
      gain.gain.setValueAtTime(0.0001, now + w.start);
      gain.gain.exponentialRampToValueAtTime(w.gain, now + w.start + 0.03);
      gain.gain.setValueAtTime(w.gain, now + w.start + w.dur - 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + w.start + w.dur);
      osc.connect(lowpass).connect(gain).connect(audioCtx.destination);
      osc.start(now + w.start);
      osc.stop(now + w.start + w.dur + 0.05);
    }
    for (const [freq, start, dur, gainValue = 0.22] of spec.seq || []) {
      for (const f of [].concat(freq)) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.frequency.value = f;
        // Ровный тон с плавным началом и концом, как в телефонной линии (а не затухающий «бип»).
        const edge = Math.min(0.03, dur / 3);
        gain.gain.setValueAtTime(0.0001, now + start);
        gain.gain.exponentialRampToValueAtTime(gainValue, now + start + edge);
        gain.gain.setValueAtTime(gainValue, now + start + dur - edge);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.05);
      }
    }
    if (spec.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(spec.vibrate);
  }

  function stopTone() {
    clearInterval(toneLoop);
    toneLoop = null;
  }

  /** Короткий сигнал или (если у мелодии есть every) повтор, пока не вызовут stopTone(). */
  function tone(kind) {
    stopTone();
    const spec = TONES[kind];
    if (!spec) return;
    unlockAudio();
    playOnce(spec);
    if (spec.every) toneLoop = setInterval(() => playOnce(spec), spec.every);
  }

  // ------------------------------------------------------------ сигналы

  function send(to, kind, data) {
    return conn.sendMessage({ type: 'bms_tablet/intercom/signal', from: id, to, call_id: state.callId, kind, data }).catch((error) => {
      if (kind === 'offer') fail(error?.code === 'offline' ? 'Устройство не в сети' : error?.code === 'no_mic' ? 'У собеседника нет микрофона: ему нужно открыть дом по https' : 'Не удалось позвонить');
    });
  }

  /** Записать вызов в историю: состоялся, пропущен, отклонён или без ответа. */
  function finishCall() {
    if (!call) return;
    const done = call;
    call = null;
    let outcome;
    if (done.answeredAt) outcome = 'ok';
    else if (done.dir === 'in') outcome = done.declined ? 'declined' : 'missed';
    else outcome = done.reached ? 'noanswer' : null; // не дозвонились до устройства — не вызов
    if (!outcome) return;
    const entry = {
      at: done.at, dir: done.dir, peerId: done.peerId, name: done.name, video: done.video, outcome,
      sec: done.answeredAt ? Math.max(1, Math.round((Date.now() - done.answeredAt) / 1000)) : 0,
      seen: outcome !== 'missed',
    };
    state.history = [entry, ...state.history].slice(0, HISTORY_MAX);
    if (outcome === 'missed') state.unseen += 1;
    saveHistory();
  }

  function saveHistory() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history)); } catch { /* не запомнится — не беда */ }
  }

  function cleanup() {
    finishCall();
    clearTimeout(goneTimer);
    goneTimer = null;
    clearTimeout(ringTimer);
    clearInterval(tickTimer);
    ringTimer = tickTimer = null;
    stopTone();
    if (pc) {
      pc.onicecandidate = pc.ontrack = pc.ondatachannel = pc.onconnectionstatechange = pc.oniceconnectionstatechange = null;
      try { pc.close(); } catch { /* уже закрыт */ }
      pc = null;
    }
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    ctl = null;
    videoSender = null;
    wake?.release?.().catch(() => {});
    wake = null;
    audio.srcObject = null;
    remoteEl.srcObject = null;
    localEl.srcObject = null;
    pendingOffer = null;
    pendingIce = [];
    state.phase = 'idle';
    state.peer = null;
    state.callId = null;
    state.muted = false;
    state.camOff = false;
    state.video = false;
    state.incomingVideo = false;
    state.remoteVideo = false;
    state.route = '';
  }

  function fail(message, sound = 'end') {
    const wasActive = state.phase !== 'idle';
    cleanup();
    state.error = message;
    if (wasActive) tone(sound);
    change();
  }

  function startTicker() {
    clearInterval(tickTimer);
    tickTimer = setInterval(change, 1000); // секундомер разговора
  }

  function attachRemote(event) {
    const remoteStream = event.streams[0] || new MediaStream([event.track]);
    audio.srcObject = remoteStream;
    audio.play?.().catch(() => {});
    if (event.track.kind === 'video') {
      remoteEl.srcObject = remoteStream;
      remoteEl.play?.().catch(() => {});
      state.remoteVideo = true;
      const off = () => { state.remoteVideo = false; change(); };
      event.track.onmute = off;
      event.track.onunmute = () => { state.remoteVideo = true; change(); };
      event.track.onended = off;
      change();
    }
  }

  function sendCtl(message) {
    try { if (ctl?.readyState === 'open') ctl.send(JSON.stringify(message)); } catch { /* канал закрылся */ }
  }

  function setupCtl(channel) {
    ctl = channel;
    channel.onopen = () => sendCtl({ video: state.video && !state.camOff });
    channel.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (typeof message.video === 'boolean') {
          state.remoteVideo = message.video;
          change();
        }
      } catch { /* чужое сообщение */ }
    };
  }

  /** Как реально идёт звонок: показываем в панели, чтобы было видно, нужен ли ретранслятор. */
  async function detectRoute() {
    try {
      const stats = await pc.getStats();
      const byId = new Map();
      stats.forEach((report) => byId.set(report.id, report));
      let pair = null;
      stats.forEach((report) => {
        if (report.type === 'transport' && report.selectedCandidatePairId) pair = byId.get(report.selectedCandidatePairId);
      });
      if (!pair) stats.forEach((report) => { if (report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded') pair = report; });
      const local = byId.get(pair?.localCandidateId)?.candidateType;
      const remote = byId.get(pair?.remoteCandidateId)?.candidateType;
      if (!local || !remote) return;
      state.route = local === 'relay' || remote === 'relay' ? 'через ретранслятор' : (local === 'host' && remote === 'host' ? 'по локальной сети' : 'напрямую');
      change();
    } catch { /* статистика недоступна — не страшно */ }
  }

  async function makePeerConnection(peerId, isCaller) {
    pc = new RTCPeerConnection({ iceServers });
    if (isCaller) setupCtl(pc.createDataChannel('ctl'));
    else pc.ondatachannel = (event) => setupCtl(event.channel);
    pc.onicecandidate = (event) => {
      if (event.candidate) send(peerId, 'ice', { candidate: event.candidate.toJSON() });
    };
    pc.ontrack = attachRemote;
    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === 'connected') {
        clearTimeout(ringTimer);
        state.phase = 'connected';
        state.error = '';
        state.since = Date.now();
        if (call) call.answeredAt = state.since;
        tone('connect');
        startTicker();
        detectRoute();
        navigator.wakeLock?.request('screen').then((lock) => { wake = lock; if (state.phase === 'idle') lock.release().catch(() => {}); }).catch(() => {});
        change();
      } else if (['failed', 'closed'].includes(pc.connectionState) && state.phase !== 'idle') {
        fail(pc.connectionState === 'failed'
          ? (state.relayConfigured ? 'Связь прервалась' : 'Связь прервалась: между разными сетями нужен TURN-сервер (не настроен)')
          : '');
      }
    };
    for (const track of stream.getTracks()) {
      const sender = pc.addTrack(track, stream);
      if (track.kind === 'video') videoSender = sender;
    }
    if (state.video) {
      localEl.srcObject = stream;
      localEl.play?.().catch(() => {});
    }
  }

  const MEDIA_KEY = 'bms-intercom-media';
  const PUSH_SW = '/bms_tablet_push/sw.js';
  const PUSH_SCOPE = '/bms_tablet_push/';

  // ---- push-уведомления о звонке, когда приложение закрыто

  function pushSupported() {
    return micAvailable() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }

  /** iPhone и iPad дают уведомления только приложению, добавленному на экран «Домой». */
  function needsHomeScreen() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const installed = navigator.standalone === true || globalThis.matchMedia?.('(display-mode: standalone)').matches;
    return ios && !installed;
  }

  function keyBytes(base64url) {
    const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }

  async function pushRegistration() {
    const reg = await navigator.serviceWorker.register(PUSH_SW, { scope: PUSH_SCOPE });
    if (reg.active) return reg;
    const worker = reg.installing || reg.waiting;
    await new Promise((resolve) => {
      if (!worker) return resolve();
      worker.addEventListener('statechange', () => { if (worker.state === 'activated') resolve(); });
      setTimeout(resolve, 8000);
    });
    return reg;
  }

  async function sendSubscription(sub) {
    await conn.sendMessage({ type: 'bms_tablet/intercom/push_subscribe', device_id: id, subscription: sub.toJSON() });
  }

  /** Узнать состояние уведомлений и, если они уже включены, обновить подписку на сервере. */
  async function refreshPush() {
    let result = 'unsupported';
    try {
      if (pushSupported()) {
        if (needsHomeScreen()) result = 'blocked';
        else if (Notification.permission === 'denied') result = 'denied';
        else {
          result = 'off';
          if (Notification.permission === 'granted') {
            const reg = await navigator.serviceWorker.getRegistration(PUSH_SCOPE);
            const sub = await reg?.pushManager.getSubscription();
            if (sub) { await sendSubscription(sub); result = 'on'; }
          }
        }
      }
    } catch (error) { console.warn('[bms] intercom push', error); result = state.push === 'on' ? 'on' : 'off'; }
    if (result !== state.push) { state.push = result; change(); }
  }

  /** Убрать уведомление о звонке: приложение открыто и вызов виден на экране. */
  async function closeCallNotification(callId) {
    try {
      const reg = await navigator.serviceWorker?.getRegistration(PUSH_SCOPE);
      (await reg?.getNotifications({ tag: 'bms-call-' + callId }))?.forEach((n) => n.close());
    } catch { /* не страшно */ }
  }

  function reportVisibility() {
    if (!id || !unsubscribe) return;
    conn.sendMessage({ type: 'bms_tablet/intercom/visibility', device_id: id, visible: document.visibilityState === 'visible' }).catch(() => {});
  }

  /** Узнаём, разрешены ли микрофон и камера, не показывая запроса. Браузеры без такой возможности (Safari) — по нашей отметке. */
  async function refreshMedia() {
    let result = 'unknown';
    try {
      const parts = await Promise.all(['microphone', 'camera'].map(async (name) => {
        const status = await navigator.permissions.query({ name });
        status.onchange = refreshMedia;
        return status.state;
      }));
      result = parts.includes('denied') ? 'denied' : (parts.every((p) => p === 'granted') ? 'granted' : 'prompt');
    } catch {
      try { result = localStorage.getItem(MEDIA_KEY) === '1' ? 'granted' : 'prompt'; } catch { result = 'prompt'; }
    }
    if (result !== state.media) { state.media = result; change(); }
  }

  /** Микрофон (и камера, если нужна). Камера не разрешена — звоним без неё, но говорим об этом. */
  async function grabMedia(wantVideo) {
    const audioConstraints = { echoCancellation: true, noiseSuppression: true };
    try {
      if (wantVideo) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
          state.video = true;
          return true;
        } catch (error) {
          if (error?.name === 'NotAllowedError') state.error = 'Камера не разрешена — звоним только голосом';
          else state.error = 'Камера недоступна — звоним только голосом';
        }
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      state.video = false;
      refreshMedia();
      return true;
    } catch (error) {
      fail(error?.name === 'NotAllowedError' ? 'Нет доступа к микрофону — разрешите его в настройках браузера' : 'Микрофон недоступен', 'busy');
      return false;
    }
  }

  async function loadIceServers() {
    try {
      const res = await conn.sendMessage({ type: 'bms_tablet/intercom/ice_servers' });
      iceServers = Array.isArray(res?.ice_servers) ? res.ice_servers : [];
      state.relayConfigured = Boolean(res?.relay);
    } catch { /* не вышло обновить — остаются прежние серверы */ }
  }

  // ------------------------------------------------------------ входящие сигналы

  async function onSignal(msg) {
    const { from, from_name: fromName, call_id: callId, kind, data } = msg;
    if (kind === 'offer') {
      if (!state.secure || state.phase !== 'idle') {
        conn.sendMessage({ type: 'bms_tablet/intercom/signal', from: id, to: from, call_id: callId, kind: 'busy' }).catch(() => {});
        return;
      }
      state.phase = 'incoming';
      state.peer = { id: from, name: fromName };
      state.callId = callId;
      state.error = '';
      state.incomingVideo = Boolean(data?.video);
      call = { dir: 'in', peerId: from, name: fromName, video: state.incomingVideo, at: Date.now(), reached: true };
      pendingOffer = data?.sdp;
      tone('incoming');
      closeCallNotification(callId);
      ringTimer = setTimeout(() => api.decline('timeout'), RING_TIMEOUT_MS);
      change();
      send(from, 'ringing');
      return;
    }
    if (callId !== state.callId || from !== state.peer?.id) return; // чужой или устаревший вызов
    if (kind === 'ringing') { if (call) call.reached = true; return; }
    if (kind === 'busy') return fail(`${state.peer.name} сейчас разговаривает`, 'busy');
    if (kind === 'hangup') return fail(state.phase === 'incoming' ? 'Вызов отменён' : '');
    if (kind === 'answer' && pc) {
      stopTone(); // дальше — разговор, «длинные гудки» не нужны
      await pc.setRemoteDescription({ type: 'answer', sdp: data?.sdp });
      for (const c of pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      return;
    }
    if (kind === 'ice' && data?.candidate) {
      if (pc?.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else pendingIce.push(data.candidate);
    }
  }

  // ------------------------------------------------------------ действия

  async function connect() {
    unsubscribe = await conn.subscribeCommand({ type: 'bms_tablet/intercom/subscribe', device_id: id, name, can_call: state.secure }, (event) => {
      if (event.type === 'peers') {
        state.peers = event.peers.filter((p) => p.device_id !== id);
        state.ready = true;
        // Собеседник закрыл приложение или пропала связь — не ждём, пока оборвётся соединение.
        const gone = state.phase !== 'idle' && state.peer && !state.peers.some((p) => p.device_id === state.peer.id && p.online !== false);
        if (!gone) {
          clearTimeout(goneTimer);
          goneTimer = null;
          change();
        } else if (state.phase === 'connected') {
          // Короткий обрыв связи с HA не должен рвать разговор: звук идёт напрямую. Ждём, вернётся ли собеседник.
          goneTimer ||= setTimeout(() => {
            goneTimer = null;
            if (state.phase === 'connected' && !state.peers.some((p) => p.device_id === state.peer?.id && p.online !== false)) fail('Собеседник отключился');
          }, GONE_GRACE_MS);
          change();
        } else {
          fail(state.phase === 'incoming' ? 'Вызов отменён' : 'Собеседник отключился');
        }
      } else if (event.type === 'signal') {
        onSignal(event).catch((error) => console.error('[bms] intercom signal', error));
      }
    }).catch((error) => { console.warn('[bms] intercom off', error); return null; });
  }

  const api = {
    state,

    async start() {
      if (micAvailable()) refreshMedia();
      const user = await conn.sendMessage({ type: 'auth/current_user' }).catch(() => null);
      let saved = null;
      try { saved = localStorage.getItem(NAME_KEY); } catch { /* ничего */ }
      name = saved || `${user?.name || 'Гость'} · ${deviceKind()}`;
      state.name = name;
      // Без https микрофона нет: звонить и принимать нельзя, но в списке видно всех и нас видно.
      if (state.secure) await loadIceServers();
      await connect();
      if (state.secure) { refreshPush(); reportVisibility(); document.addEventListener('visibilitychange', reportVisibility); }
    },

    /** Один раз спросить микрофон и камеру вместе; дальше браузер помнит выбор и при звонках не спрашивает. */
    async allowMedia() {
      if (!micAvailable()) return;
      let granted = false;
      for (const video of [true, false]) {
        try {
          const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video });
          probe.getTracks().forEach((t) => t.stop());
          granted = true;
          break;
        } catch { /* пробуем без камеры */ }
      }
      if (granted) { try { localStorage.setItem(MEDIA_KEY, '1'); } catch { /* ничего */ } }
      await refreshMedia();
    },

    /** Включить уведомления о звонке (по нажатию кнопки: браузер спросит разрешение). */
    async enablePush() {
      if (!pushSupported() || needsHomeScreen()) return refreshPush();
      try {
        if ((await Notification.requestPermission()) !== 'granted') return refreshPush();
        const { public_key: key } = await conn.sendMessage({ type: 'bms_tablet/intercom/push_key' });
        const reg = await pushRegistration();
        const sub = (await reg.pushManager.getSubscription())
          || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
        await sendSubscription(sub);
        state.push = 'on';
        change();
      } catch (error) {
        console.warn('[bms] intercom push enable', error);
        state.error = 'Не удалось включить уведомления';
        change();
      }
    },

    async disablePush() {
      try {
        const reg = await navigator.serviceWorker.getRegistration(PUSH_SCOPE);
        await (await reg?.pushManager.getSubscription())?.unsubscribe();
        await conn.sendMessage({ type: 'bms_tablet/intercom/push_unsubscribe', device_id: id });
      } catch (error) { console.warn('[bms] intercom push disable', error); }
      state.push = 'off';
      change();
    },

    /** Переименовать это устройство (имя видят все в списке). Пока идёт звонок — нельзя. */
    async rename(newName) {
      const value = String(newName || '').trim().slice(0, 80);
      if (!value || value === name || state.phase !== 'idle') return;
      name = value;
      state.name = value;
      try { localStorage.setItem(NAME_KEY, value); } catch { /* не запомнится — не беда */ }
      unsubscribe?.();
      await connect();
      change();
    },

    stop() { document.removeEventListener('visibilitychange', reportVisibility); unsubscribe?.(); cleanup(); },

    /** Позвонить. video: true — видеозвонок (камера включится, если её разрешат). */
    async call(peerId, { video = false } = {}) {
      if (state.phase !== 'idle' || !state.secure) return;
      const peer = state.peers.find((p) => p.device_id === peerId);
      if (!peer || peer.can_call === false) return;
      unlockAudio();
      state.error = '';
      state.peer = { id: peerId, name: peer.name };
      state.callId = newCallId();
      call = { dir: 'out', peerId, name: peer.name, video: Boolean(video), at: Date.now(), reached: false };
      state.phase = 'calling';
      tone('ringback');
      change();
      if (!(await grabMedia(video))) return;
      try {
        await loadIceServers(); // доступы к TURN живут сутки — берём свежие перед каждым звонком
        await makePeerConnection(peerId, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        ringTimer = setTimeout(() => api.hangup('Нет ответа'), RING_TIMEOUT_MS);
        change();
        await send(peerId, 'offer', { sdp: offer.sdp, video: state.video });
      } catch (error) {
        console.error('[bms] intercom call', error);
        fail('Не удалось позвонить');
      }
    },

    /** Ответить. audioOnly: true — без своей камеры, даже если звонят с видео. */
    async accept({ audioOnly = false } = {}) {
      if (state.phase !== 'incoming' || !pendingOffer) return;
      unlockAudio();
      stopTone();
      clearTimeout(ringTimer);
      const peerId = state.peer.id;
      const sdp = pendingOffer;
      const wantVideo = state.incomingVideo && !audioOnly;
      if (!(await grabMedia(wantVideo))) {
        conn.sendMessage({ type: 'bms_tablet/intercom/signal', from: id, to: peerId, call_id: state.callId, kind: 'hangup' }).catch(() => {});
        return;
      }
      try {
        await loadIceServers();
        await makePeerConnection(peerId, false);
        await pc.setRemoteDescription({ type: 'offer', sdp });
        for (const c of pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        pendingOffer = null;
        await send(peerId, 'answer', { sdp: answer.sdp });
        audio.play?.().catch(() => {});
        change();
      } catch (error) {
        console.error('[bms] intercom accept', error);
        fail('Не удалось ответить');
      }
    },

    decline(by = 'user') {
      if (state.phase === 'idle') return;
      if (call && by === 'user') call.declined = true;
      const peerId = state.peer?.id;
      if (peerId) send(peerId, 'hangup');
      cleanup();
      change();
    },

    hangup(reason = '') {
      if (state.phase === 'idle') return;
      const peerId = state.peer?.id;
      if (peerId) send(peerId, 'hangup');
      cleanup();
      state.error = reason;
      tone('end');
      change();
    },

    toggleMute() {
      state.muted = !state.muted;
      stream?.getAudioTracks().forEach((t) => { t.enabled = !state.muted; });
      change();
    },

    /** Выключить или включить свою камеру. Выключенная камера совсем не работает (гаснет индикатор). */
    async toggleCamera() {
      if (!state.video || !pc || state.busyCamera) return;
      state.busyCamera = true;
      try {
        if (!state.camOff) {
          stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });
          await videoSender?.replaceTrack(null);
          localEl.srcObject = null;
          state.camOff = true;
          sendCtl({ video: false });
        } else {
          const fresh = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
          const track = fresh.getVideoTracks()[0];
          stream.addTrack(track);
          await videoSender?.replaceTrack(track);
          localEl.srcObject = stream;
          localEl.play?.().catch(() => {});
          state.camOff = false;
          sendCtl({ video: true });
        }
      } catch (error) {
        console.warn('[bms] intercom camera', error);
        state.error = 'Не удалось включить камеру';
      } finally {
        state.busyCamera = false;
        change();
      }
    },

    /** Звонок в дверь; во время разговора по интеркому молчит. */
    ring(on) {
      if (state.phase !== 'idle') return;
      if (on) tone('door'); else stopTone();
    },

    dismissError() { state.error = ''; change(); },

    /** Окно интеркома открыли — пропущенные считаем просмотренными. */
    markSeen() {
      if (!state.unseen) return;
      state.history.forEach((e) => { e.seen = true; });
      state.unseen = 0;
      saveHistory();
      change();
    },

    clearHistory() {
      state.history = [];
      state.unseen = 0;
      saveHistory();
      change();
    },
  };
  return api;
}
