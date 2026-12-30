// Các thông số và hằng số cấu hình Bang Chiến
export const CHEER_ADD = 0.1;
export const CHEER_MAX = 10;
export const ROUNDS = [32, 16, 8, 4, 2];
const ROUND_DAY = { 32: 1, 16: 2, 8: 3, 4: 4, 2: 5 }; // Số ngày tính từ thứ Hai (giờ VN)

// Tuần bắt đầu 0h thứ Hai giờ VN (UTC+7 lệch 25200s, mốc epoch lệch 4 ngày)
export function seasonOf(now) {
  return Math.floor((Math.floor((now + 25200) / 86400) - 4) / 7);
}

// Thời điểm 0h thứ Hai của mùa giải
export function seasonStart(season) {
  return (4 + 7 * season) * 86400 - 25200;
}

// Thời điểm bắt đầu đánh vòng đấu (19h)
export function roundTime(season, round) {
  return seasonStart(season) + ROUND_DAY[round] * 86400 + 19 * 3600;
}

// Hạn chót đổi đội hình và cổ vũ (18h)
export function roundCutoff(season, round) {
  return seasonStart(season) + ROUND_DAY[round] * 86400 + 18 * 3600;
}

// Tự động xếp đội hình rắn từ 12 người lực chiến cao nhất
export function defaultLineup(members) {
  const sorted = [...(members || [])].sort((a, b) => {
    const diff = (Number(b.FAP) || 0) - (Number(a.FAP) || 0);
    return diff !== 0 ? diff : (a.PlayerId < b.PlayerId ? -1 : 1);
  });
  const top12 = sorted.slice(0, 12);
  const snakeOrder = [
    { army: 1, ranks: [0, 5, 6, 11] },
    { army: 2, ranks: [1, 4, 7, 10] },
    { army: 3, ranks: [2, 3, 8, 9] },
  ];
  const result = [];
  for (const { army, ranks } of snakeOrder) {
    let loc = 1;
    for (const rank of ranks) {
      if (top12[rank]) {
        result.push({
          ArmyType: army,
          LocationId: loc++,
          PlayerId: top12[rank].PlayerId,
        });
      }
    }
  }
  return result;
}

// Lọc đội hình hợp lệ: đúng loại quân, vị trí, không trùng người, không đè vị trí
export function cleanLineup(rows, memberSet) {
  if (!Array.isArray(rows)) return [];
  const set = memberSet ? (memberSet instanceof Set ? memberSet : new Set(memberSet)) : null;
  const seenPlayer = new Set();
  const seenSlot = new Set();
  const cleaned = [];

  for (const r of rows) {
    if (!r) continue;
    const army = Number(r.ArmyType);
    const loc = Number(r.LocationId);
    const pid = r.PlayerId;

    if (army < 1 || army > 3 || loc < 1 || loc > 4) continue;
    if (set && !set.has(pid)) continue;
    if (seenPlayer.has(pid)) continue;

    const slotKey = `${army}_${loc}`;
    if (seenSlot.has(slotKey)) continue;

    seenPlayer.add(pid);
    seenSlot.add(slotKey);
    cleaned.push({
      ArmyType: army,
      LocationId: loc,
      PlayerId: pid,
    });
    if (cleaned.length >= 12) break;
  }
  return cleaned;
}

// Lấy danh sách lực chiến từng người trong đội theo thứ tự vị trí, áp dụng buff cổ vũ
export function armyPower(slots, army, cheers) {
  const cheerCount = typeof cheers === "object" && cheers !== null ? (cheers[army] || 0) : (cheers || 0);
  const mult = 1 + CHEER_ADD * Math.min(CHEER_MAX, Math.max(0, Number(cheerCount) || 0));

  return (slots || [])
    .filter((s) => Number(s.ArmyType) === army)
    .sort((a, b) => Number(a.LocationId) - Number(b.LocationId))
    .map((s) => Math.max(1, Number(s.FAP) || 0) * mult);
}

// Xác suất thắng tiếp sức bằng quy hoạch động
export function relayP(a, b) {
  const n = a ? a.length : 0;
  const m = b ? b.length : 0;
  if (n === 0 && m === 0) return 0.5;
  if (n === 0) return 0;
  if (m === 0) return 1;

  // dp[i][j]: xác suất A thắng khi người đấu là a[i] và b[j]
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i < n; i++) dp[i][m] = 1; // B hết người thì A thắng

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const pWin = a[i] / (a[i] + b[j]);
      dp[i][j] = pWin * dp[i][j + 1] + (1 - pWin) * dp[i + 1][j];
    }
  }
  return dp[0][0];
}

// Mô phỏng lượt đấu tiếp sức thực tế
export function rollRelay(a, b, rnd = Math.random) {
  const n = a ? a.length : 0;
  const m = b ? b.length : 0;
  if (n === 0 && m === 0) return { win: rnd() < 0.5, fights: [] };
  if (n === 0) return { win: false, fights: [] };
  if (m === 0) return { win: true, fights: [] };

  const fights = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const pWin = a[i] / (a[i] + b[j]);
    const win = rnd() < pWin;
    fights.push([i, j, win ? 1 : 0]);
    if (win) j++;
    else i++;
  }
  return { win: i < n, fights };
}

