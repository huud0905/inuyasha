import SaveStore from "./SaveStore.js";

const MAX_HERO_LEVEL = 80;

const STARTER_HERO_TEMPLATES = [
  {
    id: 1,
    modelId: 10001,
    spineKey: "hero_quanyecha",
    skelPath: "spine/hero_quanyecha/hero_quanyecha.skel",
    atlasPath: "spine/hero_quanyecha/hero_quanyecha.atlas",
    name: "Inuyasha",
    quality: "Đỏ",
    qualityTier: "UR",
    level: 1,
    star: 1,
    baseAtk: 420,
    baseDef: 210,
    baseHp: 2600,
    baseSpeed: 118,
    growth: { atk: 42, def: 21, hp: 260, speed: 2 },
    basePower: 5150,
    skills: [
      { id: 100011, name: "Tán Hồn Thiết Trảo", type: "normal", multiplier: 1.0 },
      { id: 100012, name: "Phong Chi Thương", type: "rage", multiplier: 2.15 },
      { id: 100013, name: "Bộc Lưu Phá", type: "passive", multiplier: 1.35 },
    ],
  },
  {
    id: 2,
    modelId: 10002,
    spineKey: "hero_rigemoluo",
    skelPath: "spine/hero_rigemoluo/hero_rigemoluo.skel",
    atlasPath: "spine/hero_rigemoluo/hero_rigemoluo.atlas",
    name: "Higurashi Kagome",
    quality: "Cam",
    qualityTier: "SSR",
    level: 1,
    star: 1,
    baseAtk: 360,
    baseDef: 185,
    baseHp: 2250,
    baseSpeed: 112,
    growth: { atk: 36, def: 18, hp: 220, speed: 2 },
    basePower: 4300,
    skills: [
      { id: 100021, name: "Linh Tiễn", type: "normal", multiplier: 1.0 },
      { id: 100022, name: "Phá Ma Chi Tiễn", type: "rage", multiplier: 1.9 },
      { id: 100023, name: "Thanh Tẩy Ngọc Tứ Hồn", type: "passive", multiplier: 1.25 },
    ],
  },
  {
    id: 3,
    modelId: 10003,
    spineKey: "hero_qibao",
    skelPath: "spine/hero_qibao/hero_qibao.skel",
    atlasPath: "spine/hero_qibao/hero_qibao.atlas",
    name: "Shippo",
    quality: "Tím",
    qualityTier: "SR",
    level: 1,
    star: 1,
    baseAtk: 280,
    baseDef: 160,
    baseHp: 1900,
    baseSpeed: 108,
    growth: { atk: 28, def: 15, hp: 185, speed: 1 },
    basePower: 3400,
    skills: [
      { id: 100031, name: "Hồ Hỏa", type: "normal", multiplier: 1.0 },
      { id: 100032, name: "Biến Hình Con Quay", type: "rage", multiplier: 1.75 },
      { id: 100033, name: "Ảo Ảnh Yêu Thuật", type: "passive", multiplier: 1.15 },
    ],
  },
];

