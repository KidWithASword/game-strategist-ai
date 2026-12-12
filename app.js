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
- Only state specific team numbers, stats, or facts that appear in the team context or in lookup results. If you don't know something, say so and reason from general strategy principles.
- Be direct and a little competitive, but supportive. You are a teammate, not a judge.`;

function liveDataPrompt() {
  if (!ui.tbaKey.value.trim()) return '\n\nLive data lookups are not set up, so you only know what is in the team context.';
  return `\n\nLive data: you can look up real FRC data with your tools (The Blue Alliance schedule, ranks and OPR, plus Match13 xP ratings and win predictions when available). Our team is ${teamNumber()}. Today is ${new Date().toDateString()}.
- When they mention our next match, partners, opponents, rank, or any team's numbers, look it up first instead of guessing. get_my_team_status covers most "our next match" questions in one call.
- After a lookup, say only the few facts that matter for the argument (who, rank, the standout stat, win chance), then get back to debating.
- OPR and xP are estimated points a team adds per match. Higher is better. Win chance comes from Match13.
- If a lookup says data is unavailable, say so briefly and carry on with what you have.`;
}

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
  teamNum: $('teamNum'), tbaKey: $('tbaKey'), m13Key: $('m13Key'), m13Relay: $('m13Relay'),
  eventOverride: $('eventOverride'), m13Status: $('m13Status'),
};

const teamNumber = () => Number(ui.teamNum.value) || 341;

// Live-data settings: saved on this device only, then handed to the data module.
const DATA_FIELDS = { teamNum: 'team', tbaKey: 'tbaKey', m13Key: 'm13Key', m13Relay: 'm13Relay', eventOverride: 'eventOverride' };
function syncData() {
  FRCData.configure({
    team: teamNumber(),
    tbaKey: ui.tbaKey.value.trim(),
    m13Key: ui.m13Key.value.trim(),
    m13Relay: ui.m13Relay.value.trim(),
    eventOverride: ui.eventOverride.value.trim().toLowerCase(),
  });
  ui.m13Status.textContent = FRCData.m13Status();
}
for (const [id, key] of Object.entries(DATA_FIELDS)) {
  ui[id].value = store.get('data.' + key, id === 'teamNum' ? '341' : '');
  ui[id].addEventListener('input', () => { store.set('data.' + key, ui[id].value.trim()); syncData(); });
}
syncData();
$('dataBox').addEventListener('toggle', syncData);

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
    { role: 'system', content: SYSTEM_PROMPT + liveDataPrompt() + (ctx ? `\n\nTeam context:\n${ctx}` : '\n\nNo team context was given yet.') },
    ...history.slice(-20),
  ];
  const useTools = !!ui.tbaKey.value.trim();

  const bubble = addMsg('ai', '...');
  let full = '';
  let buf = '';
  let saidChecking = false;
  abortCtrl = new AbortController();
  const myCtrl = abortCtrl;

  try {
    // The AI may ask for lookups; run them and let it continue, up to a few rounds.
    for (let round = 0; round < 5; round++) {
      let toolCalls = null;
      let roundText = '';
      for await (const ev of openStream(messages, myCtrl.signal, useTools && round < 4)) {
        if (ev.toolCalls) { toolCalls = ev.toolCalls; continue; }
        full += ev.text;
        roundText += ev.text;
        buf += ev.text;
        bubble.textContent = full;
        const [sentences, rest] = splitSentences(buf, false);
        buf = rest;
        sentences.forEach(enqueueSpeech);
      }
      if (!toolCalls?.length) break;

      const [said] = splitSentences(buf, true);
      said.forEach(enqueueSpeech);
      buf = '';
      if (!roundText.trim() && !saidChecking) enqueueSpeech('Let me check.');
      saidChecking = true;
      const names = toolCalls.map((c) => c.function.name.replace(/_/g, ' ')).join(', ');
      setStatus('Looking up: ' + names);
      bubble.textContent = (full ? full + '\n' : '') + '(looking up ' + names + '...)';

      messages.push({ role: 'assistant', content: roundText || null, tool_calls: toolCalls });
      const results = await Promise.all(toolCalls.map((c) => FRCData.runTool(c.function.name, c.function.arguments)));
      if (myCtrl.signal.aborted) throw new Error('aborted');
      toolCalls.forEach((c, i) => messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(results[i]) }));
      syncData(); // refresh the Match13 status line
      if (full && !/\s$/.test(full)) full += ' ';
    }
    bubble.textContent = full;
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

// Streams from any OpenAI-compatible endpoint. Yields {text} pieces, then {toolCalls} if the AI asked for lookups.
let noToolsSupport = {};  // models that rejected tools
async function* openStream(messages, signal, withTools) {
  const provider = ui.provider.value;
  const { base } = PROVIDERS[provider];
  const model = ui.model.value.trim();
  const body = { model, messages, stream: true, temperature: 0.7, max_tokens: 1024 };
  if (ui.fast.checked && provider !== 'ollama' && !noFastParam[provider]) body.reasoning_effort = 'low';
  if (withTools && !noToolsSupport[provider + model]) body.tools = FRCData.toolSchemas;

  const post = () => fetch(base + '/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body), signal,
  });
  let res = await post();
  // Retry once per unsupported option (reasoning_effort, tools), and remember it.
  for (let i = 0; i < 2 && res.status === 400; i++) {
    const errText = await res.text();
    if (body.reasoning_effort && /reason/i.test(errText)) {
      noFastParam[provider] = true;
      delete body.reasoning_effort;
    } else if (body.tools && /tool|function/i.test(errText)) {
      noToolsSupport[provider + model] = true;
      delete body.tools;
      addMsg('sys', 'This model does not support live data lookups. Pick another model in Settings to use them.');
    } else {
      throw new Error('400 ' + errText.slice(0, 300));
    }
    res = await post();
  }
  if (!res.ok) throw new Error(res.status + ' ' + friendlyError(res.status, await res.text()));

  const calls = [];
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let pending = '';
  read: while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += dec.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const data = t.slice(5).trim();
      if (data === '[DONE]') break read;
      let delta;
      try { delta = JSON.parse(data).choices?.[0]?.delta; } catch { continue; /* partial or keep-alive line */ }
      if (!delta) continue;
      if (delta.content) yield { text: delta.content };
      for (const tc of delta.tool_calls || []) {
        // Tool calls arrive in pieces; stitch them together by index.
        const i = Number.isInteger(tc.index) ? tc.index : (tc.id || !calls.length ? calls.length : calls.length - 1);
        const c = (calls[i] ||= { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (tc.id) c.id = tc.id;
        if (tc.function?.name && !c.function.name) c.function.name = tc.function.name;
        if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
        if (tc.extra_content) c.extra_content = tc.extra_content; // Gemini keeps its "thought signature" here
      }
    }
  }
  const done = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || 'call_' + i }));
  if (done.length) yield { toolCalls: done };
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
