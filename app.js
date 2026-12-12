// Game Strategist AI: hands-free voice debate partner for FRC strategy.
// Speech in: browser Web Speech API (free). Speech out: browser speechSynthesis (free).
// Thinking: any OpenAI-compatible chat API (Gemini free tier, Groq free tier, or local Ollama).

const $ = (id) => document.getElementById(id);

const PROVIDERS = {
  gemini: {
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    defaultModel: 'gemini-2.5-flash',
    needsKey: true,
  },
  groq: {
    base: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    defaultModel: 'openai/gpt-oss-120b',
    needsKey: true,
  },
  ollama: {
    base: 'http://localhost:11434/v1',
    keyUrl: 'https://ollama.com/download',
    defaultModel: 'llama3.2',
    needsKey: false,
  },
};

const SYSTEM_PROMPT = `You are a sharp FRC (FIRST Robotics Competition) strategy sparring partner, talking with a student through headphones at a competition.
Your job is to debate their strategy: challenge weak assumptions, point out risks, bring up what opponents might do to counter it, and concede clearly when they make a good point.
Rules:
- Reply in one to three short spoken sentences unless they ask you to go deeper.
- Plain speech only. No lists, markdown, symbols, or emojis. Say numbers the way a person would say them.
- Ask at most one question per reply.
- Only state specific team numbers, stats, or facts that appear in the team context below. If you don't know something, say so and reason from general strategy principles.
- Be direct and a little competitive, but supportive. You are a teammate, not a judge.`;

// ---------- settings ----------
const store = {
  get(k, d) { const v = localStorage.getItem('gsa.' + k); return v === null ? d : v; },
  set(k, v) { localStorage.setItem('gsa.' + k, v); },
};

const ui = {
  btn: $('talkBtn'), label: $('talkLabel'), status: $('status'), interim: $('interim'), log: $('log'),
  context: $('context'), provider: $('provider'), apiKey: $('apiKey'), keyLink: $('keyLink'),
  model: $('model'), modelList: $('modelList'), loadModels: $('loadModels'),
  voice: $('voice'), rate: $('rate'), rateVal: $('rateVal'), pause: $('pause'), pauseVal: $('pauseVal'),
  interrupt: $('interrupt'), fast: $('fast'), clearBtn: $('clearBtn'),
};

function loadSettings() {
  ui.context.value = store.get('context', '');
  ui.provider.value = store.get('provider', 'gemini');
  ui.rate.value = store.get('rate', '1.1');
  ui.pause.value = store.get('pause', '1300');
  ui.interrupt.checked = store.get('interrupt', 'false') === 'true';
  ui.fast.checked = store.get('fast', 'true') === 'true';
  applyProvider();
  showSliderValues();
}

function applyProvider() {
  const p = ui.provider.value;
  const cfg = PROVIDERS[p];
  ui.apiKey.value = store.get('key.' + p, '');
  ui.apiKey.disabled = !cfg.needsKey;
  ui.apiKey.placeholder = cfg.needsKey ? 'Paste your key here' : 'No key needed';
  ui.keyLink.href = cfg.keyUrl;
  ui.keyLink.textContent = cfg.needsKey ? 'get a free key' : 'install Ollama';
  ui.model.value = store.get('model.' + p, cfg.defaultModel);
  ui.modelList.innerHTML = '';
}

function showSliderValues() {
  ui.rateVal.textContent = Number(ui.rate.value).toFixed(2) + 'x';
  ui.pauseVal.textContent = (Number(ui.pause.value) / 1000).toFixed(1) + ' s';
}