const CHAPTERS_CONFIG = [
  {
    chapterId: 1,
    name: "Chương 1: Cuộc Gặp Gỡ Định Mệnh",
    nodes: [
      { nodeId: 101, name: "Ải 1-1: Thần Mộc Thôn", recommendedPower: 4000, staminaCost: 5 },
      { nodeId: 102, name: "Ải 1-2: Rừng Sâu U Ám", recommendedPower: 5500, staminaCost: 5 },
      { nodeId: 103, name: "Ải 1-3: Đền Thờ Yêu Quái", recommendedPower: 7000, staminaCost: 5 },
      { nodeId: 104, name: "Boss 1-4: Yêu Quái Rết", recommendedPower: 9000, staminaCost: 5 },
    ],
  },
  {
    chapterId: 2,
    name: "Chương 2: Sưu Tầm Mảnh Vỡ",
    nodes: [
      { nodeId: 201, name: "Ải 2-1: Hẻm Núi Gió", recommendedPower: 11000, staminaCost: 5 },
      { nodeId: 202, name: "Ải 2-2: Hang Động Nhện", recommendedPower: 13500, staminaCost: 5 },
      { nodeId: 203, name: "Ải 2-3: Rừng Trúc Xanh", recommendedPower: 16000, staminaCost: 5 },
      { nodeId: 204, name: "Boss 2-4: Yura Tóc Đỏ", recommendedPower: 19000, staminaCost: 5 },
    ],
  },
  {
    chapterId: 3,
    name: "Chương 3: Bóng Ma Sesshomaru",
    nodes: [
      { nodeId: 301, name: "Ải 3-1: Biên Giới Phía Bắc", recommendedPower: 22000, staminaCost: 5 },
      { nodeId: 302, name: "Ải 3-2: Lâu Đài Đổ Nát", recommendedPower: 25500, staminaCost: 5 },
      { nodeId: 303, name: "Ải 3-3: Hồ Nước Thiêng", recommendedPower: 29000, staminaCost: 5 },
      { nodeId: 304, name: "Boss 3-4: Sesshomaru", recommendedPower: 34000, staminaCost: 5 },
    ],
  },
];

function computeHeroStats(hero) {
  const lvOffset = Math.max(0, (hero.level || 1) - 1);
  const starMultiplier = 1 + Math.max(0, (hero.star || 1) - 1) * 0.15;
  const growth = hero.growth || { atk: 30, def: 15, hp: 200, speed: 1 };

  let equipAtk = 0;
  let equipDef = 0;
  let equipHp = 0;
  let equipPower = 0;

  if (hero.equips) {
    Object.values(hero.equips).forEach((eq) => {
      if (eq && eq.stats) {
        equipAtk += eq.stats.atk || 0;
        equipDef += eq.stats.def || 0;
        equipHp += eq.stats.hp || 0;
        equipPower += eq.stats.power || 0;
      }
    });
  }

  const baseAtkVal = Math.round((hero.baseAtk + lvOffset * growth.atk) * starMultiplier);
  const baseDefVal = Math.round((hero.baseDef + lvOffset * growth.def) * starMultiplier);
  const baseHpVal = Math.round((hero.baseHp + lvOffset * growth.hp) * starMultiplier);
  const speed = Math.round(hero.baseSpeed + lvOffset * growth.speed);
  const basePowerVal = Math.round((hero.basePower + lvOffset * 320) * starMultiplier);

  const atk = baseAtkVal + equipAtk;
  const def = baseDefVal + equipDef;
  const hp = baseHpVal + equipHp;
  const power = basePowerVal + equipPower;

  return {
    ...hero,
    atk,
    def,
    hp,
    speed,
    power,
  };
}

function calculateTeamPower(heroes, lineup) {
  const deployedIds = new Set(
    (lineup || [])
      .map((slot) => (typeof slot === "object" && slot !== null ? slot.heroId : slot))
      .filter((id) => typeof id === "number")
  );

  const source = deployedIds.size > 0
    ? heroes.filter((h) => deployedIds.has(h.id))
    : heroes;

  return source.reduce((sum, h) => sum + (h.power || 0), 0);
}

function generateRandomPlayerName() {
  const suffix = Math.floor(100 + Math.random() * 900);
  return `Yêu Sĩ ${suffix}`;
}

