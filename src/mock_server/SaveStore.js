const STORAGE_KEY = "inuyasha_web_save_v1";

function isValidSaveState(state) {
  return Boolean(
    state &&
      typeof state === "object" &&
      !Array.isArray(state) &&
      state.player &&
      typeof state.player === "object" &&
      typeof state.player.roleId === "number" &&
      typeof state.player.name === "string" &&
      typeof state.player.level === "number" &&
      Array.isArray(state.heroes) &&
      Array.isArray(state.lineup) &&
      Array.isArray(state.bag)
  );
}

/**
 * Chuyển dữ liệu save cũ sang cấu trúc mở rộng.
 * Không tạo thêm tướng hoặc vật phẩm cho tài khoản đã tồn tại.
 */
function migrateSaveState(state) {
  const lineup = Array.from({ length: 6 }, (_, index) => {
    const slot = state.lineup[index];
    if (slot && typeof slot === "object") {
      return slot.heroId ?? null;
    }
    return slot ?? null;
  });

  const heroes = state.heroes.map((hero) => ({
    ...hero,
    stars: hero.stars ?? hero.star ?? 1,
    star: hero.star ?? hero.stars ?? 1,
    exp: hero.exp ?? 0,
    skelPath: hero.skelPath ?? null,
    atlasPath: hero.atlasPath ?? null,
    equips: {
      weapon: null,
      armor: null,
      helmet: null,
      accessory: null,
      ...(hero.equips || {}),
    },
  }));

  const bag = state.bag.map((item) => {
    if (item.type === "exp_pill") {
      return {
        ...item,
        type: "consume",
        icon: item.icon ?? null,
        desc: item.desc ?? "",
        effect: item.effect ?? {
          type: "hero_exp",
          value: item.expValue ?? 0,
        },
      };
    }

    if (item.type === "gift_box") {
      return {
        ...item,
        type: "consume",
        icon: item.icon ?? null,
        desc: item.desc ?? "",
        effect: item.effect ?? { type: "gift_box" },
      };
    }

    return item;
  });

  return {
    ...state,
    heroes,
    lineup,
    bag,
    instance: {
      currentChapterId: 1,
      unlockedNodeId: 101,
      completedNodes: {},
      ...(state.instance || {}),
    },
    recruit: {
      pityCount: 0,
      history: [],
      ...(state.recruit || {}),
    },
  };
}

const SaveStore = {
  STORAGE_KEY,

  load() {
    if (typeof localStorage === "undefined") {
      return null;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }

      const parsed = JSON.parse(raw);
      return isValidSaveState(parsed) ? migrateSaveState(parsed) : null;
    } catch (err) {
      console.error("[SaveStore] Không thể đọc dữ liệu save:", err);
      return null;
    }
  },

  save(state) {
    if (!isValidSaveState(state)) {
      throw new Error("[SaveStore] Cấu trúc trạng thái save không hợp lệ.");
    }

    if (typeof localStorage === "undefined") {
      return false;
    }

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(migrateSaveState(state))
      );
      return true;
    } catch (err) {
      console.error("[SaveStore] Không thể lưu vào localStorage:", err);
      return false;
    }
  },

  reset() {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
    }
  },

  exportJSON() {
    const state = this.load();
    if (!state) {
      return null;
    }

    const jsonString = JSON.stringify(state, null, 2);

    if (
      typeof document !== "undefined" &&
      typeof Blob !== "undefined" &&
      typeof URL !== "undefined"
    ) {
      const blob = new Blob([jsonString], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `inuyasha_save_${Date.now()}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    }

    return jsonString;
  },

  importJSON(jsonString) {
    if (typeof jsonString !== "string" || !jsonString.trim()) {
      throw new Error("[SaveStore] Chuỗi JSON đầu vào trống hoặc không hợp lệ.");
    }

    let parsed;
    try {
      parsed = JSON.parse(jsonString);
    } catch (err) {
      throw new Error(`[SaveStore] JSON sai cú pháp: ${err.message}`);
    }

    if (!isValidSaveState(parsed)) {
      throw new Error(
        "[SaveStore] Dữ liệu JSON không đúng cấu trúc save của InuYasha_Web."
      );
    }

    const migrated = migrateSaveState(parsed);
    if (!this.save(migrated)) {
      throw new Error("[SaveStore] Không thể lưu dữ liệu đã nhập.");
    }
    return migrated;
  },
};

export { SaveStore, isValidSaveState, migrateSaveState };
export default SaveStore;