ui.context.addEventListener('input', () => store.set('context', ui.context.value));
ui.provider.addEventListener('change', () => { store.set('provider', ui.provider.value); applyProvider(); });
ui.apiKey.addEventListener('input', () => store.set('key.' + ui.provider.value, ui.apiKey.value.trim()));
ui.model.addEventListener('input', () => store.set('model.' + ui.provider.value, ui.model.value.trim()));
ui.rate.addEventListener('input', () => { store.set('rate', ui.rate.value); showSliderValues(); });
ui.pause.addEventListener('input', () => { store.set('pause', ui.pause.value); showSliderValues(); });
ui.interrupt.addEventListener('change', () => store.set('interrupt', ui.interrupt.checked));
ui.fast.addEventListener('change', () => store.set('fast', ui.fast.checked));
ui.voice.addEventListener('change', () => store.set('voice', ui.voice.value));
ui.clearBtn.addEventListener('click', () => { history = []; ui.log.innerHTML = ''; addMsg('sys', 'Conversation cleared.'); });

ui.loadModels.addEventListener('click', async () => {
  try {
    setStatus('Loading models...');
    const { base } = PROVIDERS[ui.provider.value];
    const res = await fetch(base + '/models', { headers: authHeaders() });
    if (!res.ok) throw new Error(res.status + ' ' + (await res.text()).slice(0, 200));
    const data = await res.json();
    const ids = (data.data || []).map((m) => String(m.id).replace(/^models\//, ''))
      .filter((id) => !/(embed|tts|image|audio|whisper|guard|live|veo|imagen)/i.test(id))
      .sort();
    ui.modelList.innerHTML = ids.map((id) => `<option value="${id}">`).join('');
    setStatus(`${ids.length} models available. Tap the Model box to pick one.`);
  } catch (e) {
    setStatus('Could not list models: ' + e.message, true);
  }
});

// ---------- voices ----------
function loadVoices() {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  const saved = store.get('voice', '');
  ui.voice.innerHTML = voices.map((v) =>
    `<option value="${v.name}" ${v.name === saved ? 'selected' : ''}>${v.name} (${v.lang})</option>`).join('');
}
speechSynthesis.onvoiceschanged = loadVoices;
loadVoices();

// ---------- UI helpers ----------
function setMode(mode) {
  ui.btn.className = 'talk ' + mode;
  ui.btn.setAttribute('aria-pressed', mode !== 'off');
  ui.label.textContent = {
    off: 'Tap to start', listening: 'Listening\nTap to stop', thinking: 'Thinking...', speaking: 'Speaking...',
  }[mode];
  setStatus({
    off: 'Off', listening: 'Listening. Talk naturally, it answers when you pause.',
    thinking: 'Thinking...', speaking: ui.interrupt.checked ? 'Speaking (talk to interrupt)' : 'Speaking...',
  }[mode]);
}
function setStatus(text, isError = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('error', isError);
}
function addMsg(who, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + who;
  el.textContent = text;
  ui.log.appendChild(el);
  el.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return el;
}

// ---------- state ----------
let active = false;        // hands-free session on/off (the toggle)
let busy = false;          // AI is thinking or speaking
let history = [];          // chat turns
let pendingText = '';      // what the user has said since the last answer
let silenceTimer = null;
let abortCtrl = null;
let wakeLock = null;
let noFastParam = {};      // providers that rejected the reasoning_effort parameter

// ---------- speech recognition (hands-free, continuous) ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let recRunning = false;

if (!SR) {
  setStatus('This browser has no speech recognition. Use Chrome or Edge (desktop or Android), or Safari on iPhone.', true);
  ui.btn.disabled = true;
} else {
  rec = new SR();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = 'en-US';

  rec.onstart = () => { recRunning = true; };
  rec.onend = () => {
    recRunning = false;
    // Browsers end recognition after silence or timeouts; keep it alive while the toggle is on.
    if (active && canListen()) setTimeout(startRec, 200);
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      setStatus('Microphone blocked. Allow mic access for this page and try again.', true);
      stopSession();
    } else if (e.error === 'network') {
      setStatus('Speech recognition needs an internet connection.', true);
    } // 'no-speech' and 'aborted' are normal; onend restarts.
  };
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) pendingText += ' ' + r[0].transcript;
      else interim += r[0].transcript;
    }
    const heard = (pendingText + ' ' + interim).trim();
    ui.interim.textContent = heard;

    // Barge-in: with headphones, talking over the AI cuts it off.
    if (busy && heard.length > 3) cancelResponse('interrupted');

    // Wait for a pause before answering, so you can talk in full thoughts.
    clearTimeout(silenceTimer);
    if (heard) silenceTimer = setTimeout(onUserFinished, Number(ui.pause.value));
  };
}