function buildStarterState({ name, heroModelId = 10001, gender = 1, account = "guest", serverId = 1 } = {}) {
  const roleName = typeof name === "string" && name.trim() ? name.trim() : generateRandomPlayerName();
  const heroes = STARTER_HERO_TEMPLATES.map((tpl) => computeHeroStats({
    ...tpl,
    skelPath: tpl.skelPath || `spine/${tpl.spineKey}/${tpl.spineKey}.skel`,
    atlasPath: tpl.atlasPath || `spine/${tpl.spineKey}/${tpl.spineKey}.atlas`,
    equips: { weapon: null, armor: null, helmet: null, accessory: null },
  }));

  const lineup = [1, null, null, 2, 3, null];

  const bag = [
    {
      itemId: 16050001,
      name: "Đan Kinh Nghiệm (Sơ)",
      type: "consume",
      subType: "exp_pill",
      count: 50,
      icon: null,
      desc: "Dùng tăng kinh nghiệm cho tướng",
      effect: { type: "hero_exp", value: 500 },
    },
    {
      itemId: 16050002,
      name: "Đan Kinh Nghiệm (Trung)",
      type: "consume",
      subType: "exp_pill",
      count: 15,
      icon: null,
      desc: "Dùng tăng nhiều kinh nghiệm cho tướng",
      effect: { type: "hero_exp", value: 2000 },
    },
    {
      itemId: 16050003,
      name: "Hộp Quà Tân Thủ",
      type: "consume",
      subType: "gift_box",
      count: 2,
      icon: null,
      desc: "Mở ra nhận bạc và ngọc",
      effect: { type: "gift_box" },
    },
    {
      itemId: 16050004,
      name: "Đan Thể Lực",
      type: "consume",
      subType: "stamina_pill",
      count: 5,
      icon: null,
      desc: "Hồi phục 50 thể lực",
      effect: { type: "stamina", value: 50 },
    },
    {
      itemId: 16050005,
      name: "Vé Chiêu Mộ",
      type: "consume",
      subType: "ticket",
      count: 10,
      icon: null,
      desc: "Dùng để chiêu mộ tướng cao cấp",
      effect: { type: "recruit_ticket" },
    },
    {
      itemId: 17010001,
      name: "Thiết Toái Nha (Sơ)",
      type: "equip",
      slot: "weapon",
      count: 1,
      stats: { atk: 120, def: 0, hp: 0, power: 350 },
      icon: null,
      desc: "Vũ khí cơ bản của bán yêu",
    },
  ];

  const power = calculateTeamPower(heroes, lineup);

  return {
    account,
    serverId,
    player: {
      roleId: 100001,
      name: roleName,
      gender,
      heroModelId,
      level: 1,
      exp: 0,
      vip: 1,
      coin: 200000,
      gold: 1500,
      stamina: 120,
      maxStamina: 120,
      power,
      createdAt: Date.now(),
      lastLoginTime: Date.now(),
    },
    heroes,
    lineup,
    bag,
    instance: {
      currentChapterId: 1,
      unlockedNodeId: 101,
      completedNodes: {},
    },
    recruit: {
      pityCount: 0,
      history: [],
    },
  };
}

function getLevelUpgradeCost(currentLevel, addLevels) {
  let total = 0;
  for (let i = 0; i < addLevels; i += 1) {
    const lv = currentLevel + i;
    total += 500 + lv * 250;
  }
  return total;
}

class LocalMockServer {
  constructor(options = {}) {
    this._seq = 0;
    this._latencyMs = typeof options.latencyMs === "number" ? options.latencyMs : 20;
    this._heroConfigCache = null;
  }

  _delay() {
    if (this._latencyMs <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => setTimeout(resolve, this._latencyMs));
  }

  _response(code, cmd, data, msg, seq) {
    return {
      code,
      cmd,
      data: data ?? {},
      msg: msg || (code === 0 ? "ok" : "error"),
      seq,
    };
  }