// Xác suất thắng tối thiểu 2 trong 3 trận
export function best2of3(p) {
  const [p1, p2, p3] = p;
  return p1 * p2 * (1 - p3) + p1 * (1 - p2) * p3 + (1 - p1) * p2 * p3 + p1 * p2 * p3;
}

// Tính xác suất toàn trận bang chiến (thắng 2/3 đội)
export function warP(teamA, teamB) {
  const pArmies = [1, 2, 3].map((army) => {
    const a = armyPower(teamA?.slots, army, teamA?.cheers);
    const b = armyPower(teamB?.slots, army, teamB?.cheers);
    return relayP(a, b);
  });
  return best2of3(pArmies);
}

// Mô phỏng toàn bộ trận bang chiến giữa 2 bang
export function rollWar(teamA, teamB, rnd = Math.random) {
  const armies = [];
  const fights = [];
  const p = warP(teamA, teamB);

  for (let army = 1; army <= 3; army++) {
    const slotsA = (teamA?.slots || [])
      .filter((s) => Number(s.ArmyType) === army)
      .sort((a, b) => Number(a.LocationId) - Number(b.LocationId));
    const slotsB = (teamB?.slots || [])
      .filter((s) => Number(s.ArmyType) === army)
      .sort((a, b) => Number(a.LocationId) - Number(b.LocationId));

    const pwrA = armyPower(slotsA, army, teamA?.cheers);
    const pwrB = armyPower(slotsB, army, teamB?.cheers);
    const res = rollRelay(pwrA, pwrB, rnd);

    armies.push(res.win);
    for (const [i, j, win] of res.fights) {
      fights.push({
        ArmyType: army,
        AttackerId: slotsA[i]?.PlayerId,
        DefenderId: slotsB[j]?.PlayerId,
        IsWin: win === 1,
      });
    }
  }

  const winA = armies.filter(Boolean).length >= 2;
  return { winA, p, armies, fights };
}

// Lấy danh sách các round đã diễn ra tính đến thời điểm now
export function pastRounds(season, now) {
  return ROUNDS.filter((r) => roundTime(season, r) <= now);
}

// Tính bảng xếp hạng từ danh sách hội và kết quả các trận
export function standings(rosterIds, outcomes) {
  const map = new Map();
  rosterIds.forEach((id, index) => {
    map.set(id, { GuildId: id, Wins: 0, Armies: 0, Played: 0, Seed: index });
  });

  if (outcomes) {
    Object.values(outcomes).forEach((match) => {
      if (!match) return;
      const { WinGuildId, GuildId1, GuildId2, Armies } = match;
      const g1 = map.get(GuildId1);
      const g2 = map.get(GuildId2);

      if (g1) {
        g1.Played += 1;
        if (WinGuildId === GuildId1) g1.Wins += 1;
        if (Array.isArray(Armies)) {
          g1.Armies += Armies.filter(Boolean).length;
        }
      }

      if (g2) {
        g2.Played += 1;
        if (WinGuildId === GuildId2) g2.Wins += 1;
        if (Array.isArray(Armies)) {
          g2.Armies += Armies.filter((v) => !v).length;
        }
      }
    });
  }

  const result = Array.from(map.values());
  result.sort((a, b) => {
    if (b.Wins !== a.Wins) return b.Wins - a.Wins;
    if (b.Armies !== a.Armies) return b.Armies - a.Armies;
    return a.Seed - b.Seed;
  });

  return result;
}

// Ghép cặp cho vòng theo thể thức Thuỵ Sĩ dựa trên các vòng trước
export function pairRound(rosterIds, outcomes, round) {
  const roundIdx = ROUNDS.indexOf(round);
  const prevRounds = roundIdx > 0 ? ROUNDS.slice(0, roundIdx) : [];
  const prevOutcomes = {};
  const met = new Set();

  if (outcomes) {
    Object.entries(outcomes).forEach(([key, match]) => {
      if (!match) return;
      const r = Number(key.split(':')[0]);
      if (prevRounds.includes(r)) {
        prevOutcomes[key] = match;
        if (match.GuildId1 && match.GuildId2) {
          met.add(`${match.GuildId1}_${match.GuildId2}`);
          met.add(`${match.GuildId2}_${match.GuildId1}`);
        }
      }
    });
  }

  const st = standings(rosterIds, prevOutcomes);
  const remaining = st.map((s) => s.GuildId);
  const pairs = [];

  while (remaining.length >= 2) {
    const a = remaining.shift();
    let foundIdx = -1;
    for (let i = 0; i < remaining.length; i++) {
      const b = remaining[i];
      if (!met.has(`${a}_${b}`)) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx === -1) {
      foundIdx = 0;
    }
    const b = remaining.splice(foundIdx, 1)[0];
    pairs.push([a, b]);
  }

  return pairs;
}

// Tính thứ hạng mùa giải của các hội từ bảng xếp hạng
export function seasonRanks(rosterIds, outcomes) {
  const st = standings(rosterIds, outcomes);
  const ranks = {};
  st.forEach((item, index) => {
    ranks[item.GuildId] = index + 1;
  });
  return ranks;
}
