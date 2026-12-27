// BotArena UI: five screens, all driven by the real duel engine in engine.js.
// Arena (live duel) / Replay / Leaderboard / Version comparison / Developer.
// No network, no storage, no tracking: everything runs in this page.
import {
  BOTS, BOT_VERSIONS, ORDER_COUNT, START_CAPACITY, SEAT_PRIORITY,
  botById, versionById, playDuel, explainEntry, runLeague,
  compareVersions, duelToJson, duelFromJson,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------------------
// Shared state
// ---------------------------------------------------------------------------
let duel = null; // the duel the Arena (and Replay) is showing
let cursor = -1; // index into duel.log currently displayed (-1 = not started)
let timer = null;

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
const TABS = ['arena', 'replay', 'leaderboard', 'compare', 'developer'];
function showTab(name) {
  for (const t of TABS) {
    $(`tab-${t}`).classList.toggle('active', t === name);
    $(`screen-${t}`).classList.toggle('active', t === name);
  }
}
for (const t of TABS) $('tab-' + t).addEventListener('click', () => showTab(t));

// ---------------------------------------------------------------------------
// Arena
// ---------------------------------------------------------------------------
function botOptions(selectedId) {
  return BOTS.map((b) => `<option value="${esc(b.id)}"${b.id === selectedId ? ' selected' : ''}>${esc(b.name)} — ${esc(b.desc)}</option>`).join('');
}

function arenaScoreboard() {
  if (!duel || cursor < 0) {
    return `<div class="score"><span>${esc(botById($('arena-a').value).name)}</span><b>0</b><span class="vs">vs</span><b>0</b><span>${esc(botById($('arena-b').value).name)}</span></div>`;
  }
  const e = duel.log[cursor];
  const nameA = botById(duel.botA).name;
  const nameB = botById(duel.botB).name;
  // log entries carry seat scores; map them back to bot A / bot B.
  const scoreA = e.playing === 0 ? e.score0 : e.score1;
  const scoreB = e.playing === 0 ? e.score1 : e.score0;
  const capA = e.playing === 0 ? e.cap0 : e.cap1;
  const capB = e.playing === 0 ? e.cap1 : e.cap0;
  return `<div class="score"><span>${esc(nameA)} · cap ${capA}</span><b>${scoreA}</b><span class="vs">vs</span><b>${scoreB}</b><span>${esc(nameB)} · cap ${capB}</span></div>`;
}

function arenaTable() {
  if (!duel) return '<p class="hint">Pick two bots and a seed, then press “Run duel”. The duel plays 30 orders twice, seats swapped.</p>';
  const rows = duel.log.map((e, i) => {
    const cls = i === cursor ? ' class="current"' : '';
    const winner = e.winner === null ? '— nobody' : esc(botById(e.winner).name);
    // log entries carry seat bids; map them back to bot A / bot B, as the
    // header names the bots. In playing 2 the seats are swapped, so bid0
    // is bot B's bid there — showing bid0 first would mislabel the columns.
    const bidA = e.playing === 0 ? e.bid0 : e.bid1;
    const bidB = e.playing === 0 ? e.bid1 : e.bid0;
    const bidAOut = bidA === null ? 'pass' : bidA;
    const bidBOut = bidB === null ? 'pass' : bidB;
    return `<tr${cls}><td>${e.playing + 1}</td><td>${e.orderIndex + 1}</td><td>${e.size}</td><td>${e.ceiling}</td><td>${bidAOut}</td><td>${bidBOut}</td><td>${winner}</td><td>${e.profit}</td></tr>`;
  }).join('');
  return `<table><thead><tr><th>Playing</th><th>Order</th><th>Size</th><th>Ceiling</th><th>${esc(botById(duel.botA).name)} bid*</th><th>${esc(botById(duel.botB).name)} bid*</th><th>Winner</th><th>Profit</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="hint">* bid columns always show the named bot's bid; seats swap between playings, so in playing 2 the seat-0 bot is ${esc(botById(duel.botB).name)}. Ties go to seat 0 (fixed priority).</p>`;
}

function renderArena() {
  $('arena-board').innerHTML = arenaScoreboard();
  $('arena-table').innerHTML = arenaTable();
  const seed = duel ? duel.seed : Number.parseInt($('arena-seed').value, 10) || 0;
  $('arena-meta').textContent = duel
    ? `Seed ${duel.seed} · log hash ${duel.hash} · ${botById(duel.botA).name} ${duel.totalA} — ${duel.totalB} ${botById(duel.botB).name} · ${duel.winner ? botById(duel.winner).name + ' wins' : 'draw'}`
    : `Seed ${seed} · no duel yet`;
  const step = cursor >= 0 && duel ? ` · step ${cursor + 1} of ${duel.log.length}` : '';
  $('arena-step').textContent = duel ? `Order ${duel.log[Math.max(cursor, 0)].orderIndex + 1} of ${ORDER_COUNT}, playing ${duel.log[Math.max(cursor, 0)].playing + 1}${step}` : '';
  $('arena-why').textContent = cursor >= 0 && duel ? explainEntry(duel.log[cursor]) : '';
  $('arena-play').disabled = !duel;
  $('arena-back').disabled = !duel || cursor <= 0;
  $('arena-fwd').disabled = !duel || cursor >= duel.log.length - 1;
}

function stopTimer() {
  if (timer !== null) { clearInterval(timer); timer = null; }
  $('arena-play').textContent = '▶ Play';
}

function runArenaDuel() {
  stopTimer();
  const a = botById($('arena-a').value);
  const b = botById($('arena-b').value);
  const seed = Number.parseInt($('arena-seed').value, 10) || 0;
  duel = playDuel(a, b, seed);
  cursor = 0;
  renderArena();
  // Keep the replay screen in sync with the latest finished duel.
  $('replay-seed').value = String(seed);
  $('replay-a').value = a.id;
  $('replay-b').value = b.id;
}

$('arena-run').addEventListener('click', runArenaDuel);
$('arena-fwd').addEventListener('click', () => { stopTimer(); if (duel && cursor < duel.log.length - 1) { cursor += 1; renderArena(); } });
$('arena-back').addEventListener('click', () => { stopTimer(); if (duel && cursor > 0) { cursor -= 1; renderArena(); } });
$('arena-play').addEventListener('click', () => {
  if (!duel) return;
  if (timer !== null) { stopTimer(); renderArena(); return; }
  $('arena-play').textContent = '⏸ Pause';
  timer = setInterval(() => {
    if (cursor >= duel.log.length - 1) { stopTimer(); renderArena(); return; }
    cursor += 1;
    renderArena();
  }, 450);
});
$('arena-seed').addEventListener('change', () => { if (!duel) renderArena(); });

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------
function renderReplay() {
  if (!duel) {
    $('replay-meta').textContent = 'No duel loaded yet. Run one in the Arena, or enter a seed and bots and press “Load replay”.';
    $('replay-why').textContent = '';
    $('replay-table').innerHTML = '';
    return;
  }
  const e = duel.log[Math.max(cursor, 0)];
  const scoreA = e.playing === 0 ? e.score0 : e.score1;
  const scoreB = e.playing === 0 ? e.score1 : e.score0;
  $('replay-meta').textContent = `Seed ${duel.seed} · log hash ${duel.hash} · ${botById(duel.botA).name} ${duel.totalA} — ${duel.totalB} ${botById(duel.botB).name} · step ${Math.max(cursor, 0) + 1} of ${duel.log.length} · running score ${scoreA} — ${scoreB}`;
  $('replay-why').textContent = explainEntry(e);
  $('replay-table').innerHTML = arenaTable();
  $('replay-back').disabled = cursor <= 0;
  $('replay-fwd').disabled = cursor >= duel.log.length - 1;
}

$('replay-load').addEventListener('click', () => {
  stopTimer();
  const a = botById($('replay-a').value);
  const b = botById($('replay-b').value);
  const seed = Number.parseInt($('replay-seed').value, 10) || 0;
  duel = playDuel(a, b, seed);
  cursor = 0;
  renderArena();
  renderReplay();
});
$('replay-fwd').addEventListener('click', () => { if (duel && cursor < duel.log.length - 1) { cursor += 1; renderArena(); renderReplay(); } });
$('replay-back').addEventListener('click', () => { if (duel && cursor > 0) { cursor -= 1; renderArena(); renderReplay(); } });

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------
$('league-run').addEventListener('click', () => {
  const seed = Number.parseInt($('league-seed').value, 10) || 20261227;
  const league = runLeague(seed);
  const rows = league.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.points}</td><td>${(r.scoreFor / Math.max(1, r.duels)).toFixed(1)}</td></tr>`).join('');
  $('league-table').innerHTML = `<table><thead><tr><th>#</th><th>Bot</th><th>W</th><th>D</th><th>L</th><th>League pts (3/win, 1/draw)</th><th>Avg score</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="hint">Round-robin of all ${BOTS.length} built-in bots, every pair once (each duel already plays both seat orders), seed ${league.seed}.</p>`;
});

