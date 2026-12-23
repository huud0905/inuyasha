export const BDD_DAILY = 20;
export const BDD_WIN_GOLD = 5000;
export const BDD_WIN_SOUL = 200;
export const BDD_FIRST_FLOOR = 11;
export const BDD_STAR_POWER = { 1: 1, 2: 1.09, 3: 1.24 };

const BASE = 49000;
const GROWTH = 1.16;
const PROPOSE = 0.6; // đo thật: đội mạnh thắng ở khoảng 0.52, đội không có chỉ số phụ cần 0.85
const POWER_CAP = 9e14;

// Tính số thứ tự ải (0-based) từ nodeId
export function stageIndex(nodeId) {
    const floorId = Math.floor(nodeId / 100);
    return Math.max(0, (floorId - 11) * 3 + ((nodeId % 100) - 11));
}

// Sức quái cố định theo ải, không giảm theo lực chiến người chơi
export function stagePower(nodeId) {
    const idx = stageIndex(nodeId);
    return Math.trunc(Math.min(POWER_CAP, BASE * Math.pow(GROWTH, idx / 3)));
}

// Tính lực chiến đề xuất theo sao
export function proposeFap(nodeId, star) {
    const power = stagePower(nodeId);
    const mul = BDD_STAR_POWER[star] ?? 1;
    return Math.trunc(power * mul * PROPOSE);
}

// Quy đổi thời gian sang ngày theo giờ VN (UTC+7)
export function vnDay(now) {
    return Math.floor((now + 7 * 3600) / 86400);
}

// Kiểm tra và reset lượt theo ngày
export function rollDay(state, now) {
    const day = vnDay(now);
    if (state._Day !== day) {
        state._Day = day;
        state._Used = 0;
        state._Swept = {};
        state._SweptBox = {};
        return true;
    } else {
        if (!state._Swept || typeof state._Swept !== 'object') state._Swept = {};
        if (!state._SweptBox || typeof state._SweptBox !== 'object') state._SweptBox = {};
        if (typeof state._Used !== 'number' || isNaN(state._Used)) state._Used = 0;
        return false;
    }
}

// Số lượt còn lại trong ngày
export function leftToday(state) {
    return Math.max(0, BDD_DAILY - (Number(state._Used) || 0));
}

// Chuyển đổi dữ liệu tháp cũ sang tháp vô tận mới
export function migrateEndless(state, makeNodes) {
    if (state._Endless) return false;
    state._Endless = 1;
    const info = state.Info;
    const three = Math.max(10, Number(info.MaxThreeFloor) || 10);
    state._LegacyThree = three;
    state._NodeStars ??= {};
    
    if (info.CurrFloor <= three) {
        const partial = (state.NodeInfo || []).reduce((sum, n) => sum + (Number(n.StarCount) || 0), 0);
        const gain = (three - info.CurrFloor + 1) * 9 - partial;
        info.StarCount = (Number(info.StarCount) || 0) + gain;
        info.CanUseStarCount = (Number(info.CanUseStarCount) || 0) + gain;
        info.MaxStarCount = Math.max(Number(info.MaxStarCount) || 0, info.StarCount);
        info.CurrFloor = three + 1;
        state.NodeInfo = makeNodes(three + 1);
        info.NeedDrawReward = false;
        info.NeedSelectBuff = false;
    } else {
        if (state.NodeInfo && Array.isArray(state.NodeInfo)) {
            for (const n of state.NodeInfo) {
                if ((Number(n.StarCount) || 0) >= 3) {
                    state._NodeStars[n.Id] = 3;
                }
            }
        }
    }
    info.NeedReset = false;
    return true;
}

