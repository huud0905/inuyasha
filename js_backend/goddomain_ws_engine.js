import { load_feature_state, save_feature_state } from "./rpc_common.js";
import { nowTs } from "./runtime_env.js";
import * as mp from "./multiplayer_store.js";
import { creditGodOccupy, endGodMatch } from "./rpc_v600_features.js";

const POINT_COORDS = {
  1: [200, 440],
  2: [440, 175],
  3: [440, 705],
  4: [793, 440],
  5: [1146, 705],
  6: [1146, 175],
  7: [1386, 440],
};

// Khớp bảng GoddomainPointoutputRelation mà game dùng để tự đếm giữa hai lần đồng bộ
const OUTPUT_PER_SEC = [0, 1, 4, 8, 13, 20];
const VICTORY_SCORE = 2000;
const MATCH_DURATION_SEC = 1800;
const OCCUPY_SECONDS = 10;
const TICK_MS = 2000;
const SYNC_SECONDS = 5;
const RELIVE_SECONDS = 30;
const LOST_SECONDS = 90; // rớt mạng ngắn thì vào lại vẫn còn trận
const HELD_FIGHT_SECONDS = 60;
const ENGAGE_SECONDS = 20; // đang giao đấu thì không bỏ đi, không ai chen vào
const TEAM_SIZE = 5;
// Lực chiến quân lấp chỗ khi máy chủ ít người, tính theo người chơi
const FILLER_RATES = [0.7, 0.76, 0.82, 0.88, 0.94, 1, 1.04, 1.08, 1.12];

function safeInt(v, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

function getPointPos(pointId) {
  const p = POINT_COORDS[pointId] || POINT_COORDS[1];
  return [p[0], p[1]];
}

const flyTime = (a, b, speed) => Math.max(2, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(10, speed)));
const enemyOf = (team) => (team === "A" ? "B" : "A");

export class GodDomainWsEngine {
  // withDb(playerId, fn): chạy fn(conn) rồi ghi bền; canRun: false khi máy chủ đang tạm dừng ghi
  constructor({ db, wsSend, withDb = null, canRun = null }) {
    this.db = db;
    this.wsSend = wsSend;
    this.withDb = withDb || ((_pid, fn) => {
      const conn = db.getConnection();
      try {
        return fn(conn);
      } finally {
        conn.close();
      }
    });
    this.canRun = canRun || (() => true);
    this.clients = new Map(); // socket -> meta
    this.playerSockets = new Map(); // playerId -> socket
    this.rooms = new Map(); // roomId -> room
    this.playerRoom = new Map(); // playerId -> roomId
    this._tickTimer = null;
    this._roomSeq = 1;
    // Lệnh GodDomain.* hỏi trận đang chơi qua đây
    globalThis.__INU_GODDOMAIN__ = this;
  }

  registerClient(socket, meta) {
    this.clients.set(socket, meta);
  }

  unregisterClient(socket) {
    const meta = this.clients.get(socket);
    this.clients.delete(socket);
    const pid = String(meta?.playerId || "");
    if (!pid || this.playerSockets.get(pid) !== socket) return;
    this.playerSockets.delete(pid);
    const room = this._roomOf(pid);
    const seat = room?.players.get(pid);
    if (seat && !seat.isBot) {
      seat.LostAt = nowTs();
    }
  }

  _roomOf(pid) {
    const roomId = this.playerRoom.get(String(pid));
    return roomId ? this.rooms.get(roomId) || null : null;
  }

  _pushToSocket(socket, infoName, info) {
    if (!socket) return;
    try {
      this.wsSend(socket, {
        Code: 0,
        Status: 0,
        Data: { InfoName: infoName, Info: info },
      });
    } catch {
      this.unregisterClient(socket);
    }
  }

  _pushToRoom(room, infoName, info, onlyTeam = null) {
    if (!room) return;
    for (const p of room.players.values()) {
      if (p.isBot) continue;
      if (onlyTeam && p.TeamName !== onlyTeam) continue;
      const sock = this.playerSockets.get(String(p.PlayerId));
      if (sock) this._pushToSocket(sock, infoName, info);
    }
  }

  _ensureTickLoop() {
    if (this._tickTimer || this.rooms.size === 0) return;
    this._tickTimer = setInterval(() => {
      try {
        this._tickRooms();
      } catch (e) {
        console.warn("[GodDomainWS] tick error:", e?.message || e);
      }
    }, TICK_MS);
    if (typeof this._tickTimer.unref === "function") this._tickTimer.unref();
  }