// ---------------------------------------------------------------------------
// Version comparison
// ---------------------------------------------------------------------------
function oppCheckboxes() {
  // The brief's version comparison uses the same three opponents; Sparsam is
  // offered as an extra, unchecked by default.
  return BOTS.filter((b) => b.id !== 'taktik').map((b) => `<label class="chk"><input type="checkbox" class="cmp-opp" value="${esc(b.id)}"${b.id === 'sparsam' ? '' : ' checked'}> ${esc(b.name)}</label>`).join('');
}
$('cmp-opps').innerHTML = oppCheckboxes();

$('cmp-run').addEventListener('click', () => {
  const vx = versionById($('cmp-x').value);
  const vy = versionById($('cmp-y').value);
  const oppIds = [...document.querySelectorAll('.cmp-opp')].filter((c) => c.checked).map((c) => c.value);
  const seeds = $('cmp-seeds').value.split(',').map((s) => Number.parseInt(s.trim(), 10)).filter((n) => Number.isInteger(n));
  if (oppIds.length === 0 || seeds.length === 0) {
    $('cmp-result').innerHTML = '<p class="hint">Pick at least one opponent and one seed.</p>';
    return;
  }
  const cmp = compareVersions(vx, vy, oppIds, seeds);
  const rows = cmp.perOpponent.map((r) => `<tr><td>${esc(r.opponentName)}</td><td>${r.x}</td><td>${r.y}</td><td>${r.diff >= 0 ? '+' : ''}${r.diff}</td></tr>`).join('');
  const changed = cmp.changedOrders.length === 0
    ? '<p class="hint">No order changed outcome between the two versions on these seeds.</p>'
    : `<table><thead><tr><th>Seed</th><th>Opponent</th><th>Playing</th><th>Order</th><th>Size / Ceil / Cost</th><th>${esc(vx.name)} bid → outcome</th><th>${esc(vy.name)} bid → outcome</th></tr></thead><tbody>${cmp.changedOrders.map((c) => `<tr><td>${c.seed}</td><td>${esc(botById(c.opponent).name)}</td><td>${c.playing + 1}</td><td>${c.orderIndex + 1}</td><td>${c.size} / ${c.ceiling} / ${c.cost}</td><td>${c.xBid === null ? 'pass' : c.xBid} → ${c.xOutcome} (+${c.xProfit})</td><td>${c.yBid === null ? 'pass' : c.yBid} → ${c.yOutcome} (+${c.yProfit})</td></tr>`).join('')}</tbody></table>`;
  $('cmp-result').innerHTML = `
    <p><b>${esc(vx.name)} total ${cmp.totalX} — ${esc(vy.name)} total ${cmp.totalY} · difference ${cmp.diff >= 0 ? '+' : ''}${cmp.diff} for ${esc(vy.name)}</b> (same ${oppIds.length} opponents, seeds ${seeds.join(', ')})</p>
    <table><thead><tr><th>Opponent</th><th>${esc(vx.name)}</th><th>${esc(vy.name)}</th><th>Diff</th></tr></thead><tbody>${rows}</tbody></table>
    <h3>Orders where the result changed (${cmp.changedOrders.length})</h3>${changed}`;
});