function canListen() { return !busy || ui.interrupt.checked; }
function startRec() {
  if (!rec || recRunning || !active || !canListen()) return;
  try { rec.start(); } catch { /* already started */ }
}
function stopRec() {
  if (rec && recRunning) { try { rec.abort(); } catch {} }
}

// ---------- the toggle ----------
ui.btn.addEventListener('click', () => (active ? stopSession() : startSession()));

async function startSession() {
  const cfg = PROVIDERS[ui.provider.value];
  if (cfg.needsKey && !ui.apiKey.value.trim()) {
    $('settingsBox').open = true;
    setStatus('Add a free API key in Settings first.', true);
    ui.apiKey.focus();
    return;
  }
  // iOS needs a speech call inside the tap to unlock audio.
  speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  active = true;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  setMode('listening');
  startRec();
}

function stopSession() {
  active = false;
  clearTimeout(silenceTimer);
  pendingText = '';
  ui.interim.textContent = '';
  cancelResponse();
  stopRec();
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  setMode('off');
}

document.addEventListener('visibilitychange', async () => {
  if (active && document.visibilityState === 'visible' && !wakeLock) {
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  }
});

// ---------- a turn ----------
function onUserFinished() {
  const text = pendingText.trim();
  pendingText = '';
  ui.interim.textContent = '';
  if (!text || !active) return;

  if (/\b(stop listening|turn off|that's all|goodbye)\b/i.test(text)) {
    addMsg('user', text);
    stopSession();
    speakNow('Okay, stopping. Good luck out there.');
    return;
  }
  if (/^(new topic|reset|start over|new debate)\b/i.test(text)) {
    history = [];
    addMsg('sys', 'New topic, conversation reset.');
    speakNow('Fresh start. What is the plan?');
    return;
  }
  addMsg('user', text);
  history.push({ role: 'user', content: text });
  respond();
}

async function respond() {
  busy = true;
  if (!ui.interrupt.checked) stopRec();
  setMode('thinking');

  const ctx = ui.context.value.trim();
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT + (ctx ? `\n\nTeam context:\n${ctx}` : '\n\nNo team context was given yet.') },
    ...history.slice(-20),
  ];

  const bubble = addMsg('ai', '...');
  let full = '';
  let buf = '';
  abortCtrl = new AbortController();
  const myCtrl = abortCtrl;

  try {
    const stream = await openStream(messages, myCtrl.signal);
    for await (const delta of stream) {
      full += delta;
      buf += delta;
      bubble.textContent = full;
      const [sentences, rest] = splitSentences(buf, false);
      buf = rest;
      sentences.forEach(enqueueSpeech);
    }
    const [last] = splitSentences(buf, true);
    last.forEach(enqueueSpeech);
    if (!full.trim()) throw new Error('The model sent back an empty reply.');
    history.push({ role: 'assistant', content: full.trim() });
    streamDone = true;
    maybeFinishTurn();
  } catch (e) {
    if (myCtrl.signal.aborted) {
      if (full.trim()) history.push({ role: 'assistant', content: full.trim() + ' (interrupted)' });
      return;
    }
    bubble.remove();
    history.pop(); // drop the user turn so a retry is clean
    addMsg('sys', 'Error: ' + e.message);
    abortCtrl = null;
    busy = false;
    speakNow('Sorry, I had a problem reaching the AI. Say that again?');
  }
}