// Ghi nhận kết quả thắng trận
export function recordWin(state, nodeId, star) {
    state._Used = (Number(state._Used) || 0) + 1;
    state._Swept ??= {};
    state._Swept[nodeId] = 1;
    
    const floorId = Math.floor(nodeId / 100);
    state._SweptBox ??= {};
    state._SweptBox[floorId] = 1;
    
    if (star >= 3) {
        state._NodeStars ??= {};
        state._NodeStars[nodeId] = 3;
        
        // Giữ lại 90 ID có giá trị cao nhất
        const keys = Object.keys(state._NodeStars).map(Number).sort((a, b) => b - a);
        if (keys.length > 90) {
            const keep = new Set(keys.slice(0, 90));
            for (const k of keys) {
                if (!keep.has(k)) {
                    delete state._NodeStars[k];
                }
            }
        }
    }
}

// Liệt kê các ải có thể càn quét
export function listSweep(state, limit) {
    const result = [];
    const seen = new Set();
    
    // 1. Từ _NodeStars giảm dần
    if (state._NodeStars) {
        const nodeStarsArr = Object.keys(state._NodeStars)
            .map(Number)
            .filter(id => state._NodeStars[id] === 3)
            .sort((a, b) => b - a);
            
        for (const id of nodeStarsArr) {
            if (result.length >= limit) break;
            if (!state._Swept?.[id] && !seen.has(id)) {
                seen.add(id);
                result.push(id);
            }
        }
    }
    
    // 2. Đi từ _LegacyThree xuống BDD_FIRST_FLOOR, k = 13, 12, 11
    const legacyThree = Number(state._LegacyThree) || (BDD_FIRST_FLOOR - 1);
    for (let f = legacyThree; f >= BDD_FIRST_FLOOR; f--) {
        if (result.length >= limit) break;
        for (const k of [13, 12, 11]) {
            if (result.length >= limit) break;
            const id = f * 100 + k;
            if (!state._Swept?.[id] && !seen.has(id)) {
                seen.add(id);
                result.push(id);
            }
        }
    }
    
    return result;
}

// Đánh dấu càn quét các ải
export function markSweep(state, ids) {
    state._Used = (Number(state._Used) || 0) + ids.length;
    state._Swept ??= {};
    state._SweptBox ??= {};
    
    for (const id of ids) {
        state._Swept[id] = 1;
    }
    
    // Kiểm tra các tầng hoàn thành đủ 3 ải (11, 12, 13)
    const touchedFloors = new Set();
    for (const id of ids) {
        touchedFloors.add(Math.floor(id / 100));
    }
    
    const completedFloors = [];
    for (const f of touchedFloors) {
        if (state._SweptBox[f]) continue;
        const allDone = [11, 12, 13].every(k => state._Swept[f * 100 + k] === 1);
        if (allDone) {
            state._SweptBox[f] = 1;
            completedFloors.push(f);
        }
    }
    
    completedFloors.sort((a, b) => a - b);
    return completedFloors;
}

// Gộp các phần thưởng trùng loại
export function mergeFlat(list) {
    const map = new Map();
    const order = [];
    
    for (const item of list) {
        const sub = item.ResourceTypeSub ?? 0;
        const modelId = item.GoodsModelId ?? item.ModelId ?? 0;
        const key = `${sub}_${modelId}`;
        
        const num = Number(item.Num ?? item.Count ?? 0) || 0;
        
        if (map.has(key)) {
            const existing = map.get(key);
            const currentNum = Number(existing.Num) || 0;
            existing.Num = Math.min(Number.MAX_SAFE_INTEGER, currentNum + num);
            if (Object.prototype.hasOwnProperty.call(existing, 'Count')) {
                existing.Count = existing.Num;
            }
        } else {
            const copy = { ...item };
            copy.Num = Math.min(Number.MAX_SAFE_INTEGER, num);
            if (Object.prototype.hasOwnProperty.call(copy, 'Count')) {
                copy.Count = copy.Num;
            }
            map.set(key, copy);
            order.push(copy);
        }
    }
    
    return order;
}

// Bùa mua bằng sao: giá trị theo phần vạn (600 = 6%). Tháp vô tận nên các chỉ số né, đỡ, giảm sát thương... phải có trần, nếu không cộng dồn sẽ thành bất tử.
export const BDD_BUFF_CAPS = { 301: 5000, 302: 3000, 303: 5000, 305: 4000, 411: 4000 };

