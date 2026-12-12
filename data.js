// Live FRC data for the AI: The Blue Alliance (schedule, alliances, ranks, OPR)
// and Match13 (xP / EPA ratings, match win predictions), with caching and Match13 rate limiting.

const FRCData = (() => {
  const TBA_BASE = 'https://www.thebluealliance.com/api/v3';
  const CACHE_MS = 60 * 1000;          // TBA results reused for 1 minute
  const M13_CACHE_MS = 2 * 60 * 1000;  // Match13 results reused for 2 minutes
  const cache = new Map();

  let cfg = { team: 341, tbaKey: '', m13Key: '', m13Relay: '', eventOverride: '' };
  function configure(next) { cfg = { ...cfg, ...next }; }

  // ---------- The Blue Alliance ----------
  async function tba(path, ttl = CACHE_MS) {
    if (!cfg.tbaKey) throw new Error('No Blue Alliance key set in Settings.');
    const hit = cache.get('tba' + path);
    if (hit && Date.now() - hit.t < ttl) return hit.data;
    const res = await fetch(TBA_BASE + path, { headers: { 'X-TBA-Auth-Key': cfg.tbaKey } });
    if (res.status === 401) throw new Error('The Blue Alliance rejected the key.');
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('The Blue Alliance error ' + res.status);
    const data = await res.json();
    cache.set('tba' + path, { t: Date.now(), data });
    return data;
  }

  // ---------- Match13 (limited: 60/min, 1000/hour, 30000/week) ----------
  const M13_STATE_KEY = 'gsa.m13state';
  const m13State = JSON.parse(localStorage.getItem(M13_STATE_KEY) || '{"blockedUntil":0,"recent":[],"remaining":null}');
  function saveM13() { localStorage.setItem(M13_STATE_KEY, JSON.stringify(m13State)); }

  function m13Relay() {
    if (cfg.m13Relay) return cfg.m13Relay.replace(/\/+$/, '');
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return location.origin + '/m13';
    return '';
  }

  function m13Available() {
    if (!m13Relay()) return { ok: false, why: 'no Match13 relay is set up for this device' };
    if (Date.now() < m13State.blockedUntil) {
      const mins = Math.ceil((m13State.blockedUntil - Date.now()) / 60000);
      return { ok: false, why: `Match13 rate limit reached, paused for about ${mins} more minute(s)` };
    }
    const now = Date.now();
    m13State.recent = m13State.recent.filter((t) => now - t < 3600 * 1000);
    const lastMinute = m13State.recent.filter((t) => now - t < 60 * 1000).length;
    if (lastMinute >= 55) return { ok: false, why: 'Match13 per-minute limit nearly reached, skipping for now' };
    if (m13State.recent.length >= 980) return { ok: false, why: 'Match13 hourly limit nearly reached, skipping for now' };
    return { ok: true };
  }

  async function m13(path) {
    const hit = cache.get('m13' + path);
    if (hit && Date.now() - hit.t < M13_CACHE_MS) return hit.data;
    const avail = m13Available();
    if (!avail.ok) throw new Error(avail.why);

    m13State.recent.push(Date.now());
    const headers = cfg.m13Key ? { Authorization: 'Bearer ' + cfg.m13Key } : {};
    const res = await fetch(m13Relay() + path, { headers });

    // Respect the server's own counters: stop when any window (minute, hour, week) is about used up.
    const remaining = (res.headers.get('x-ratelimit-remaining') || '').split(',').map(Number);
    const reset = (res.headers.get('x-ratelimit-reset') || '').split(',').map(Number);
    if (remaining.length === 3 && remaining.every(Number.isFinite)) {
      m13State.remaining = { minute: remaining[0], hour: remaining[1], week: remaining[2], at: Date.now() };
      remaining.forEach((left, i) => {
        if (left <= 1 && Number.isFinite(reset[i])) {
          m13State.blockedUntil = Math.max(m13State.blockedUntil, Date.now() + reset[i] * 1000);
        }
      });
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 60;
      m13State.blockedUntil = Math.max(m13State.blockedUntil, Date.now() + wait * 1000);
    }
    saveM13();
    if (res.status === 429) throw new Error('Match13 rate limit reached');
    if (res.status === 401 || res.status === 403) throw new Error('Match13 rejected the key');
    if (res.status === 404) { cache.set('m13' + path, { t: Date.now(), data: null }); return null; }
    if (!res.ok) throw new Error('Match13 error ' + res.status);
    const data = await res.json();
    cache.set('m13' + path, { t: Date.now(), data });
    return data;
  }

  // Never let a Match13 problem break an answer: return null plus a note instead.
  async function m13Soft(path, notes) {
    try { return await m13(path); } catch (e) { notes.add('Match13 unavailable: ' + e.message); return null; }
  }

  function m13Status() {
    const a = m13Available();
    const r = m13State.remaining;
    const left = r ? ` Left: ${r.minute}/min, ${r.hour}/hour, ${r.week}/week.` : '';
    return a.ok ? 'Match13 ready.' + left : 'Match13 off: ' + a.why + '.' + left;
  }

  // ---------- helpers ----------
  const LEVELS = { qm: 0, ef: 1, qf: 2, sf: 3, f: 4 };
  const LEVEL_NAMES = { qm: 'Qualification', ef: 'Eighth-final', qf: 'Quarterfinal', sf: 'Playoff', f: 'Final' };
  const num = (k) => Number(String(k).replace('frc', ''));
  const round = (x, d = 1) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
  const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
  const stripHtml = (s) => (s || '').replace(/<[^>]+>/g, '');
  const sortMatches = (ms) => ms.sort((a, b) =>
    (LEVELS[a.comp_level] - LEVELS[b.comp_level]) || (a.set_number - b.set_number) || (a.match_number - b.match_number));
  const isPlayed = (m) => m.alliances.red.score >= 0 && m.alliances.blue.score >= 0;
  const matchName = (m) => m.comp_level === 'qm'
    ? `Qualification ${m.match_number}`
    : m.comp_level === 'f' ? `Final ${m.match_number}` : `${LEVEL_NAMES[m.comp_level]} ${m.set_number} match ${m.match_number}`;
  const timeStr = (unix) => unix ? new Date(unix * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : null;

  async function teamEvents(team) {
    const year = new Date().getFullYear();
    const lists = await Promise.all([year, year + 1].map((y) => tba(`/team/frc${team}/events/${y}/simple`, 10 * 60 * 1000)));
    return lists.flat().filter(Boolean).sort((a, b) => a.start_date.localeCompare(b.start_date));
  }

  // Picks the event to talk about: override, else live now, else most recent, plus the next upcoming one.
  async function pickEvent(team, eventKey) {
    if (eventKey) return { current: await tba(`/event/${eventKey}/simple`), upcoming: null, live: false };
    if (cfg.eventOverride) return { current: await tba(`/event/${cfg.eventOverride}/simple`), upcoming: null, live: false };
    const events = await teamEvents(team);
    const t = today();
    const live = events.find((e) => e.start_date <= t && t <= e.end_date);
    const past = events.filter((e) => e.end_date < t);
    const upcoming = events.find((e) => e.start_date > t) || null;
    return { current: live || past[past.length - 1] || null, upcoming, live: !!live };
  }

  // Per-team stats at an event, from TBA rankings + OPR and Match13 ratings.
  async function eventTeamTable(eventKey, notes) {
    const [rankings, oprs, teams, m13Teams] = await Promise.all([
      tba(`/event/${eventKey}/rankings`), tba(`/event/${eventKey}/oprs`), tba(`/event/${eventKey}/teams/simple`, 10 * 60 * 1000),
      m13Soft(`/v1/events/${eventKey}/teams`, notes),
    ]);
    const table = {};
    for (const t of teams || []) table[t.team_number] = { team: t.team_number, name: t.nickname };
    const total = rankings?.rankings?.length || null;
    for (const r of rankings?.rankings || []) {
      const row = (table[num(r.team_key)] ||= { team: num(r.team_key) });
      row.rank = r.rank;
      row.of = total;
      row.record = r.record ? `${r.record.wins}-${r.record.losses}-${r.record.ties}` : null;
      row.avg_ranking_score = round(r.sort_orders?.[0], 2);
    }
    for (const [key, v] of Object.entries(oprs?.oprs || {})) {
      const row = (table[num(key)] ||= { team: num(key) });
      row.opr = round(v);
      row.dpr = round(oprs.dprs?.[key]);
    }
    for (const r of m13Teams?.teams || []) {
      const row = (table[r.teamNumber] ||= { team: r.teamNumber });
      row.match13_xp = round(r.xpEnd);
      row.statbotics_epa = round(r.epa);
      row.xp_auto = round(r.xAuto);
      row.xp_teleop = round(r.xTele);
      row.xp_endgame = round(r.xEnd);
    }
    return table;
  }

  async function matchPrediction(matchKey, notes) {
    const m = await m13Soft(`/v1/matches/${matchKey}`, notes);
    const p = m?.pred;
    if (!p) return null;
    return {
      red_win_chance: round(p.winProb * 100, 0) + '%',
      predicted_red_score: round(p.redScore, 0),
      predicted_blue_score: round(p.blueScore, 0),
    };
  }

  function describeMatch(m, table, team) {
    const side = (color) => m.alliances[color].team_keys.map((k) => table?.[num(k)] || { team: num(k) });
    const ourColor = m.alliances.red.team_keys.includes('frc' + team) ? 'red'
      : m.alliances.blue.team_keys.includes('frc' + team) ? 'blue' : null;
    const out = {
      match: matchName(m), match_key: m.key,
      red_alliance: side('red'), blue_alliance: side('blue'),
    };
    if (ourColor) {
      out.our_alliance_color = ourColor;
      out.partners = side(ourColor).filter((t) => t.team !== team);
      out.opponents = side(ourColor === 'red' ? 'blue' : 'red');
      delete out.red_alliance; delete out.blue_alliance;
    }
    if (isPlayed(m)) {
      out.score = `red ${m.alliances.red.score}, blue ${m.alliances.blue.score}`;
      out.winner = m.winning_alliance || 'tie';
    } else {
      out.scheduled_time = timeStr(m.predicted_time || m.time);
    }
    return out;
  }

  const withNotes = (obj, notes) => (notes.size ? { ...obj, data_notes: [...notes] } : obj);

  // ---------- tools the AI can call ----------
  const tools = {
    async get_my_team_status() {
      const team = cfg.team;
      const notes = new Set();
      const { current, upcoming, live } = await pickEvent(team);
      if (!current) return { team, message: 'No events found for this team this season.', next_event: upcoming && eventBrief(upcoming) };
      const key = current.key;
      const [status, matches, table] = await Promise.all([
        tba(`/team/frc${team}/event/${key}/status`),
        tba(`/team/frc${team}/event/${key}/matches/simple`),
        eventTeamTable(key, notes),
      ]);
      const sorted = sortMatches(matches || []);
      const next = sorted.find((m) => !isPlayed(m));
      const last = [...sorted].reverse().find(isPlayed);
      const result = {
        team, today: today(),
        event: eventBrief(current), event_is_live_now: live,
        our_status: stripHtml(status?.overall_status_str) || null,
        our_stats: table[team] || null,
        alliance_selection: status?.alliance ? { alliance_number: status.alliance.number, pick: status.alliance.pick } : null,
        next_match: next ? describeMatch(next, table, team) : null,
        last_match: last ? describeMatch(last, table, team) : null,
        next_event: upcoming ? eventBrief(upcoming) : null,
      };
      if (next) result.next_match.prediction = await matchPrediction(next.key, notes);
      if (!next) result.note = live ? 'No unplayed matches are scheduled for us right now.' : 'This event is over; there is no next match yet.';
      return withNotes(result, notes);
    },

    async get_team(args) {
      const team = Number(args.team_number);
      const notes = new Set();
      const info = await tba(`/team/frc${team}/simple`, 60 * 60 * 1000);
      if (!info) return { error: `Team ${team} not found.` };
      const year = new Date().getFullYear();
      const { current } = await pickEvent(cfg.team, args.event_key);
      const [season, table] = await Promise.all([
        m13Soft(`/v1/teams/${team}/years/${year}`, notes).then((s) => s || m13Soft(`/v1/teams/${team}/years/${year - 1}`, notes)),
        current ? eventTeamTable(current.key, notes) : null,
      ]);
      return withNotes({
        team, name: info.nickname, from: [info.city, info.state_prov, info.country].filter(Boolean).join(', '),
        at_event: current && table?.[team] ? { event: current.name, ...table[team] } : `Not on the team list for ${current?.name || 'the current event'}.`,
        season_rating: season ? {
          year: season.year, match13_xp: round(season.xp), world_rank: season.rank, percentile: round(season.percentile, 0),
          statbotics_epa: round(season.epa), opr: round(season.opr),
        } : null,
      }, notes);
    },

    async get_event_rankings(args) {
      const notes = new Set();
      const { current } = await pickEvent(cfg.team, args.event_key);
      if (!current) return { error: 'No event found.' };
      const table = await eventTeamTable(current.key, notes);
      const rows = Object.values(table).filter((r) => r.rank).sort((a, b) => a.rank - b.rank);
      const top = rows.slice(0, Math.min(Number(args.top) || 10, 30));
      const us = table[cfg.team];
      return withNotes({ event: current.name, top_teams: top, our_team: us && !top.includes(us) ? us : undefined }, notes);
    },

    async get_match(args) {
      const notes = new Set();
      const m = await tba(`/match/${args.match_key}/simple`);
      if (!m) return { error: `Match ${args.match_key} not found. Keys look like 2026mrcmp_qm12 or 2026mrcmp_sf3m1.` };
      const table = await eventTeamTable(m.event_key, notes);
      const out = describeMatch(m, table, cfg.team);
      out.prediction = await matchPrediction(m.key, notes);
      return withNotes(out, notes);
    },

    async get_team_schedule(args) {
      const team = Number(args.team_number) || cfg.team;
      const { current } = await pickEvent(cfg.team, args.event_key);
      if (!current) return { error: 'No event found.' };
      const matches = sortMatches((await tba(`/team/frc${team}/event/${current.key}/matches/simple`)) || []);
      return {
        team, event: current.name,
        matches: matches.map((m) => {
          const color = m.alliances.red.team_keys.includes('frc' + team) ? 'red' : 'blue';
          const other = color === 'red' ? 'blue' : 'red';
          return {
            match: matchName(m), match_key: m.key, alliance: color,
            partners: m.alliances[color].team_keys.map(num).filter((t) => t !== team),
            opponents: m.alliances[other].team_keys.map(num),
            result: isPlayed(m) ? `${m.winning_alliance === color ? 'won' : m.winning_alliance ? 'lost' : 'tied'} ${m.alliances[color].score} to ${m.alliances[other].score}` : 'not played yet',
          };
        }),
      };
    },

    async list_team_events(args) {
      const team = Number(args.team_number) || cfg.team;
      return { team, events: (await teamEvents(team)).map(eventBrief) };
    },
  };

  function eventBrief(e) {
    return { key: e.key, name: e.name, dates: `${e.start_date} to ${e.end_date}`, place: [e.city, e.state_prov].filter(Boolean).join(', ') };
  }

  const eventArg = { event_key: { type: 'string', description: 'TBA event key like 2026mrcmp. Leave out to use our team\'s current or most recent event.' } };
  const toolSchemas = [
    { name: 'get_my_team_status', description: 'Our team\'s current event, rank and record, next match (partners, opponents, their stats, win prediction), last match result, and next event. Use for anything about "our next match", "who are we with/against", "our rank".', parameters: { type: 'object', properties: {} } },
    { name: 'get_team', description: 'Look up any FRC team: name, rank/record/OPR/xP at an event, and season rating.', parameters: { type: 'object', properties: { team_number: { type: 'integer' }, ...eventArg }, required: ['team_number'] } },
    { name: 'get_event_rankings', description: 'Rankings at an event with each team\'s record, OPR and xP.', parameters: { type: 'object', properties: { top: { type: 'integer', description: 'How many teams, default 10' }, ...eventArg } } },
    { name: 'get_match', description: 'One match: alliances, team stats, score if played, win prediction.', parameters: { type: 'object', properties: { match_key: { type: 'string', description: 'Like 2026mrcmp_qm12 (qualification 12) or 2026mrcmp_sf3m1 (playoff 3) or 2026mrcmp_f1m2 (final 2)' } }, required: ['match_key'] } },
    { name: 'get_team_schedule', description: 'Every match for a team at an event, with partners, opponents and results.', parameters: { type: 'object', properties: { team_number: { type: 'integer', description: 'Defaults to our team' }, ...eventArg } } },
    { name: 'list_team_events', description: 'Events a team is registered for this season and next.', parameters: { type: 'object', properties: { team_number: { type: 'integer', description: 'Defaults to our team' } } } },
  ].map((f) => ({ type: 'function', function: f }));

  async function runTool(name, argsJson) {
    const fn = tools[name];
    if (!fn) return { error: 'Unknown tool ' + name };
    let args = {};
    try { args = argsJson ? JSON.parse(argsJson) : {}; } catch { return { error: 'Bad arguments' }; }
    try { return await fn(args); } catch (e) { return { error: e.message }; }
  }

  return { configure, toolSchemas, runTool, m13Status, tools };
})();