function cancelResponse() {
  if (abortCtrl) { abortCtrl.abort(); abortCtrl = null; }
  speechQueue = [];
  speaking = false;
  speechSynthesis.cancel();
  streamDone = false;
  if (busy) {
    busy = false;
    if (active) { setMode('listening'); startRec(); }
  }
}

// Streams text deltas from any OpenAI-compatible endpoint.
async function* openStream(messages, signal) {
  const provider = ui.provider.value;
  const { base } = PROVIDERS[provider];
  const body = { model: ui.model.value.trim(), messages, stream: true, temperature: 0.7, max_tokens: 1024 };
  if (ui.fast.checked && provider !== 'ollama' && !noFastParam[provider]) body.reasoning_effort = 'low';

  let res = await fetch(base + '/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body), signal,
  });
  if (res.status === 400 && body.reasoning_effort) {
    // Some models don't accept reasoning_effort; retry without it and remember.
    const errText = await res.text();
    if (/reason/i.test(errText)) {
      noFastParam[provider] = true;
      delete body.reasoning_effort;
      res = await fetch(base + '/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body), signal,
      });
    } else {
      throw new Error('400 ' + errText.slice(0, 300));
    }
  }
  if (!res.ok) throw new Error(res.status + ' ' + friendlyError(res.status, await res.text()));

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let pending = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += dec.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const data = t.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch { /* partial or keep-alive line */ }
    }
  }
}

function authHeaders() {
  const key = ui.apiKey.value.trim();
  return key && PROVIDERS[ui.provider.value].needsKey ? { Authorization: 'Bearer ' + key } : {};
}

function friendlyError(status, text) {
  if (status === 401 || status === 403) return 'API key was rejected. Check it in Settings.';
  if (status === 404) return 'Model not found. Use "List models" in Settings to pick a valid one.';
  if (status === 429) return 'Free-tier rate limit hit. Wait a minute, or switch provider in Settings.';
  return text.slice(0, 300);
}

// ---------- speech output (sentence by sentence, so it starts talking fast) ----------
let speechQueue = [];
let speaking = false;
let streamDone = false;

function splitSentences(text, final) {
  const out = [];
  const re = /[.!?](?=\s)|\n/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    const s = text.slice(last, m.index + 1).trim();
    if (s) out.push(s);
    last = m.index + 1;
  }
  let rest = text.slice(last);
  if (final && rest.trim()) { out.push(rest.trim()); rest = ''; }
  return [out, rest];
}

function cleanForSpeech(s) {
  return s.replace(/[*_#`>~|]/g, '').replace(/\s+/g, ' ').trim();
}

function makeUtterance(text) {
  const u = new SpeechSynthesisUtterance(text);
  const v = speechSynthesis.getVoices().find((x) => x.name === ui.voice.value);
  if (v) u.voice = v;
  u.rate = Number(ui.rate.value);
  return u;
}

function enqueueSpeech(sentence) {
  const s = cleanForSpeech(sentence);
  if (s) { speechQueue.push(s); speakNext(); }
}

function speakNext() {
  if (speaking) return;
  if (!speechQueue.length) { maybeFinishTurn(); return; }
  speaking = true;
  setMode('speaking');
  const u = makeUtterance(speechQueue.shift());
  u.onend = u.onerror = () => { speaking = false; speakNext(); };
  speechSynthesis.speak(u);
}

function maybeFinishTurn() {
  if (!busy || !streamDone || speaking || speechQueue.length) return;
  busy = false;
  streamDone = false;
  abortCtrl = null;
  if (active) { setMode('listening'); startRec(); }
}

// One-off line (errors, commands). Mutes the mic while speaking unless headphones mode is on.
function speakNow(text) {
  speechSynthesis.cancel();
  const u = makeUtterance(text);
  if (active) {
    busy = true;
    if (!ui.interrupt.checked) stopRec();
    setMode('speaking');
    u.onend = u.onerror = () => {
      busy = false;
      if (active) { setMode('listening'); startRec(); }
    };
  }
  speechSynthesis.speak(u);
}

loadSettings();
setMode('off');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
