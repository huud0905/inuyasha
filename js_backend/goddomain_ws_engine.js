import { load_feature_state, save_feature_state, rank_fixtures } from "./rpc_common.js";
import { nowTs } from "./runtime_env.js";

const POINT_COORDS = {
  1: [200, 440],
  2: [440, 175],
  3: [440, 705],
  4: [793, 440],
  5: [1146, 705],
  6: [1146, 175],
  7: [1386, 440],
};

// Resource output per second per occupied point count (matches GoddomainPointoutputRelation)
const OUTPUT_PER_SEC = [0, 3, 6, 10, 15, 25];
const VICTORY_SCORE = 2000;
const MATCH_DURATION_SEC = 1800;
const OCCUPY_SECONDS = 10;

function safeInt(v, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

function getPointPos(pointId) {
  const p = POINT_COORDS[pointId] || POINT_COORDS[1];
  return [p[0], p[1]];
}

export class GodDomainWsEngine {
  constructor({ db, wsSend }) {
    this.db = db;
    this.wsSend = wsSend;
    this.clients = new Map(); // socket -> meta
    this.playerSockets = new Map(); // playerId -> socket
    this.rooms = new Map(); // roomId -> room
    this.playerRoom = new Map(); // playerId -> roomId
    this._tickTimer = null;
    this._roomSeq = 1;
  }

  registerClient(socket, meta) {
    this.clients.set(socket, meta);
  }

  unregisterClient(socket) {
    const meta = this.clients.get(socket);
    this.clients.delete(socket);
    if (meta && meta.playerId) {
      const pid = String(meta.playerId);
      if (this.playerSockets.get(pid) === socket) {
        this.playerSockets.delete(pid);
        const roomId = this.playerRoom.get(pid);
        if (roomId) {
          const room = this.rooms.get(roomId);
          if (room) {
            const pObj = room.players.get(pid);
            room.players.delete(pid);
            for (const pt of room.points.values()) {
              pt.A = pt.A.filter((id) => id !== pid);
              pt.B = pt.B.filter((id) => id !== pid);
            }
            if (pObj) {
              this._pushToRoom(room, "PlayerEnterOrQuite", {
                ResPointId: pObj.CurrentPointId || 2,
                TeamName: pObj.TeamName || "A",
                PlayerId: pid,
                IsEnter: false,
              });
            }
          }
          this.playerRoom.delete(pid);
        }
      }
    }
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
    }, 5000);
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
    return {
      PlayerId: String(playerId),
      Name: String(row?.player_name || "Chiến Binh"),
      PlayerName: String(row?.player_name || "Chiến Binh"),
      Lv: Math.max(1, safeInt(row?.lv, 50)),
      Fap: Math.max(10000, safeInt(row?.fap, 50000)),
      FAP: Math.max(10000, safeInt(row?.fap, 50000)),
      HeadImageId: safeInt(row?.head_image_id, 12010001) || 12010001,
      FashionModelId: safeInt(row?.fashion_model_id, 0),
      ServerName: `S${Math.max(1, safeInt(row?.server_id, 1))}`,
      MountModelId: Math.min(26010007, Math.max(26010001, safeInt(st?.PlaneModelId, 26010001))),
      MountModelLevel: Math.min(10, Math.max(1, safeInt(st?.MountLv, 1))),
      Speed: 30 + Math.min(10, Math.max(1, safeInt(st?.MountLv, 1))) * 3,
      State: safeInt(st?.State, 0),
      st,
    };
  }

  _createRoomForPlayer(conn, playerSummary) {
    const now = nowTs();
    const roomId = `gd_room_${now}_${this._roomSeq++}`;
    const players = new Map();

    const selfEntry = {
      ...playerSummary,
      TeamName: "A",
      BornPoint: 1,
      Status: 2,
      CurPos: getPointPos(1),
      TargetPos: getPointPos(1),
      CurrentPointId: 1,
      SkillIds: [],
      ReceivePassiveSkills: [],
      KillNum: 0,
      OccupyResNum: 0,
      Glory: 0,
      isBot: false,
    };
    delete selfEntry.st;
    delete selfEntry.State;
    players.set(selfEntry.PlayerId, selfEntry);

    const fixtures = rank_fixtures();
    const botPool = fixtures.length >= 9 ? fixtures : Array.from({ length: 9 }, (_, i) => ({
      PlayerId: `gd_bot_${i + 1}`,
      Name: `Thần Tướng ${i + 1}`,
      Lv: 55 + i,
      FAP: 35000 + i * 4500,
      HeadImageId: 12010001 + (i % 6),
      FashionModelId: 0,
      ServerName: "S1",
    }));

    // 4 teammates for Team A, 5 enemies for Team B
    for (let i = 0; i < 9; i++) {
      const fx = botPool[i % botPool.length];
      const isTeamA = i < 4;
      const bornPoint = isTeamA ? 1 : 7;
      const botId = `gd_bot_${roomId}_${i + 1}`;
      const botEntry = {
        PlayerId: botId,
        Name: String(fx.Name || `Thần Tướng ${i + 1}`),
        PlayerName: String(fx.Name || `Thần Tướng ${i + 1}`),
        Lv: Math.max(30, safeInt(fx.Lv, 50)),
        Fap: Math.max(12000, safeInt(fx.FAP, 40000)),
        FAP: Math.max(12000, safeInt(fx.FAP, 40000)),
        HeadImageId: safeInt(fx.HeadImageId, 12010001) || 12010001,
        FashionModelId: safeInt(fx.FashionModelId, 0),
        ServerName: String(fx.ServerName || fx.Zone || "S1"),
        MountModelId: 26010001 + (i % 5),
        MountModelLevel: 1 + (i % 5),
        Speed: 32 + (i % 5) * 3,
        TeamName: isTeamA ? "A" : "B",
        BornPoint: bornPoint,
        Status: 2,
        CurPos: getPointPos(bornPoint),
        TargetPos: getPointPos(bornPoint),
        CurrentPointId: bornPoint,
        SkillIds: [],
        ReceivePassiveSkills: [],
        KillNum: 0,
        OccupyResNum: 0,
        Glory: 0,
        isBot: true,
      };
      players.set(botId, botEntry);
    }

    const points = new Map();
    for (let pid = 2; pid <= 6; pid++) {
      points.set(pid, {
        ResPointId: pid,
        ResPointStatus: 0, // 0=clear, 1=capturing, 2=occupied
        TeamName: "",
        OccupyTeamName: "",
        OperatePlayerId: "",
        OccupyEndAt: 0,
        A: [],
        B: [],
      });
    }

    // Place 2 enemy bots on points 5 & 6 so player can immediately fight or contest
    const bBots = [...players.values()].filter((p) => p.TeamName === "B" && p.isBot);
    if (bBots[0]) {
      bBots[0].CurrentPointId = 6;
      bBots[0].CurPos = getPointPos(6);
      bBots[0].TargetPos = getPointPos(6);
      bBots[0].Status = 1;
      points.get(6).B.push(bBots[0].PlayerId);
    }
    if (bBots[1]) {
      bBots[1].CurrentPointId = 4;
      bBots[1].CurPos = getPointPos(4);
      bBots[1].TargetPos = getPointPos(4);
      bBots[1].Status = 1;
      points.get(4).B.push(bBots[1].PlayerId);
    }

    const room = {
      id: roomId,
      startedAt: now,
      lastTickAt: now,
      outputA: 0,
      outputB: 0,
      players,
      points,
      chatLog: [],
    };
    this.rooms.set(roomId, room);
    this.playerRoom.set(selfEntry.PlayerId, roomId);
    this._ensureTickLoop();
    return room;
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
      Time: pt.ResPointStatus === 1 ? remain : null,
      TeamName: pt.TeamName || "",
      OccupyTeamName: pt.OccupyTeamName || "",
      OperatePlayerId: pt.OperatePlayerId || "",
      A: [...pt.A],
      B: [...pt.B],
    };
  }

  onPlayerLogin(socket, meta) {
    const pid = String(meta.playerId || "");
    if (!pid) return;
    this.playerSockets.set(pid, socket);

    const conn = this.db.getConnection();
    let summary;
    try {
      summary = this._loadPlayerSummary(conn, pid);
    } finally {
      conn.close();
    }

    const existingRoomId = this.playerRoom.get(pid);
    const existingRoom = existingRoomId ? this.rooms.get(existingRoomId) : null;
    if (existingRoom && existingRoom.players.has(pid)) {
      const now = nowTs();
      const counts = this._countOccupiedPoints(existingRoom);
      const me = existingRoom.players.get(pid);
      const curPt = me.Status === 1 ? existingRoom.points.get(me.CurrentPointId) : null;
      const loginAgainInfo = {
        ChatInfo: existingRoom.chatLog.slice(-20),
        AllPlayerInfo: [...existingRoom.players.values()].map(({ isBot, CurrentPointId, ...rest }) => rest),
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

    if (summary.State === 2 || summary.State === 3) {
      const conn2 = this.db.getConnection();
      let room;
      try {
        room = this._createRoomForPlayer(conn2, summary);
        summary.st.State = 3;
        save_feature_state(conn2, pid, "v600_goddomain", summary.st);
      } finally {
        conn2.close();
      }
      const battleInfoArr = [...room.players.values()].map(({ isBot, CurrentPointId, ...rest }) => rest);
      setTimeout(() => {
        if (this.playerSockets.get(pid) === socket) {
          this._pushToSocket(socket, "BattleInfo", battleInfoArr);
        }
      }, 600);
    }
  }

  onGodDomainRpc(socket, meta, methodLower, params, rpcData) {
    const pid = String(meta.playerId || "");
    if (!pid || !rpcData || Number(rpcData.Status ?? 0) !== 0) return;
    const roomId = this.playerRoom.get(pid);
    const room = roomId ? this.rooms.get(roomId) : null;
    if (!room) return;
    const me = room.players.get(pid);
    if (!me) return;
    const now = nowTs();

    if (methodLower === "move") {
      const pointId = safeInt(params[0], 1);
      if (pointId < 1 || pointId > 7) return;
      const targetPos = getPointPos(pointId);
      me.TargetPos = targetPos;
      me.Status = 2;
      this._pushToRoom(room, "MoveInfo", {
        PlayerId: pid,
        CurPos: me.CurPos,
        TargetPos: targetPos,
      });
      // Arrive smoothly server-side after short travel
      me.CurPos = targetPos;
      me.CurrentPointId = pointId;
      return;
    }

    if (methodLower === "enter") {
      const pointId = safeInt(params[0], me.CurrentPointId || 2);
      const pt = room.points.get(pointId);
      if (!pt) return;
      // Leave any prior point
      for (const other of room.points.values()) {
        other.A = other.A.filter((id) => id !== pid);
        other.B = other.B.filter((id) => id !== pid);
      }
      me.Status = 1;
      me.CurrentPointId = pointId;
      me.CurPos = getPointPos(pointId);
      me.TargetPos = getPointPos(pointId);
      if (me.TeamName === "A") {
        if (!pt.A.includes(pid)) pt.A.push(pid);
      } else {
        if (!pt.B.includes(pid)) pt.B.push(pid);
      }
      this._pushToRoom(room, "PlayerEnterOrQuite", {
        ResPointId: pointId,
        TeamName: me.TeamName,
        PlayerId: pid,
        IsEnter: true,
      });
      this._pushToSocket(socket, "ResInfo", this._buildResInfoPayload(pt, now));
      return;
    }

    if (methodLower === "quit") {
      const pointId = safeInt(params[0], me.CurrentPointId || 2);
      const pt = room.points.get(pointId);
      if (pt) {
        pt.A = pt.A.filter((id) => id !== pid);
        pt.B = pt.B.filter((id) => id !== pid);
      }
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
      const pointId = safeInt(params[0], me.CurrentPointId || 2);
      const pt = room.points.get(pointId);
      if (!pt) return;
      if (me.CurrentPointId !== pointId) return;
      if (pt.TeamName && pt.TeamName === me.TeamName) return;
      const oppArr = me.TeamName === "A" ? pt.B : pt.A;
      if (Array.isArray(oppArr) && oppArr.length > 0) return;
      pt.ResPointStatus = 1;
      pt.TeamName = me.TeamName;
      pt.OperatePlayerId = pid;
      pt.OccupyEndAt = now + OCCUPY_SECONDS;
      const counts = this._countOccupiedPoints(room);
      this._pushToRoom(room, "ResPointStatus", {
        ResPointId: pointId,
        TeamName: me.TeamName,
        OccupyTeamName: pt.OccupyTeamName || "",
        ResPointStatus: 1,
        PlayerId: pid,
        A: counts.A,
        B: counts.B,
      });
      const sysMsg = { Type: 2, PointId: pointId, PlayerId: pid, PlayerName: me.PlayerName, Status: 1 };
      room.chatLog.push(sysMsg);
      this._pushToRoom(room, "ChatInfo", [sysMsg]);
      return;
    }

    if (methodLower === "fight") {
      const targetId = String(params[0] || "");
      const pointId = safeInt(params[1], me.CurrentPointId || 2);
      const target = room.players.get(targetId);
      // Reject invalid fights: unknown target, self, or same-team target must never award kills.
      if (!target || targetId === pid || (target.TeamName && target.TeamName === me.TeamName)) {
        return;
      }
      const myFap = safeInt(me.FAP ?? me.Fap, 10000);
      const targetFap = safeInt(target.FAP ?? target.Fap, 10000);
      const isWin = myFap >= targetFap;
      if (isWin) me.KillNum += 1;
      else if (target) target.KillNum += 1;
      const loserId = isWin ? targetId : pid;
      const loser = room.players.get(loserId);
      if (loser) {
        for (const pt of room.points.values()) {
          pt.A = pt.A.filter((id) => id !== loserId);
          pt.B = pt.B.filter((id) => id !== loserId);
        }
        loser.Status = 2;
        loser.CurrentPointId = loser.BornPoint;
        loser.CurPos = getPointPos(loser.BornPoint);
        loser.TargetPos = getPointPos(loser.BornPoint);
      }
      this._pushToRoom(room, "FightInfo", {
        attackPlayerId: pid,
        targetPlayerId: targetId,
        isWin,
        attackPlayerKillNum: me.KillNum,
        targetPlayerKillNum: target ? target.KillNum : 0,
      });
      const pt = room.points.get(pointId);
      if (pt && isWin) {
        this._pushToSocket(socket, "ResInfo", this._buildResInfoPayload(pt, now));
      }
      return;
    }

    if (methodLower === "chat") {
      const content = String(params[0] || "").slice(0, 300);
      if (!content) return;
      const msg = { Type: 1, Name: me.PlayerName, Content: content };
      room.chatLog.push(msg);
      if (room.chatLog.length > 40) room.chatLog = room.chatLog.slice(-40);
      this._pushToRoom(room, "ChatInfo", [msg], me.TeamName);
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
      room.players.delete(pid);
      const hasHuman = [...room.players.values()].some((p) => !p.isBot);
      if (!hasHuman) {
        this.rooms.delete(room.id);
        this._stopTickIfIdle();
      }
    }
  }

  _tickRooms() {
    const now = nowTs();
    for (const [roomId, room] of this.rooms.entries()) {
      const dt = Math.max(1, now - room.lastTickAt);
      room.lastTickAt = now;

      // Complete capturing strongholds
      for (const pt of room.points.values()) {
        if (pt.ResPointStatus === 1 && now >= pt.OccupyEndAt) {
          pt.ResPointStatus = 2;
          pt.OccupyTeamName = pt.TeamName || "A";
          const capPlayer = room.players.get(pt.OperatePlayerId);
          if (capPlayer) {
            capPlayer.OccupyResNum += 1;
            capPlayer.Glory += 100;
          }
          const counts = this._countOccupiedPoints(room);
          this._pushToRoom(room, "ResPointStatus", {
            ResPointId: pt.ResPointId,
            TeamName: pt.OccupyTeamName,
            OccupyTeamName: pt.OccupyTeamName,
            ResPointStatus: 2,
            PlayerId: pt.OperatePlayerId || "",
            A: counts.A,
            B: counts.B,
          });
          const sysMsg = {
            Type: 2,
            PointId: pt.ResPointId,
            PlayerId: pt.OperatePlayerId || "",
            PlayerName: capPlayer ? capPlayer.PlayerName : "Chiến Binh",
            Status: 2,
          };
          room.chatLog.push(sysMsg);
          this._pushToRoom(room, "ChatInfo", [sysMsg]);
        }
      }

      const counts = this._countOccupiedPoints(room);
      room.outputA += (OUTPUT_PER_SEC[Math.min(5, counts.A)] || 0) * dt;
      room.outputB += (OUTPUT_PER_SEC[Math.min(5, counts.B)] || 0) * dt;

      this._pushToRoom(room, "ResourceOutputInfo", {
        A: Math.floor(room.outputA),
        B: Math.floor(room.outputB),
      });

      const elapsed = now - room.startedAt;
      const hasConnectedHuman = [...room.players.values()].some(
        (p) => !p.isBot && this.playerSockets.has(String(p.PlayerId)),
      );
      if (room.outputA >= VICTORY_SCORE || room.outputB >= VICTORY_SCORE || elapsed >= MATCH_DURATION_SEC || (!hasConnectedHuman && elapsed > 120)) {
        const teamAList = [];
        const teamBList = [];
        for (const p of room.players.values()) {
          const item = {
            Name: p.PlayerName,
            ServerName: p.ServerName,
            Lv: p.Lv,
            KillNum: p.KillNum,
            OccupyResNum: p.OccupyResNum,
            Glory: p.Glory + (p.TeamName === (room.outputA >= room.outputB ? "A" : "B") ? 150 : 75),
          };
          if (p.TeamName === "A") teamAList.push(item);
          else teamBList.push(item);
        }
        this._pushToRoom(room, "BattleResult", {
          ResourceOutputA: Math.floor(room.outputA),
          ResourceOutputB: Math.floor(room.outputB),
          A: teamAList,
          B: teamBList,
        });
        // Reset human players back to idle state (State = 0)
        const conn = this.db.getConnection();
        try {
          for (const p of room.players.values()) {
            if (p.isBot) continue;
            this.playerRoom.delete(String(p.PlayerId));
            const st = load_feature_state(conn, p.PlayerId, "v600_goddomain", () => ({}));
            st.State = 0;
            save_feature_state(conn, p.PlayerId, "v600_goddomain", st);
          }
        } finally {
          conn.close();
        }
        this.rooms.delete(roomId);
      }
    }
    this._stopTickIfIdle();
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
  }
}