  async send(cmdOrPacket, data = {}, seq) {
    let cmd = cmdOrPacket;
    let payload = data;
    let reqSeq = seq;

    if (typeof cmdOrPacket === "object" && cmdOrPacket !== null) {
      cmd = cmdOrPacket.cmd;
      payload = cmdOrPacket.data || {};
      reqSeq = cmdOrPacket.seq;
    }

    if (typeof reqSeq !== "number") {
      this._seq += 1;
      reqSeq = this._seq;
    }

    await this._delay();

    try {
      switch (cmd) {
        case "Player.Login":
          return this._handlePlayerLogin(cmd, payload, reqSeq);
        case "Player.CreateRole":
          return this._handlePlayerCreateRole(cmd, payload, reqSeq);
        case "Player.GetInitData":
          return this._handlePlayerGetInitData(cmd, reqSeq);
        case "Hero.GetList":
          return this._handleHeroGetList(cmd, reqSeq);
        case "Hero.UpgradeLevel":
          return this._handleHeroUpgradeLevel(cmd, payload, reqSeq);
        case "Hero.GetConfigList":
          return await this._handleHeroGetConfigList(cmd, reqSeq);
        case "Formation.Get":
          return this._handleFormationGet(cmd, reqSeq);
        case "Formation.Save":
          return this._handleFormationSave(cmd, payload, reqSeq);
        case "Instance.GetChapters":
          return this._handleInstanceGetChapters(cmd, reqSeq);
        case "Instance.StartBattle":
          return this._handleInstanceStartBattle(cmd, payload, reqSeq);
        case "Instance.ClaimReward":
          return this._handleInstanceClaimReward(cmd, payload, reqSeq);
        case "Bag.GetList":
          return this._handleBagGetList(cmd, reqSeq);
        case "Bag.UseItem":
          return this._handleBagUseItem(cmd, payload, reqSeq);
        case "Equipment.Equip":
          return this._handleEquipmentEquip(cmd, payload, reqSeq);
        case "Equipment.Unequip":
          return this._handleEquipmentUnequip(cmd, payload, reqSeq);
        case "Recruit.Summon":
          return await this._handleRecruitSummon(cmd, payload, reqSeq);
        default:
          return this._response(404, cmd, {}, `Unknown command: ${cmd}`, reqSeq);
      }
    } catch (err) {
      return this._response(500, cmd, {}, err.message || "Internal mock server error", reqSeq);
    }
  }

