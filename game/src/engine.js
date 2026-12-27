// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
// One duel = 30 orders, played twice with the seats swapped. Each bot starts
// each playing with 24 capacity units. Cost is 3 points per capacity unit.
// A bid is valid only if it is an integer above the bot's cost, not above the
// price ceiling, and the bot still has enough capacity left. The lowest valid
// bid wins; on equal bids the fixed seat priority (seat 0) decides. An order
// on which no valid bid is made goes to nobody. The winner spends the capacity
// and earns its own bid minus its cost. Higher total score wins the duel.

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 0; // ties go to seat 0, fixed and shown in the UI

/** mulberry32: small, fast, deterministic PRNG. Seed is a uint32. */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash, rendered as 8 hex digits. Used for the duel-log hash. */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Canonical JSON: stable key order, so the same log always hashes the same. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

/** The 30 orders of a duel, derived from the seed only. */
export function generateOrders(seed) {
  const rng = createRng(seed >>> 0);
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i += 1) {
    const size = 1 + Math.floor(rng() * 5); // 1..5 capacity units
    const ceiling = 8 + Math.floor(rng() * 21); // 8..28 points
    orders.push({ index: i, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

function isValidBid(bid, order, capacity) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer' };
  if (bid <= order.cost) return { valid: false, reason: `bid ${bid} not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid ${bid} above ceiling ${order.ceiling}` };
  if (capacity < order.size) return { valid: false, reason: `capacity ${capacity} < size ${order.size}` };
  return { valid: true, reason: 'valid' };
}

/** Per-bot deterministic RNG, so a random bot is random only within its seed. */
function botRng(seed, botId, playing) {
  return createRng(Number.parseInt(hashString(`${seed}:${botId}:${playing}`), 16));
}

function callBot(bot, state, rng) {
  try {
    const bid = bot.bid(state, rng);
    return bid === null || bid === undefined ? null : bid;
  } catch {
    return null; // a crashing bot passes the order
  }
}

/**
 * Play one full duel. Returns the orders, the 60 log entries (30 orders x 2
 * playings), the totals and the log hash. Pure function of (botA, botB, seed).
 */
export function playDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const log = [];
  let totalA = 0;
  let totalB = 0;

  for (let playing = 0; playing < 2; playing += 1) {
    // Seat 0 is botA in playing 0 and botB in playing 1; seat 1 the other.
    const seat0 = playing === 0 ? botA : botB;
    const seat1 = playing === 0 ? botB : botA;
    const rng0 = botRng(seed, seat0.id, playing);
    const rng1 = botRng(seed, seat1.id, playing);
    let cap0 = START_CAPACITY;
    let cap1 = START_CAPACITY;
    let score0 = 0;
    let score1 = 0;

    for (let i = 0; i < ORDER_COUNT; i += 1) {
      const order = orders[i];
      const base = {
        orderIndex: i,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        ordersLeft: ORDER_COUNT - i,
      };
      const state0 = {
        ...base, playing, seat: 0, capacity: cap0,
        myScore: score0, oppScore: score1,
      };
      const state1 = {
        ...base, playing, seat: 1, capacity: cap1,
        myScore: score1, oppScore: score0,
      };
      const bid0 = callBot(seat0, state0, rng0);
      const bid1 = callBot(seat1, state1, rng1);
      const check0 = isValidBid(bid0, order, cap0);
      const check1 = isValidBid(bid1, order, cap1);

      let winnerSeat = null;
      let reason = '';
      if (check0.valid && check1.valid) {
        if (bid0 < bid1) { winnerSeat = 0; reason = `lowest valid bid (${bid0} < ${bid1})`; }
        else if (bid1 < bid0) { winnerSeat = 1; reason = `lowest valid bid (${bid1} < ${bid0})`; }
        else { winnerSeat = SEAT_PRIORITY; reason = `equal bids ${bid0} = ${bid1}, seat priority goes to seat 0 (${seat0.name})`; }
      } else if (check0.valid) {
        winnerSeat = 0;
        reason = bid1 === null
          ? `${seat1.name} passed, ${seat0.name} wins with ${bid0}`
          : `${seat1.name} bid invalid (${check1.reason}), ${seat0.name} wins with ${bid0}`;
      } else if (check1.valid) {
        winnerSeat = 1;
        reason = bid0 === null
          ? `${seat0.name} passed, ${seat1.name} wins with ${bid1}`
          : `${seat0.name} bid invalid (${check0.reason}), ${seat1.name} wins with ${bid1}`;
      } else {
        const d0 = bid0 === null ? `${seat0.name} passed` : `${seat0.name}: ${check0.reason}`;
        const d1 = bid1 === null ? `${seat1.name} passed` : `${seat1.name}: ${check1.reason}`;
        reason = `no valid bid (${d0}; ${d1}) — order goes to nobody`;
      }

      let profit = 0;
      if (winnerSeat === 0) { cap0 -= order.size; profit = bid0 - order.cost; score0 += profit; }
      else if (winnerSeat === 1) { cap1 -= order.size; profit = bid1 - order.cost; score1 += profit; }

      log.push({
        playing,
        orderIndex: i,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        seat0Bot: seat0.id,
        seat1Bot: seat1.id,
        bid0,
        bid1,
        valid0: check0.valid,
        valid1: check1.valid,
        reason0: check0.reason,
        reason1: check1.reason,
        winnerSeat,
        winner: winnerSeat === null ? null : winnerSeat === 0 ? seat0.id : seat1.id,
        profit,
        cap0,
        cap1,
        score0,
        score1,
        reason,
      });
    }
    totalA += playing === 0 ? score0 : score1;
    totalB += playing === 0 ? score1 : score0;
  }

  const hash = hashString(canonicalJson(log));
  const winner = totalA > totalB ? botA.id : totalB > totalA ? botB.id : null;
  return { seed, botA: botA.id, botB: botB.id, orders, log, totalA, totalB, winner, hash };
}

/** Human-readable "why this order was won or lost" for one log entry. */
export function explainEntry(entry) {
  const a = entry.seat0Bot;
  const b = entry.seat1Bot;
  const bidText = (bid, valid, reason) => (bid === null ? 'passed' : valid ? `bid ${bid}` : `bid ${bid} (invalid: ${reason})`);
  const head = `Order ${entry.orderIndex + 1} (playing ${entry.playing + 1}): size ${entry.size}, ceiling ${entry.ceiling}, cost ${entry.cost}. ${a} ${bidText(entry.bid0, entry.valid0, entry.reason0)}; ${b} ${bidText(entry.bid1, entry.valid1, entry.reason1)}.`;
  if (entry.winnerSeat === null) return `${head} Nobody wins — ${entry.reason}.`;
  const name = entry.winnerSeat === 0 ? a : b;
  return `${head} ${name} wins by ${entry.reason} and earns ${entry.profit} points (bid minus cost).`;
}

// ---------------------------------------------------------------------------
// Built-in bots. Every bot is deterministic: same state, same bid. Zufall-fix
// draws from the per-duel seeded RNG it is handed, never from Math.random.
// ---------------------------------------------------------------------------

function passIfNoCapacity(state) {
  return state.capacity < state.size;
}

export const BOTS = [
  {
    id: 'sprint',
    name: 'Sprint',
    desc: 'Bids low to win volume: always cost + 1, the cheapest valid bid.',
    bid(state) {
      if (passIfNoCapacity(state)) return null;
      return state.cost + 1;
    },
  },
  {
    id: 'marge',
    name: 'Marge',
    desc: 'Bids for margin: takes about 60% of the headroom between cost and ceiling.',
    bid(state) {
      if (passIfNoCapacity(state)) return null;
      const headroom = state.ceiling - state.cost;
      if (headroom <= 1) return state.cost + 1;
      return state.cost + Math.max(2, Math.round(headroom * 0.6));
    },
  },
  {
    id: 'taktik',
    name: 'Taktik',
    desc: 'Adapts to remaining capacity and orders left: bids low when capacity is plentiful, high when it is scarce.',
    bid(state) {
      if (passIfNoCapacity(state)) return null;
      const headroom = state.ceiling - state.cost;
      if (headroom <= 1) return state.cost + 1;
      const demand = Math.max(1, state.ordersLeft * 3); // average order is 3 units
      const ratio = state.capacity / demand;
      const f = ratio >= 1 ? 0.15 : ratio < 0.5 ? 0.7 : 0.4;
      return state.cost + 1 + Math.floor((headroom - 1) * f);
    },
  },
  {
    id: 'zufall',
    name: 'Zufall-fix',
    desc: 'Seeded pseudo-random: picks a uniform valid bid from the seeded RNG.',
    bid(state, rng) {
      if (passIfNoCapacity(state)) return null;
      const headroom = state.ceiling - state.cost;
      if (headroom <= 1) return state.cost + 1;
      return state.cost + 1 + Math.floor(rng() * headroom);
    },
  },
  {
    id: 'sparsam',
    name: 'Sparsam',
    desc: 'Frugal: passes thin orders (margin under 5) and otherwise bids cost + 2.',
    bid(state) {
      if (passIfNoCapacity(state)) return null;
      if (state.ceiling - state.cost < 5) return null;
      return Math.min(state.cost + 2, state.ceiling);
    },
  },
];

export function botById(id) {
  return BOTS.find((b) => b.id === id) ?? BOTS[0];
}

// ---------------------------------------------------------------------------
// Bot versions, for the version-comparison screen. A version is the same bot
// idea with different parameters; v2 of Taktik bids a little lower when
// capacity is plentiful and a little higher when it is scarce, and it skips
// orders whose margin is under 3 while capacity is tight.
// ---------------------------------------------------------------------------

export const BOT_VERSIONS = [
  {
    id: 'taktik-v1',
    name: 'Taktik v1',
    baseId: 'taktik',
    desc: 'Original Taktik: margin factor 0.15 / 0.40 / 0.70 by capacity ratio.',
    bid(state) {
      if (passIfNoCapacity(state)) return null;
      const headroom = state.ceiling - state.cost;
      if (headroom <= 1) return state.cost + 1;
      const ratio = state.capacity / Math.max(1, state.ordersLeft * 3);
      const f = ratio >= 1 ? 0.15 : ratio < 0.5 ? 0.7 : 0.4;
      return state.cost + 1 + Math.floor((headroom - 1) * f);
    },
  },
  {
    id: 'taktik-v2',
    name: 'Taktik v2',
    baseId: 'taktik',
    desc: 'Retuned Taktik: 0.05 / 0.35 / 0.85, and it passes thin orders when capacity is tight.',
    bid(state) {
      if (passIfNoCapacity(state)) return null;
      const headroom = state.ceiling - state.cost;
      if (headroom <= 1) return state.cost + 1;
      const ratio = state.capacity / Math.max(1, state.ordersLeft * 3);
      if (ratio < 0.7 && headroom < 3) return null; // save capacity for better orders
      const f = ratio >= 1 ? 0.05 : ratio < 0.5 ? 0.85 : 0.35;
      return state.cost + 1 + Math.floor((headroom - 1) * f);
    },
  },
];

export function versionById(id) {
  return BOT_VERSIONS.find((v) => v.id === id) ?? BOT_VERSIONS[0];
}

// ---------------------------------------------------------------------------
// League and version comparison, both pure functions of the engine.
// ---------------------------------------------------------------------------

/** Round-robin: every pair of built-in bots, one duel (both seat orders inside). */
export function runLeague(seed = 20261227) {
  const rows = BOTS.map((b) => ({
    id: b.id, name: b.name, wins: 0, draws: 0, losses: 0,
    points: 0, scoreFor: 0, duels: 0,
  }));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const duels = [];
  for (let i = 0; i < BOTS.length; i += 1) {
    for (let j = i + 1; j < BOTS.length; j += 1) {
      const duel = playDuel(BOTS[i], BOTS[j], seed);
      duels.push(duel);
      const a = byId[BOTS[i].id];
      const b = byId[BOTS[j].id];
      a.duels += 1; b.duels += 1;
      a.scoreFor += duel.totalA; b.scoreFor += duel.totalB;
      if (duel.winner === BOTS[i].id) { a.wins += 1; b.losses += 1; a.points += 3; }
      else if (duel.winner === BOTS[j].id) { b.wins += 1; a.losses += 1; b.points += 3; }
      else { a.draws += 1; b.draws += 1; a.points += 1; b.points += 1; }
    }
  }
  rows.sort((x, y) => y.points - x.points || y.scoreFor - x.scoreFor || x.name.localeCompare(y.name));
  return { seed, rows, duels };
}

/**
 * Compare two bot versions against the same opponents on the same seeds.
 * Returns per-opponent totals for each version, the difference, and the list
 * of individual orders where the outcome changed between versions.
 */
export function compareVersions(versionX, versionY, opponentIds, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  for (const oppId of opponentIds) {
    const opp = botById(oppId);
    let sumX = 0;
    let sumY = 0;
    for (const seed of seeds) {
      const dx = playDuel(versionX, opp, seed);
      const dy = playDuel(versionY, opp, seed);
      sumX += dx.totalA;
      sumY += dy.totalA;
      // The version bot is seat A in playing 0 and seat B in playing 1 in
      // both duels, so log entries line up one to one.
      for (let k = 0; k < dx.log.length; k += 1) {
        const ex = dx.log[k];
        const ey = dy.log[k];
        const outX = ex.winner === versionX.id ? 'won' : ex.winner === null ? 'nobody' : 'lost';
        const outY = ey.winner === versionY.id ? 'won' : ey.winner === null ? 'nobody' : 'lost';
        if (outX !== outY || ex.profit !== ey.profit) {
          changedOrders.push({
            seed, opponent: opp.id, playing: ex.playing, orderIndex: ex.orderIndex,
            size: ex.size, ceiling: ex.ceiling, cost: ex.cost,
            xBid: ex.playing === 0 ? ex.bid0 : ex.bid1,
            yBid: ey.playing === 0 ? ey.bid0 : ey.bid1,
            xOutcome: outX, yOutcome: outY, xProfit: ex.profit, yProfit: ey.profit,
          });
        }
      }
    }
    perOpponent.push({ opponent: opp.id, opponentName: opp.name, x: sumX, y: sumY, diff: sumY - sumX });
    totalX += sumX;
    totalY += sumY;
  }
  return { versionX: versionX.id, versionY: versionY.id, perOpponent, totalX, totalY, diff: totalY - totalX, changedOrders };
}

/** Serialise a finished duel for export / import (the developer page). */
export function duelToJson(duel) {
  return JSON.stringify({
    format: 'botarena-duel-log/v1',
    seed: duel.seed,
    botA: duel.botA,
    botB: duel.botB,
    totalA: duel.totalA,
    totalB: duel.totalB,
    winner: duel.winner,
    hash: duel.hash,
    orders: duel.orders,
    log: duel.log,
  }, null, 2);
}

export function duelFromJson(text) {
  const data = JSON.parse(text);
  if (data.format !== 'botarena-duel-log/v1' || !Array.isArray(data.log) || !Array.isArray(data.orders)) {
    throw new Error('not a BotArena duel log');
  }
  const recomputed = hashString(canonicalJson(data.log));
  return { ...data, hashOk: recomputed === data.hash };
}