export function clampBuffs(state) {
    if (!state || !Array.isArray(state.BuffInfo)) return;
    for (const b of state.BuffInfo) {
        if (!b || typeof b.FightattrId !== 'number' || typeof b.AddValue !== 'number') continue;
        const cap = BDD_BUFF_CAPS[b.FightattrId];
        if (cap !== undefined && b.AddValue > cap) {
            b.AddValue = cap;
        }
    }
}

export function cappedAttrs(state) {
    const reached = new Set();
    if (!state || !Array.isArray(state.BuffInfo)) return reached;
    for (const b of state.BuffInfo) {
        if (!b || typeof b.FightattrId !== 'number' || typeof b.AddValue !== 'number') continue;
        const cap = BDD_BUFF_CAPS[b.FightattrId];
        if (cap !== undefined && b.AddValue >= cap) {
            reached.add(b.FightattrId);
        }
    }
    return reached;
}

export function applyBuffs(heroes, buffs) {
    if (!Array.isArray(heroes)) return;
    const rawState = { BuffInfo: buffs };
    clampBuffs(rawState);
    const sums = {};
    if (Array.isArray(rawState.BuffInfo)) {
        for (const b of rawState.BuffInfo) {
            if (!b || typeof b.FightattrId !== 'number' || typeof b.AddValue !== 'number') continue;
            if (!Number.isFinite(b.AddValue) || b.AddValue < 0) continue;
            sums[b.FightattrId] = (sums[b.FightattrId] || 0) + b.AddValue;
        }
    }
    for (const idStr of Object.keys(sums)) {
        const id = Number(idStr);
        const cap = BDD_BUFF_CAPS[id];
        if (cap !== undefined && sums[id] > cap) {
            sums[id] = cap;
        }
    }
    for (const h of heroes) {
        if (!h || typeof h !== 'object' || !h.HeroModelId) continue;
        for (const idStr of Object.keys(sums)) {
            const id = Number(idStr);
            const v = sums[id];
            if (id === 402) {
                if (typeof h.HP === 'number') h.HP = Math.trunc(h.HP * (1 + v / 10000));
                if (typeof h.MaxHP === 'number') h.MaxHP = Math.trunc(h.MaxHP * (1 + v / 10000));
                if (typeof h.TotalHp === 'number') h.TotalHp = Math.trunc(h.TotalHp * (1 + v / 10000));
            } else if (id === 401) {
                if (typeof h.AP === 'number') h.AP = Math.trunc(h.AP * (1 + v / 10000));
            } else if (id === 301) {
                h.HIT = (h.HIT || 0) + v;
            } else if (id === 302) {
                h.DOD = (h.DOD || 0) + v;
            } else if (id === 303) {
                h.CRI = (h.CRI || 0) + v;
            } else if (id === 305) {
                h.BLO = (h.BLO || 0) + v;
            } else if (id === 410) {
                h.DAMADDR = (h.DAMADDR || 0) + v;
            } else if (id === 411) {
                h.DAMCUTR = (h.DAMCUTR || 0) + v;
            }
        }
    }
}

// Cung cấp thông tin công khai cho client
export function publicInfo(state) {
    const info = state.Info || {};
    info.Endless = 1;
    info.DailyMax = BDD_DAILY;
    info.DailyLeft = leftToday(state);
    info.CanSweep = listSweep(state, 1).length > 0 ? 1 : 0;
    info.WeekStars = Math.max(Number(info.MaxStarCount) || 0, Number(info.StarCount) || 0); // tổng sao, bản r806 đọc trường này ở bảng hạng
    
    if (state.NodeInfo && Array.isArray(state.NodeInfo)) {
        info.ProposeFap = state.NodeInfo.map(n => [1, 2, 3].map(s => proposeFap(n.Id, s)));
    } else {
        info.ProposeFap = [];
    }
    
    info.NeedReset = false;
    return info;
}