  _handlePlayerLogin(cmd, payload, seq) {
    const account = payload.account || "guest";
    const serverId = typeof payload.serverId === "number" ? payload.serverId : 1;
    let state = SaveStore.load();

    if (!state || !state.player) {
      state = buildStarterState({ account, serverId });
      SaveStore.save(state);
    }

    state.account = account;
    state.serverId = serverId;
    state.player.lastLoginTime = Date.now();
    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        isNew: false,
        account: state.account,
        serverId: state.serverId,
        player: state.player,
        serverTime: Date.now(),
      },
      "ok",
      seq
    );
  }

  _handlePlayerCreateRole(cmd, payload, seq) {
    const state = buildStarterState({
      name: payload.name,
      heroModelId: typeof payload.heroModelId === "number" ? payload.heroModelId : 10001,
      gender: typeof payload.gender === "number" ? payload.gender : 1,
    });

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        player: state.player,
        heroes: state.heroes,
        lineup: state.lineup,
        bag: state.bag,
      },
      "ok",
      seq
    );
  }

  _handlePlayerGetInitData(cmd, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    return this._response(
      0,
      cmd,
      {
        player: state.player,
        heroes: state.heroes,
        lineup: state.lineup,
        bag: state.bag,
        instance: state.instance,
        serverTime: Date.now(),
      },
      "ok",
      seq
    );
  }

  _handleHeroGetList(cmd, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    return this._response(0, cmd, { heroes: state.heroes }, "ok", seq);
  }

  _handleHeroUpgradeLevel(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const heroId = Number(payload.heroId);
    const addLevels = Number(payload.addLevels || 1);

    if (!Number.isInteger(heroId) || !Number.isInteger(addLevels) || addLevels <= 0) {
      return this._response(400, cmd, {}, "Invalid heroId or addLevels", seq);
    }

    const heroIndex = state.heroes.findIndex((h) => h.id === heroId);
    if (heroIndex === -1) {
      return this._response(404, cmd, {}, `Hero ${heroId} not found`, seq);
    }

    const hero = state.heroes[heroIndex];
    if (hero.level >= MAX_HERO_LEVEL) {
      return this._response(202, cmd, {}, "Hero has reached max level", seq);
    }

    const actualAdd = Math.min(addLevels, MAX_HERO_LEVEL - hero.level);
    const coinCost = getLevelUpgradeCost(hero.level, actualAdd);

    if (state.player.coin < coinCost) {
      return this._response(
        201,
        cmd,
        { requiredCoin: coinCost, currentCoin: state.player.coin },
        "Insufficient coin",
        seq
      );
    }

    state.player.coin -= coinCost;
    const upgradedHero = computeHeroStats({
      ...hero,
      level: hero.level + actualAdd,
    });
    state.heroes[heroIndex] = upgradedHero;
    state.player.power = calculateTeamPower(state.heroes, state.lineup);

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        hero: upgradedHero,
        coinCost,
        player: state.player,
      },
      "ok",
      seq
    );
  }

  async _handleHeroGetConfigList(cmd, seq) {
    if (this._heroConfigCache) {
      return this._response(0, cmd, { list: this._heroConfigCache }, "ok", seq);
    }

    if (typeof fetch !== "function") {
      return this._response(0, cmd, { list: STARTER_HERO_TEMPLATES }, "ok", seq);
    }

    try {
      const res = await fetch("src/data/Config/HeroModel.json");
      if (res.ok) {
        const rawJson = await res.json();
        const list = Array.isArray(rawJson)
          ? rawJson
          : Array.isArray(rawJson.items)
            ? rawJson.items
            : Object.values(rawJson);
        this._heroConfigCache = list;
        return this._response(0, cmd, { list, total: list.length }, "ok", seq);
      }
    } catch {
      // fallback
    }

    return this._response(0, cmd, { list: STARTER_HERO_TEMPLATES }, "ok", seq);
  }

  _handleFormationGet(cmd, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const totalPower = calculateTeamPower(state.heroes, state.lineup);
    state.player.power = totalPower;
    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        lineup: state.lineup,
        heroes: state.heroes,
        totalPower,
      },
      "ok",
      seq
    );
  }

  _handleFormationSave(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const lineup = Array.isArray(payload.lineup) ? payload.lineup.slice(0, 6) : state.lineup;
    while (lineup.length < 6) {
      lineup.push(null);
    }

    state.lineup = lineup;
    const totalPower = calculateTeamPower(state.heroes, state.lineup);
    state.player.power = totalPower;

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        lineup: state.lineup,
        totalPower,
      },
      "ok",
      seq
    );
  }

  _handleInstanceGetChapters(cmd, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const chapters = CHAPTERS_CONFIG.map((chap) => ({
      ...chap,
      nodes: chap.nodes.map((node) => ({
        ...node,
        completed: Boolean(state.instance.completedNodes[node.nodeId]),
        stars: state.instance.completedNodes[node.nodeId]?.stars || 0,
        unlocked: node.nodeId <= (state.instance.unlockedNodeId || 101),
      })),
    }));

    return this._response(
      0,
      cmd,
      {
        chapters,
        unlockedNodeId: state.instance.unlockedNodeId || 101,
      },
      "ok",
      seq
    );
  }

  _handleInstanceStartBattle(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const nodeId = Number(payload.nodeId || 101);
    if (state.player.stamina < 5) {
      return this._response(201, cmd, {}, "Thể lực không đủ (cần ít nhất 5)", seq);
    }

    state.player.stamina = Math.max(0, state.player.stamina - 5);
    SaveStore.save(state);

    const deployedHeroIds = new Set(
      state.lineup.map((id) => (typeof id === "object" && id !== null ? id.heroId : id)).filter(Boolean)
    );

    const playerTeam = state.heroes
      .filter((h) => deployedHeroIds.has(h.id))
      .map((h) => ({
        id: h.id,
        name: h.name,
        hp: h.hp,
        maxHp: h.hp,
        atk: h.atk,
        def: h.def,
        speed: h.speed,
        skelPath: h.skelPath,
        atlasPath: h.atlasPath,
      }));

    const enemyTeam = [
      {
        id: 9001,
        name: `Yêu Quái Ải ${nodeId}`,
        hp: 3000 + (nodeId % 100) * 1000,
        maxHp: 3000 + (nodeId % 100) * 1000,
        atk: 300 + (nodeId % 100) * 80,
        def: 100 + (nodeId % 100) * 20,
        speed: 100,
        skelPath: "spine/hero_qibao/hero_qibao.skel",
        atlasPath: "spine/hero_qibao/hero_qibao.atlas",
      },
    ];

    return this._response(
      0,
      cmd,
      {
        nodeId,
        playerTeam,
        enemyTeam,
      },
      "ok",
      seq
    );
  }

  _handleInstanceClaimReward(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const nodeId = Number(payload.nodeId || 101);
    const isWin = Boolean(payload.isWin);
    const stars = Number(payload.stars || 3);

    if (!isWin) {
      SaveStore.save(state);
      return this._response(0, cmd, { rewards: { coin: 0, exp: 0, items: [] } }, "Thất bại không có phần thưởng", seq);
    }

    const coinReward = 15000;
    const expReward = 50;

    state.player.coin += coinReward;
    state.player.exp += expReward;

    state.instance.completedNodes[nodeId] = { stars: Math.max(1, Math.min(3, stars)) };
    state.instance.unlockedNodeId = Math.max(state.instance.unlockedNodeId || 101, nodeId + 1);

    state.heroes.forEach((h) => {
      h.exp = (h.exp || 0) + 100;
    });

    const rewardItems = [
      { itemId: 16050001, name: "Đan Kinh Nghiệm (Sơ)", type: "consume", subType: "exp_pill", count: 2 },
    ];

    rewardItems.forEach((ri) => {
      const existing = state.bag.find((b) => b.itemId === ri.itemId);
      if (existing) {
        existing.count += ri.count;
      } else {
        state.bag.push({ ...ri });
      }
    });

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        rewards: {
          coin: coinReward,
          exp: expReward,
          items: rewardItems,
        },
        player: state.player,
        instance: state.instance,
      },
      "ok",
      seq
    );
  }

  _handleBagGetList(cmd, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const items = state.bag.filter((x) => x.type === "consume");
    const equips = state.bag.filter((x) => x.type === "equip");

    return this._response(
      0,
      cmd,
      {
        items,
        equips,
      },
      "ok",
      seq
    );
  }

  _handleBagUseItem(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const itemId = Number(payload.itemId);
    const count = Number(payload.count || 1);

    const bagItem = state.bag.find((b) => b.itemId === itemId);
    if (!bagItem || bagItem.count < count) {
      return this._response(400, cmd, {}, "Vật phẩm không đủ trong túi", seq);
    }

    bagItem.count -= count;
    if (bagItem.count <= 0) {
      state.bag = state.bag.filter((b) => b.itemId !== itemId);
    }

    const effect = bagItem.effect || {};
    let msg = "Sử dụng thành công";

    if (effect.type === "stamina" || bagItem.subType === "stamina_pill") {
      const addVal = (effect.value || 50) * count;
      state.player.stamina = Math.min(state.player.maxStamina, state.player.stamina + addVal);
      msg = `Hồi phục ${addVal} thể lực`;
    } else if (effect.type === "hero_exp" || bagItem.subType === "exp_pill") {
      const heroId = Number(payload.heroId || state.heroes[0]?.id);
      const hero = state.heroes.find((h) => h.id === heroId);
      if (hero) {
        const addExp = (effect.value || 500) * count;
        hero.exp = (hero.exp || 0) + addExp;
        msg = `Tướng ${hero.name} nhận ${addExp} EXP`;
      }
    } else if (effect.type === "gift_box" || bagItem.subType === "gift_box") {
      state.player.coin += 50000 * count;
      state.player.gold += 200 * count;
      msg = `Nhận ${50000 * count} Bạc và ${200 * count} KNB`;
    }

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        player: state.player,
        heroes: state.heroes,
        bag: state.bag,
        msg,
      },
      "ok",
      seq
    );
  }

  _handleEquipmentEquip(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const heroId = Number(payload.heroId);
    const equipId = Number(payload.equipId);

    const heroIndex = state.heroes.findIndex((h) => h.id === heroId);
    if (heroIndex === -1) {
      return this._response(404, cmd, {}, "Không tìm thấy tướng", seq);
    }

    const equipIndex = state.bag.findIndex((b) => b.itemId === equipId && b.type === "equip");
    if (equipIndex === -1) {
      return this._response(404, cmd, {}, "Không tìm thấy trang bị trong túi", seq);
    }

    const equip = state.bag[equipIndex];
    const slot = equip.slot || "weapon";

    const hero = state.heroes[heroIndex];
    const oldEquip = hero.equips[slot];

    if (oldEquip) {
      state.bag.push(oldEquip);
    }

    hero.equips[slot] = equip;
    state.bag.splice(equipIndex, 1);

    const updatedHero = computeHeroStats(hero);
    state.heroes[heroIndex] = updatedHero;
    state.player.power = calculateTeamPower(state.heroes, state.lineup);

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        hero: updatedHero,
        player: state.player,
      },
      "ok",
      seq
    );
  }

  _handleEquipmentUnequip(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const heroId = Number(payload.heroId);
    const slot = payload.slot;

    const heroIndex = state.heroes.findIndex((h) => h.id === heroId);
    if (heroIndex === -1) {
      return this._response(404, cmd, {}, "Không tìm thấy tướng", seq);
    }

    const hero = state.heroes[heroIndex];
    const equip = hero.equips[slot];

    if (!equip) {
      return this._response(400, cmd, {}, "Ô trang bị đang trống", seq);
    }

    hero.equips[slot] = null;
    state.bag.push(equip);

    const updatedHero = computeHeroStats(hero);
    state.heroes[heroIndex] = updatedHero;
    state.player.power = calculateTeamPower(state.heroes, state.lineup);

    SaveStore.save(state);

    return this._response(
      0,
      cmd,
      {
        hero: updatedHero,
        player: state.player,
      },
      "ok",
      seq
    );
  }

  async _handleRecruitSummon(cmd, payload, seq) {
    const state = SaveStore.load();
    if (!state) {
      return this._response(101, cmd, {}, "No saved role found", seq);
    }

    const count = Number(payload.count || 1);
    const costType = payload.costType || "gold";

    const goldCost = count === 10 ? 1800 : 200;

    if (costType === "gold") {
      if (state.player.gold < goldCost) {
        return this._response(201, cmd, {}, "Không đủ Kim Nguyên Bảo", seq);
      }
      state.player.gold -= goldCost;
    } else {
      const ticketItem = state.bag.find((b) => b.subType === "ticket" || b.itemId === 16050005);
      if (!ticketItem || ticketItem.count < count) {
        return this._response(201, cmd, {}, "Không đủ Vé Chiêu Mộ", seq);
      }
      ticketItem.count -= count;
      if (ticketItem.count <= 0) {
        state.bag = state.bag.filter((b) => b !== ticketItem);
      }
    }

    const pool = [
      { modelId: 10001, name: "Inuyasha", quality: "Đỏ", qualityTier: "UR", baseAtk: 420, baseDef: 210, baseHp: 2600, baseSpeed: 118, basePower: 5150, spineKey: "hero_quanyecha" },
      { modelId: 10002, name: "Higurashi Kagome", quality: "Cam", qualityTier: "SSR", baseAtk: 360, baseDef: 185, baseHp: 2250, baseSpeed: 112, basePower: 4300, spineKey: "hero_rigemoluo" },
      { modelId: 10003, name: "Shippo", quality: "Tím", qualityTier: "SR", baseAtk: 280, baseDef: 160, baseHp: 1900, baseSpeed: 108, basePower: 3400, spineKey: "hero_qibao" },
      { modelId: 10004, name: "Sesshomaru", quality: "Đỏ", qualityTier: "UR", baseAtk: 460, baseDef: 230, baseHp: 2900, baseSpeed: 122, basePower: 5800, spineKey: "hero_quanyecha" },
      { modelId: 10005, name: "Kikyo", quality: "Cam", qualityTier: "SSR", baseAtk: 380, baseDef: 190, baseHp: 2400, baseSpeed: 115, basePower: 4600, spineKey: "hero_rigemoluo" },
      { modelId: 10006, name: "Miroku", quality: "Tím", qualityTier: "SR", baseAtk: 290, baseDef: 150, baseHp: 2000, baseSpeed: 105, basePower: 3500, spineKey: "hero_qibao" },
    ];

    const results = [];
    for (let i = 0; i < count; i += 1) {
      const rand = Math.random() * 100;
      let tierPool = pool.filter((p) => p.qualityTier === "SR");
      if (rand < 10) {
        tierPool = pool.filter((p) => p.qualityTier === "UR");
      } else if (rand < 45) {
        tierPool = pool.filter((p) => p.qualityTier === "SSR");
      }

      const template = tierPool[Math.floor(Math.random() * tierPool.length)] || pool[0];
      const existingHero = state.heroes.find((h) => h.modelId === template.modelId);

      if (existingHero) {
        const shardBagId = 20000 + template.modelId;
        const shard = state.bag.find((b) => b.itemId === shardBagId);
        if (shard) {
          shard.count += 10;
        } else {
          state.bag.push({
            itemId: shardBagId,
            name: `Mảnh ${template.name}`,
            type: "consume",
            subType: "shard",
            count: 10,
            icon: null,
            desc: `Dùng để nâng sao ${template.name}`,
          });
        }
        results.push({ type: "shard", name: template.name, count: 10, template });
      } else {
        const newHeroId = state.heroes.length > 0 ? Math.max(...state.heroes.map((h) => h.id)) + 1 : 1;
        const newHero = computeHeroStats({
          id: newHeroId,
          modelId: template.modelId,
          name: template.name,
          quality: template.quality,
          qualityTier: template.qualityTier,
          level: 1,
          star: 1,
          baseAtk: template.baseAtk,
          baseDef: template.baseDef,
          baseHp: template.baseHp,
          baseSpeed: template.baseSpeed,
          basePower: template.basePower,
          skelPath: `spine/${template.spineKey}/${template.spineKey}.skel`,
          atlasPath: `spine/${template.spineKey}/${template.spineKey}.atlas`,
          growth: { atk: 35, def: 18, hp: 220, speed: 2 },
          equips: { weapon: null, armor: null, helmet: null, accessory: null },
          skills: [],
        });
        state.heroes.push(newHero);
        results.push({ type: "hero", hero: newHero });
      }
    }

    state.player.power = calculateTeamPower(state.heroes, state.lineup);
    SaveStore.save(state);

    const ticketItem = state.bag.find((b) => b.subType === "ticket" || b.itemId === 16050005);
    const updatedTickets = ticketItem ? ticketItem.count : 0;

    return this._response(
      0,
      cmd,
      {
        results,
        updatedGold: state.player.gold,
        updatedTickets,
        player: state.player,
      },
      "ok",
      seq
    );
  }

  resetData(overrides = {}) {
    SaveStore.reset();
    const sampleState = buildStarterState({
      name: "InuYasha",
      heroModelId: 10001,
      gender: 1,
      ...overrides,
    });
    SaveStore.save(sampleState);
    return sampleState;
  }
}

const MockServer = new LocalMockServer();

export { MockServer, LocalMockServer };
export default MockServer;