// ---------------------------------------------------------------------------
// Developer page
// ---------------------------------------------------------------------------
$('dev-export').addEventListener('click', () => {
  if (!duel) { $('dev-io').value = 'Run a duel in the Arena first.'; return; }
  $('dev-io').value = duelToJson(duel);
});
$('dev-download').addEventListener('click', () => {
  if (!duel) return;
  const blob = new Blob([duelToJson(duel)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `botarena-duel-seed-${duel.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('dev-import').addEventListener('click', () => {
  try {
    const data = duelFromJson($('dev-io').value);
    const a = botById(data.botA);
    const b = botById(data.botB);
    const check = playDuel(a, b, data.seed);
    duel = check;
    cursor = 0;
    $('replay-seed').value = String(data.seed);
    $('replay-a').value = a.id;
    $('replay-b').value = b.id;
    renderArena();
    renderReplay();
    showTab('replay');
    $('dev-note').textContent = data.hashOk
      ? `Imported duel seed ${data.seed}: log hash matches the file (${data.hash}).`
      : `Imported duel seed ${data.seed}: WARNING — the log hash in the file (${data.hash}) does not match the recomputed log (${check.hash}); the file was edited.`;
  } catch (err) {
    $('dev-note').textContent = `Import failed: ${err.message}`;
  }
});
$('dev-file').addEventListener('change', (event) => {
  const file = event.target.files[0];
  if (!file) return;
  file.text().then((text) => { $('dev-io').value = text; });
});

// ---------------------------------------------------------------------------
// Static content: bot list, interface docs, version selects
// ---------------------------------------------------------------------------
$('bot-list').innerHTML = BOTS.map((b) => `<li><b>${esc(b.name)}</b> <code>${esc(b.id)}</code> — ${esc(b.desc)}</li>`).join('');
$('version-list').innerHTML = BOT_VERSIONS.map((v) => `<li><b>${esc(v.name)}</b> <code>${esc(v.id)}</code> — ${esc(v.desc)}</li>`).join('');
$('cmp-x').innerHTML = BOT_VERSIONS.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
$('cmp-y').innerHTML = BOT_VERSIONS.map((v) => `<option value="${esc(v.id)}"${v.id === 'taktik-v2' ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
$('arena-a').innerHTML = botOptions('sprint');
$('arena-b').innerHTML = botOptions('marge');
$('replay-a').innerHTML = botOptions('sprint');
$('replay-b').innerHTML = botOptions('marge');

// ---------------------------------------------------------------------------
// Screenshot staging: ?shot=arena|replay|leaderboard|compare&seed=N renders
// one real screen from the live engine and sets window.__shotReady.
// ---------------------------------------------------------------------------
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const shotSeed = Number.parseInt(params.get('seed') ?? '7', 10) || 7;

function stageShot(name) {
  if (name === 'arena' || name === 'replay') {
    duel = playDuel(botById('sprint'), botById('marge'), shotSeed);
    cursor = 11; // mid-duel: order 12 of playing 1
    $('arena-a').value = 'sprint';
    $('arena-b').value = 'marge';
    $('arena-seed').value = String(shotSeed);
    $('replay-a').value = 'sprint';
    $('replay-b').value = 'marge';
    $('replay-seed').value = String(shotSeed);
    renderArena();
    renderReplay();
    showTab(name);
  } else if (name === 'leaderboard') {
    $('league-seed').value = '20261227';
    $('league-run').click();
    showTab('leaderboard');
  } else if (name === 'compare') {
    $('cmp-seeds').value = '7, 42, 99';
    $('cmp-run').click();
    showTab('compare');
  } else {
    renderArena();
    showTab('arena');
  }
  requestAnimationFrame(() => requestAnimationFrame(() => { window.__shotReady = true; }));
}

if (shot) stageShot(shot);
else { renderArena(); renderReplay(); }