  _stopTickIfIdle() {
    if (this.rooms.size === 0 && this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
  }

  _loadPlayerSummary(conn, playerId) {
    const row = conn.execute(
      "SELECT player_id, player_name, lv, fap, head_image_id, fashion_model_id, server_id FROM players WHERE player_id = ? LIMIT 1",
      [playerId],
    ).fetchone();
    const st = load_feature_state(conn, playerId, "v600_goddomain", () => ({}));
    const mountLv = Math.min(10, Math.max(1, safeInt(st?.MountLv, 1)));
    return {
      ...this._entry(row, playerId),
      MountModelId: Math.min(26010007, Math.max(26010001, safeInt(st?.PlaneModelId, 26010001))),
      MountModelLevel: mountLv,
      Speed: 30 + mountLv * 3,
      State: safeInt(st?.State, 0),
      st,
    };
  }

  _entry(row, playerId) {
    const lv = Math.max(1, safeInt(row?.lv, 50));
    const fap = Math.max(1, safeInt(row?.fap, 1));
    const name = String(row?.player_name || "Chiến Binh");
    return {
      PlayerId: String(playerId),
      Name: name,
      PlayerName: name,
      Lv: lv,
      PlayerLevel: lv,
      Fap: fap,
      FAP: fap,
      HeadImageId: safeInt(row?.head_image_id, 12010001) || 12010001,
      FashionModelId: safeInt(row?.fashion_model_id, 0),
      ServerName: `S${Math.max(1, safeInt(row?.server_id, 1))}`,
    };
  }

  // Chín đội hình người thật gần lực chiến nhất, thiếu thì lấp bằng quân máy cùng tầm
  _pickFighters(conn, me, need, skip) {
    const cols = "player_id, player_name, lv, fap, head_image_id, fashion_model_id, server_id";
    const near = (op, dir) =>
      conn.execute(
        `SELECT ${cols} FROM players WHERE player_id <> ? AND lv >= 20 AND fap > 0 AND fap ${op} ? ORDER BY fap ${dir} LIMIT 14`,
        [me.PlayerId, me.FAP],
      ).fetchall();
    const real = [...near("<=", "DESC"), ...near(">", "ASC")]
      .filter((r) => {
        const id = String(r.player_id);
        const rate = safeInt(r.fap, 0) / me.FAP;
        return rate >= 0.5 && rate <= 1.5 && !skip.has(id) && !mp.isBotPlayerId(id) && !mp.isHostedGuestPlayerId(id) && !mp.isQaPlayerId(id);
      })
      .sort((a, b) => Math.abs(safeInt(a.fap) - me.FAP) - Math.abs(safeInt(b.fap) - me.FAP))
      .slice(0, need)
      .map((r) => ({ ...this._entry(r, r.player_id), SourceId: String(r.player_id) }));
    for (let i = real.length; i < need; i++) {
      const fap = Math.max(1, Math.round(me.FAP * FILLER_RATES[i % FILLER_RATES.length]));
      real.push({
        ...this._entry({ player_name: `Thần Tướng ${i + 1}`, lv: me.Lv, fap, head_image_id: 12010001 + (i % 6) }, ""),
        ServerName: me.ServerName,
        SourceId: "",
      });
    }
    // Chia xen kẽ mạnh yếu để hai phe ngang sức
    return real.sort((a, b) => a.FAP - b.FAP);
  }

  _createRoom(conn, summaries) {
    const now = nowTs();
    const roomId = `gd_room_${now}_${this._roomSeq++}`;
    const players = new Map();
    const base = (team, isBot) => ({
      TeamName: team,
      BornPoint: team === "A" ? 1 : 7,
      Status: 2,
      CurPos: getPointPos(team === "A" ? 1 : 7),
      TargetPos: getPointPos(team === "A" ? 1 : 7),
      CurrentPointId: team === "A" ? 1 : 7,
      SkillIds: [],
      ReceivePassiveSkills: [],
      KillNum: 0,
      OccupyResNum: 0,
      Glory: 0,
      isBot,
    });

    const skip = new Set();
    let totalFap = 0;
    for (const s of summaries) {
      skip.add(String(s.PlayerId));
      totalFap += s.FAP;
    }
    const avgFap = Math.round(totalFap / summaries.length);

    for (let i = 0; i < summaries.length; i++) {
      const summary = summaries[i];
      const { st: _st, State: _state, ...self } = summary;
      players.set(self.PlayerId, {
        ...self,
        ...base("A", i > 0),
        Owner: true,
        LostAt: 0,
        Acts: 0,
        Goal: 0,
        NextAt: now + 8 + i * 4,
      });
    }

    let countA = summaries.length;
    const firstSelf = summaries[0];
    const need = TEAM_SIZE * 2 - summaries.length;
    this._pickFighters(conn, { ...firstSelf, FAP: avgFap }, need, skip).forEach((f, i) => {
      const team = i % 2 === 1 && countA < TEAM_SIZE ? "A" : "B";
      if (team === "A") countA += 1;
      const id = `gd_bot_${roomId}_${i + 1}`;
      const mountLv = 1 + (i % 5);
      players.set(id, {
        ...f,
        PlayerId: id,
        MountModelId: 26010001 + (i % 5),
        MountModelLevel: mountLv,
        Speed: 30 + mountLv * 3,
        ...base(team, true),
        Goal: 0,
        NextAt: now + 6 + i * 4,
      });
    });

    const points = new Map();
    for (let pid = 2; pid <= 6; pid++) {
      points.set(pid, {
        ResPointId: pid,
        ResPointStatus: 0, // 0=trống, 1=đang chiếm, 2=đã chiếm
        TeamName: "",
        OccupyTeamName: "",
        OperatePlayerId: "",
        OccupyEndAt: 0,
        A: [],
        B: [],
      });
    }

    const room = {
      id: roomId,
      startedAt: now,
      lastTickAt: now,
      lastSyncAt: now,
      outputA: 0,
      outputB: 0,
      players,
      points,
      held: new Map(), // playerId -> trận vừa dựng, chờ chấm
      duels: new Map(), // playerId -> trận vừa chốt, chờ báo cả phòng
      chatLog: [],
    };
    // Hai địch giữ sẵn hai cứ điểm để vào trận là có người đánh
    const foes = [...players.values()].filter((p) => p.TeamName === "B");
    [[foes[0], 6], [foes[2] || foes[1], 4]].forEach(([foe, pointId]) => {
      if (!foe) return;
      this._place(room, foe, pointId);
      foe.NextAt = now + 45;
    });
    this.rooms.set(roomId, room);
    for (const s of summaries) {
      this.playerRoom.set(String(s.PlayerId), roomId);
    }
    this._ensureTickLoop();
    return room;
  }

  // Đưa người vào cứ điểm (hoặc ra ngoài khi pointId = 0)
  _place(room, p, pointId) {
    for (const pt of room.points.values()) {
      pt.A = pt.A.filter((id) => id !== p.PlayerId);
      pt.B = pt.B.filter((id) => id !== p.PlayerId);
    }
    const pt = room.points.get(pointId);
    if (!pt) return null;
    p.Status = 1;
    p.CurrentPointId = pointId;
    p.CurPos = getPointPos(pointId);
    p.TargetPos = getPointPos(pointId);
    pt[p.TeamName].push(p.PlayerId);
    return pt;
  }

  _countOccupiedPoints(room) {
    let a = 0;
    let b = 0;
    for (const pt of room.points.values()) {
      if (pt.ResPointStatus === 2) {
        if (pt.OccupyTeamName === "A") a += 1;
        else if (pt.OccupyTeamName === "B") b += 1;
      }
    }
    return { A: a, B: b };
  }

  _buildResInfoPayload(pt, now) {
    const remain = pt.ResPointStatus === 1 ? Math.max(1, pt.OccupyEndAt - now) : 0;
    return {
      ResPointId: pt.ResPointId,
      ResPointStatus: pt.ResPointStatus,
      Time: remain > 0 ? remain : null,
      TeamName: pt.TeamName || "",
      OccupyTeamName: pt.OccupyTeamName || "",
      OperatePlayerId: pt.OperatePlayerId || "",
      A: [...pt.A],
      B: [...pt.B],
    };
  }

  _publicPlayers(room) {
    return [...room.players.values()].map(({ isBot, CurrentPointId, SourceId, Goal, NextAt, Owner, LostAt, Acts, FightWith, FightUntil, ...rest }) => rest);
  }

  // Đồng đội cùng bấm ghép trận
  _teamMates(conn, summary) {
    const teamId = String(summary.st?.TeamInfo?.TeamId ?? "");
    if (!teamId) return [];
    const members = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", () => ({}))?.teamsById?.[teamId]?.TeamInfo?.TeamMember;
    if (!Array.isArray(members)) return [];
    const sId = String(summary.PlayerId);
    if (!members.some((m) => String(m?.PlayerId ?? "") === sId)) return [];
    const mates = [];
    for (const m of members) {
      const mid = String(m?.PlayerId ?? "");
      if (mid && mid !== sId) {
        mates.push(mid);
      }
    }
    return mates.slice(0, 2);
  }

  // Người chơi vào thay máy ở chỗ của mình
  _takeSeat(p) {
    p.isBot = false;
    p.LostAt = 0;
    p.Glory = 0;
    if (p.Status === 2 && p.Goal) {
      p.CurPos = p.TargetPos = getPointPos(p.Goal);
      p.CurrentPointId = p.Goal;
      p.Status = 3;
    }
    p.Goal = 0;
  }

  // Người chơi rời hoặc rớt mạng lâu: máy đánh thay để đồng đội chơi tiếp
  _leaveSeat(room, p, now) {
    p.isBot = true;
    p.LostAt = 0;
    p.Goal = 0;
    p.NextAt = now + 2;
    room.held.delete(p.PlayerId);
    room.duels.delete(p.PlayerId);
  }

  onPlayerLogin(socket, meta) {
    const pid = String(meta.playerId || "");
    if (!pid) return;
    this.playerSockets.set(pid, socket);

    const existingRoom = this._roomOf(pid);
    if (existingRoom && existingRoom.players.has(pid)) {
      const me = existingRoom.players.get(pid);
      me.LostAt = 0;
      if (me.isBot) {
        this._takeSeat(me);
        this.withDb(pid, (conn) => {
          const st = load_feature_state(conn, pid, "v600_goddomain", () => ({}));
          st.State = 3;
          save_feature_state(conn, pid, "v600_goddomain", st);
        });
      }
      const now = nowTs();
      const counts = this._countOccupiedPoints(existingRoom);
      const curPt = me.Status === 1 ? existingRoom.points.get(me.CurrentPointId) : null;
      const loginAgainInfo = {
        ChatInfo: existingRoom.chatLog.slice(-20),
        AllPlayerInfo: this._publicPlayers(existingRoom),
        ResInfo: curPt ? this._buildResInfoPayload(curPt, now) : {},
        OutPutPointNum: {
          OutputNumA: Math.floor(existingRoom.outputA),
          OutputNumB: Math.floor(existingRoom.outputB),
          A: counts.A,
          B: counts.B,
          Time: Math.max(0, MATCH_DURATION_SEC - (now - existingRoom.startedAt)),
        },
        AllResOccupyedInfo: [...existingRoom.points.values()].map((pt) => ({
          ResPointId: pt.ResPointId,
          ResPointStatus: pt.ResPointStatus,
          TeamName: pt.ResPointStatus === 2 ? pt.OccupyTeamName : pt.TeamName,
        })),
      };
      setTimeout(() => {
        if (this.playerSockets.get(pid) === socket) {
          this._pushToSocket(socket, "LoginAgainInfo", loginAgainInfo);
        }
      }, 300);
      return;
    }

    const room = this.withDb(pid, (conn) => {
      const summary = this._loadPlayerSummary(conn, pid);
      if (summary.State !== 2 && summary.State !== 3) return null;
      const mateIds = this._teamMates(conn, summary);
      const summaries = [summary];
      for (const mid of mateIds) {
        if (!this._roomOf(mid)) {
          const mSum = this._loadPlayerSummary(conn, mid);
          if (mSum.State === 2) {
            summaries.push(mSum);
          }
        }
      }
      const made = this._createRoom(conn, summaries);
      summary.st.State = 3;
      save_feature_state(conn, pid, "v600_goddomain", summary.st);
      return made;
    });
    if (!room) {
      // Không còn trận nào: game đang mở trận cũ thì tự về màn chờ
      setTimeout(() => {
        if (this.playerSockets.get(pid) === socket) this._pushToSocket(socket, "BattleGone", {});
      }, 300);
      return;
    }
    const battleInfoArr = this._publicPlayers(room);
    setTimeout(() => {
      if (this.playerSockets.get(pid) === socket) {
        this._pushToSocket(socket, "BattleInfo", battleInfoArr);
      }
    }, 600);
  }

  // ---- Lệnh GodDomain.* hỏi trận đang chơi ----

  memberOf(playerId, targetId) {
    return this._roomOf(playerId)?.players.get(String(targetId)) || null;
  }

  // Trả câu báo lỗi, hoặc "" khi đã bắt đầu chiếm
  startOccupy(playerId, pointId, now = nowTs()) {
    const room = this._roomOf(playerId);
    const me = room?.players.get(String(playerId));
    const pt = room?.points.get(safeInt(pointId, 0));
    if (!me) return "Bạn chưa ở trong trận Thành Trên Mây";
    if (!pt || me.Status !== 1 || me.CurrentPointId !== pt.ResPointId) return "Bạn chưa đứng ở cứ điểm này";
    if (pt.TeamName === me.TeamName) return "Phe mình đã giữ cứ điểm này";
    if (pt[enemyOf(me.TeamName)].length > 0) return "Phải đánh bại hết địch ở đây trước";
    this._beginOccupy(room, me, pt, now);
    return "";
  }

  _beginOccupy(room, p, pt, now) {
    pt.ResPointStatus = 1;
    pt.TeamName = p.TeamName;
    pt.OperatePlayerId = p.PlayerId;
    pt.OccupyEndAt = now + OCCUPY_SECONDS;
  }

  _announceOccupy(room, pt, status) {
    const p = room.players.get(pt.OperatePlayerId);
    const counts = this._countOccupiedPoints(room);
    this._pushToRoom(room, "ResPointStatus", {
      ResPointId: pt.ResPointId,
      TeamName: pt.TeamName,
      OccupyTeamName: pt.OccupyTeamName || "",
      ResPointStatus: status,
      PlayerId: pt.OperatePlayerId || "",
      A: counts.A,
      B: counts.B,
    });
    this._chat(room, {
      Type: 2,
      PointId: pt.ResPointId,
      PlayerId: pt.OperatePlayerId || "",
      PlayerName: p ? p.PlayerName : "Chiến Binh",
      Status: status,
    });
  }

  _chat(room, msg, onlyTeam = null) {
    room.chatLog.push(msg);
    if (room.chatLog.length > 40) room.chatLog = room.chatLog.slice(-40);
    this._pushToRoom(room, "ChatInfo", [msg], onlyTeam);
  }

  // Địch đang đứng cùng cứ điểm với người chơi
  foeOf(playerId, targetId) {
    const room = this._roomOf(playerId);
    const me = room?.players.get(String(playerId));
    const foe = room?.players.get(String(targetId));
    if (!me || !foe || foe.TeamName === me.TeamName || me.Status !== 1 || foe.Status !== 1) return null;
    return foe.CurrentPointId === me.CurrentPointId ? foe : null;
  }

  // Đồng đội khác đang đánh người này
  busyFoe(playerId, targetId, now = nowTs()) {
    const room = this._roomOf(playerId);
    const foe = room?.players.get(String(targetId));
    return Boolean(foe && foe.FightWith && foe.FightWith !== String(playerId) && now < (foe.FightUntil || 0));
  }

  heldFight(playerId, targetId, now = nowTs()) {
    const held = this._roomOf(playerId)?.held.get(String(playerId));
    return held && held.targetId === String(targetId) && now - held.at <= HELD_FIGHT_SECONDS ? held : null;
  }

  holdFight(playerId, targetId, fight, guess, now = nowTs()) {
    const room = this._roomOf(playerId);
    const me = room?.players.get(String(playerId));
    const pointId = me?.CurrentPointId || 0;
    room?.held.set(String(playerId), { targetId: String(targetId), pointId, fight, guess, at: now });
    const foe = room?.players.get(String(targetId));
    if (foe) {
      foe.FightWith = String(playerId);
      foe.FightUntil = now + ENGAGE_SECONDS;
      foe.NextAt = Math.max(foe.NextAt || 0, now + ENGAGE_SECONDS);
    }
  }

  // Chốt trận vừa đánh: người thua về điểm xuất phát, Vinh Dự vào bảng kết quả trận
  closeFight(playerId, isWin, gain, now = nowTs()) {
    const room = this._roomOf(playerId);
    const me = room?.players.get(String(playerId));
    const held = room?.held.get(String(playerId));
    if (!me || !held) return;
    room.held.delete(String(playerId));
    const foe = room.players.get(held.targetId);
    if (!foe) return;
    foe.FightWith = "";
    foe.FightUntil = 0;
    me.Acts += 1;
    this._settleDuel(room, isWin ? me : foe, isWin ? foe : me, now);
    me.Glory += safeInt(gain, 0);
    room.duels.set(String(playerId), { foe, isWin, pointId: held.pointId });
  }

  dropFight(playerId) {
    this._roomOf(playerId)?.held.delete(String(playerId));
  }

  // Người đang chiếm bị hạ mà không còn đồng đội ở đó: cứ điểm trở lại như trước
  _breakOccupy(room, loser) {
    for (const pt of room.points.values()) {
      if (pt.ResPointStatus !== 1 || pt.OperatePlayerId !== loser.PlayerId || pt[loser.TeamName].length > 0) continue;
      pt.TeamName = pt.OccupyTeamName;
      pt.ResPointStatus = pt.OccupyTeamName ? 2 : 0;
      pt.OperatePlayerId = "";
      pt.OccupyEndAt = 0;
      const counts = this._countOccupiedPoints(room);
      this._pushToRoom(room, "ResPointStatus", {
        ResPointId: pt.ResPointId,
        TeamName: pt.TeamName,
        OccupyTeamName: pt.OccupyTeamName,
        ResPointStatus: pt.ResPointStatus,
        PlayerId: "",
        A: counts.A,
        B: counts.B,
      });
    }
  }

  _settleDuel(room, winner, loser, now) {
    winner.KillNum += 1;
    this._place(room, loser, 0);
    this._breakOccupy(room, loser);
    loser.Status = 2;
    loser.CurrentPointId = loser.BornPoint;
    loser.CurPos = getPointPos(loser.BornPoint);
    loser.TargetPos = getPointPos(loser.BornPoint);
    if (loser.isBot) {
      loser.Goal = 0;
      loser.NextAt = now + RELIVE_SECONDS;
    }
  }

  _announceDuel(room, attacker, target, isWin) {
    this._pushToRoom(room, "FightInfo", {
      attackPlayerId: attacker.PlayerId,
      targetPlayerId: target.PlayerId,
      isWin,
      attackPlayerKillNum: attacker.KillNum,
      targetPlayerKillNum: target.KillNum,
    });
  }

  onGodDomainRpc(socket, meta, methodLower, params, rpcData) {
    const pid = String(meta.playerId || "");
    if (!pid || !rpcData || Number(rpcData.Status ?? 0) !== 0) return;
    const room = this._roomOf(pid);
    const me = room?.players.get(pid);
    if (!me) {
      // Trận đã đóng mà màn cứ điểm còn mở: vẫn trả tin rời để nút X thoát được
      if (methodLower === "quit") {
        this._pushToSocket(socket, "PlayerEnterOrQuite", { ResPointId: safeInt(params[0], 1) || 1, TeamName: "A", PlayerId: pid, IsEnter: false });
      }
      return;
    }
    const now = nowTs();

    if (methodLower === "move") {
      const pointId = safeInt(params[0], 1);
      if (pointId < 1 || pointId > 7) return;
      const from = me.CurPos;
      this._place(room, me, 0);
      me.TargetPos = getPointPos(pointId);
      me.Status = 2;
      this._pushToRoom(room, "MoveInfo", { PlayerId: pid, CurPos: from, TargetPos: me.TargetPos });
      me.CurPos = getPointPos(pointId);
      me.CurrentPointId = pointId;
      return;
    }

    if (methodLower === "enter") {
      const pt = this._place(room, me, safeInt(params[0], me.CurrentPointId || 2));
      if (!pt) return;
      this._pushToRoom(room, "PlayerEnterOrQuite", {
        ResPointId: pt.ResPointId,
        TeamName: me.TeamName,
        PlayerId: pid,
        IsEnter: true,
      });
      this._pushToSocket(socket, "ResInfo", this._buildResInfoPayload(pt, now));
      return;
    }

    if (methodLower === "quit") {
      const pointId = safeInt(params[0], me.CurrentPointId || 2);
      this._place(room, me, 0);
      me.Status = 3;
      this._pushToRoom(room, "PlayerEnterOrQuite", {
        ResPointId: pointId,
        TeamName: me.TeamName,
        PlayerId: pid,
        IsEnter: false,
      });
      return;
    }

    if (methodLower === "occupy") {
      const pt = room.points.get(safeInt(params[0], 0));
      if (pt && pt.ResPointStatus === 1 && pt.OperatePlayerId === pid) this._announceOccupy(room, pt, 1);
      return;
    }

    if (methodLower === "fight") {
      const duel = room.duels.get(pid);
      if (!duel) return;
      room.duels.delete(pid);
      this._announceDuel(room, me, duel.foe, duel.isWin);
      const pt = room.points.get(duel.pointId);
      if (pt && duel.isWin) this._pushToSocket(socket, "ResInfo", this._buildResInfoPayload(pt, now));
      return;
    }

    if (methodLower === "chat") {
      const content = String(params[0] || "").slice(0, 300);
      if (content) this._chat(room, { Type: 1, Name: me.PlayerName, Content: content }, me.TeamName);
      return;
    }

    if (methodLower === "skill") {
      const skillId = safeInt(params[0], 0);
      if (skillId > 0) {
        this._pushToRoom(room, "SkillEffect", {
          PlayerId: pid,
          SkillId: skillId,
          EffectInfo: [{ PlayerId: pid, FinalValue: me.Speed }],
        });
      }
      return;
    }

    if (methodLower === "cancel") {
      this._pushToRoom(room, "CancelTeam", { PlayerId: pid }, me.TeamName);
      this.playerRoom.delete(pid);
      this._leaveSeat(room, me, now);
      if (![...room.players.values()].some((p) => p.Owner && !p.isBot)) {
        this._dropRoom(room);
      }
    }
  }

  // Quân máy: bay tới cứ điểm chưa thuộc phe mình, đánh quân địch, chiếm, giữ một lúc rồi đi tiếp.
  // Không tự đánh người chơi: người chơi là bên bấm Đánh.
  _runBot(room, bot, now) {
    if (now < bot.NextAt) return;
    const foeTeam = enemyOf(bot.TeamName);

    if (bot.Goal) {
      const pt = this._place(room, bot, bot.Goal);
      bot.Goal = 0;
      bot.NextAt = now + 3;
      this._pushToRoom(room, "PlayerEnterOrQuite", {
        ResPointId: pt.ResPointId,
        TeamName: bot.TeamName,
        PlayerId: bot.PlayerId,
        IsEnter: true,
      });
      return;
    }

    const here = bot.Status === 1 ? room.points.get(bot.CurrentPointId) : null;
    if (here) {
      const foes = here[foeTeam].map((id) => room.players.get(id)).filter(Boolean);
      const foe = foes.find((p) => p.isBot && !(p.FightUntil > now));
      if (foe) {
        const isWin = bot.FAP * (0.85 + Math.random() * 0.3) >= foe.FAP;
        this._settleDuel(room, isWin ? bot : foe, isWin ? foe : bot, now);
        if (isWin) bot.NextAt = now + 4;
        this._announceDuel(room, bot, foe, isWin);
        return;
      }
      if (here.TeamName !== bot.TeamName) {
        if (foes.length > 0) {
          bot.NextAt = now + 4;
          return;
        }
        this._beginOccupy(room, bot, here, now);
        this._announceOccupy(room, here, 1);
        bot.NextAt = now + OCCUPY_SECONDS + 20 + Math.floor(Math.random() * 25);
        return;
      }
    }

    const wanted = [...room.points.values()].filter((pt) => pt.TeamName !== bot.TeamName && pt[bot.TeamName].length === 0);
    if (wanted.length === 0) {
      bot.NextAt = now + 10;
      return;
    }
    const from = bot.CurPos;
    wanted.sort((a, b) => flyTime(from, getPointPos(a.ResPointId), 30) - flyTime(from, getPointPos(b.ResPointId), 30));
    const goal = wanted[Math.random() < 0.7 ? 0 : wanted.length - 1].ResPointId;
    if (here) {
      this._place(room, bot, 0);
      this._pushToRoom(room, "PlayerEnterOrQuite", {
        ResPointId: here.ResPointId,
        TeamName: bot.TeamName,
        PlayerId: bot.PlayerId,
        IsEnter: false,
      });
    }
    bot.Status = 2;
    bot.TargetPos = getPointPos(goal);
    this._pushToRoom(room, "MoveInfo", { PlayerId: bot.PlayerId, CurPos: from, TargetPos: bot.TargetPos });
    bot.Goal = goal;
    bot.NextAt = now + flyTime(from, bot.TargetPos, bot.Speed);
  }

  _finishOccupy(room, pt) {
    pt.ResPointStatus = 2;
    pt.OccupyTeamName = pt.TeamName;
    const p = room.players.get(pt.OperatePlayerId);
    if (p) {
      p.OccupyResNum += 1;
      if (!p.isBot) {
        p.Acts += 1;
      }
      if (p.isBot) {
        p.Glory += 100;
      } else {
        try {
          p.Glory += this.withDb(p.PlayerId, (conn) => creditGodOccupy(conn, p.PlayerId));
        } catch (e) {
          console.warn("[GodDomainWS] cộng Vinh Dự hỏng:", p.PlayerId, e?.message || e);
        }
      }
    }
    this._announceOccupy(room, pt, 2);
  }

  // Không còn người chơi nào trong trận
  _dropRoom(room) {
    this.rooms.delete(room.id);
    const dropIds = [];
    for (const p of room.players.values()) {
      if (p.Owner) {
        const pid = String(p.PlayerId);
        if (this.playerRoom.get(pid) === room.id) {
          this.playerRoom.delete(pid);
          dropIds.push(pid);
          try {
            this.withDb(pid, (conn) => endGodMatch(conn, pid, false, nowTs()));
          } catch (e) {
            console.warn("[GodDomainWS] drop room end hỏng:", pid, e?.message || e);
          }
        }
      }
    }
    if (dropIds.length > 0) {
      globalThis.__INU_PUSH__?.send(dropIds, 8304);
    }
    this._stopTickIfIdle();
  }

  _tickRooms() {
    const now = nowTs();
    const running = this.canRun();
    for (const room of [...this.rooms.values()]) {
      const dt = Math.max(0, now - room.lastTickAt);
      room.lastTickAt = now;
      if (!running) continue;

      for (const p of [...room.players.values()]) {
        if (!p.isBot && p.LostAt > 0 && now - p.LostAt >= LOST_SECONDS) {
          this._leaveSeat(room, p, now);
        }
        if (p.isBot) {
          this._runBot(room, p, now);
        }
      }

      for (const pt of room.points.values()) {
        if (pt.ResPointStatus === 1 && now >= pt.OccupyEndAt) this._finishOccupy(room, pt);
      }

      const counts = this._countOccupiedPoints(room);
      room.outputA += OUTPUT_PER_SEC[counts.A] * dt;
      room.outputB += OUTPUT_PER_SEC[counts.B] * dt;
      if (now - room.lastSyncAt >= SYNC_SECONDS) {
        room.lastSyncAt = now;
        this._pushToRoom(room, "ResourceOutputInfo", {
          A: Math.min(VICTORY_SCORE, Math.floor(room.outputA)),
          B: Math.min(VICTORY_SCORE, Math.floor(room.outputB)),
        });
      }

      const hasHumanOwner = [...room.players.values()].some((p) => p.Owner && !p.isBot);
      if (room.outputA >= VICTORY_SCORE || room.outputB >= VICTORY_SCORE || now - room.startedAt >= MATCH_DURATION_SEC || !hasHumanOwner) {
        if (!hasHumanOwner) {
          this._dropRoom(room);
        } else {
          this._endRoom(room);
        }
      }
    }
    this._stopTickIfIdle();
  }

  _endRoom(room) {
    const teams = { A: [], B: [] };
    for (const p of room.players.values()) {
      teams[p.TeamName].push({
        Name: p.PlayerName,
        ServerName: p.ServerName,
        Lv: p.Lv,
        KillNum: p.KillNum,
        OccupyResNum: p.OccupyResNum,
        Glory: p.isBot ? p.OccupyResNum * 100 + p.KillNum * 120 : p.Glory,
      });
    }
    this._pushToRoom(room, "BattleResult", {
      ResourceOutputA: Math.min(VICTORY_SCORE, Math.floor(room.outputA)),
      ResourceOutputB: Math.min(VICTORY_SCORE, Math.floor(room.outputB)),
      WinTeam: room.outputA >= room.outputB ? "A" : "B",
      A: teams.A,
      B: teams.B,
    });
    this.rooms.delete(room.id);
    for (const p of room.players.values()) {
      if (p.Owner) {
        const pid = String(p.PlayerId);
        if (this.playerRoom.get(pid) !== room.id) continue;
        this.playerRoom.delete(pid);
        try {
          this.withDb(pid, (conn) => endGodMatch(conn, pid, p.Acts > 0, nowTs()));
        } catch (e) {
          console.warn("[GodDomainWS] kết thúc trận hỏng:", pid, e?.message || e);
        }
      }
    }
  }

  shutdown() {
    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
    this.rooms.clear();
    this.playerRoom.clear();
    this.playerSockets.clear();
    this.clients.clear();
    if (globalThis.__INU_GODDOMAIN__ === this) globalThis.__INU_GODDOMAIN__ = null;
  }
}
