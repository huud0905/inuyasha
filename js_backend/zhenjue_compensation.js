// Bù một lần cho người chơi đã Chuyển Hóa Yêu Hồn khi máy chủ còn trả món ẩn 15060001.
// Mức cho mỗi con không còn trong sổ cái (trước 14/12/2026) = UNKNOWN_UNIT_TOKENS Lệnh Yêu Hồn.
import { load_feature_state } from "./rpc_common.js";
import { zhenjueInvestment } from "./rpc_v600_features.js";
import { sendRewardMail } from "./admin_engine.js";
import { loadCfg } from "./runtime_env.js";

export const UNKNOWN_UNIT_TOKENS = 50;

export function compensateLostZhenjue(conn, playerId) {
  try {
    const junkRows = conn.execute(
      "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = 15060001 AND num > 0",
      [playerId]
    ).fetchall();

    let junk = 0;
    for (const row of junkRows) {
      junk += Number(row.num ?? row[0] ?? 0);
    }
    if (junk <= 0) {
      return null;
    }

    const featureRows = conn.execute(
      "SELECT feature FROM player_feature_state WHERE player_id = ? AND feature LIKE 'rl\\_%' ESCAPE '\\'",
      [playerId]
    ).fetchall();

    const txMap = new Map();

    for (const fRow of featureRows) {
      const feature = fRow.feature ?? fRow[0];
      const state = load_feature_state(conn, playerId, feature, () => ({ list: [] }));
      const list = state?.list;
      if (!Array.isArray(list)) continue;

      for (const entry of list) {
        const s = String(entry.s || "").toLowerCase();
        if (s !== "rpc:zhenjue.zhenjuerefine" && s !== "rpc:zhenjue.zhenjuerebirth") {
          continue;
        }
        const x = entry.x;
        if (x === undefined || x === null) continue;

        const txnKey = `${feature}|${x}`;
        let txn = txMap.get(txnKey);
        if (!txn) {
          txn = { isRefine: s === "rpc:zhenjue.zhenjuerefine", entries: [] };
          txMap.set(txnKey, txn);
        }
        txn.entries.push(entry);
      }
    }

    const zhenjueCfg = loadCfg("ZhenjueModel.json");
    const modelCfgMap = new Map();
    if (zhenjueCfg && zhenjueCfg.items) {
      const itemsObj = zhenjueCfg.items;
      const rowsArr = Array.isArray(itemsObj) ? itemsObj : Object.values(itemsObj);
      for (const row of rowsArr) {
        if (row && row.ID !== undefined) {
          modelCfgMap.set(Number(row.ID), row);
        }
      }
    }

    let knownJunk = 0;
    let knownUnits = 0;
    const goodsMap = new Map();

    const addGoods = (modelId, count) => {
      const cur = goodsMap.get(modelId) || 0;
      goodsMap.set(modelId, Math.min(9e15, cur + count));
    };

    const addOutputResources = (outputResourceStr, multiplier) => {
      if (!outputResourceStr || typeof outputResourceStr !== "string") return;
      const parts = outputResourceStr.split("||");
      for (const part of parts) {
        const subParts = part.split(",");
        if (subParts.length >= 3) {
          const typeSub = Number(subParts[0]);
          const modelId = Number(subParts[1]);
          const amount = Number(subParts[2]);
          if (typeSub === 1605 && amount > 0) {
            addGoods(modelId, amount * multiplier);
          }
        }
      }
    };

    const processRefineRecord = (modelId, totalCount, details) => {
      const modelRow = modelCfgMap.get(modelId);
      const outputResStr = modelRow ? modelRow.outputResource : "";

      let remaining = totalCount;
      if (Array.isArray(details)) {
        for (const det of details) {
          const n = Number(det.n || 0);
          if (n > 0 && remaining > 0) {
            const useN = Math.min(n, remaining);
            remaining -= useN;
            const step = Number(det.st || 0);
            
            const inv = zhenjueInvestment({ ModelId: modelId, Step: step, UpAttrRecord: 0 });
            const dupes = Number(inv?.dupes || 0);
            
            addOutputResources(outputResStr, useN * (1 + dupes));

            if (inv && inv.goods && typeof inv.goods.forEach === "function") {
              inv.goods.forEach((qty, gId) => {
                addGoods(Number(gId), Number(qty) * useN);
              });
            } else if (inv && inv.goods && typeof inv.goods === "object") {
              for (const [gId, qty] of Object.entries(inv.goods)) {
                addGoods(Number(gId), Number(qty) * useN);
              }
            }
          }
        }
      }

      if (remaining > 0) {
        const step = 0;
        const inv = zhenjueInvestment({ ModelId: modelId, Step: step, UpAttrRecord: 0 });
        const dupes = Number(inv?.dupes || 0);

        addOutputResources(outputResStr, remaining * (1 + dupes));

        if (inv && inv.goods && typeof inv.goods.forEach === "function") {
          inv.goods.forEach((qty, gId) => {
            addGoods(Number(gId), Number(qty) * remaining);
          });
        } else if (inv && inv.goods && typeof inv.goods === "object") {
          for (const [gId, qty] of Object.entries(inv.goods)) {
            addGoods(Number(gId), Number(qty) * remaining);
          }
        }
      }
    };

    for (const [, txn] of txMap) {
      let hasJunkGoodsRow = false;
      let txnJunkDelta = 0;

      for (const entry of txn.entries) {
        if (entry.k === "Goods:15060001" && Number(entry.d || 0) > 0) {
          hasJunkGoodsRow = true;
          txnJunkDelta += Number(entry.d);
        }
      }

      if (!hasJunkGoodsRow) continue;

      if (!txn.isRefine) {
        knownJunk += txnJunkDelta;
      } else {
        knownJunk += txnJunkDelta;
        for (const entry of txn.entries) {
          const k = String(entry.k || "");
          if (k.startsWith("ent:Zhenjue:")) {
            const lastIdx = k.lastIndexOf(":");
            if (lastIdx !== -1) {
              const modelId = Number(k.substring(lastIdx + 1));
              const delta = Number(entry.d || 0);
              const total = -delta;
              if (total > 0) {
                knownUnits += total;
                processRefineRecord(modelId, total, entry.e);
              }
            }
          }
        }
      }
    }

    const rest = Math.max(0, junk - knownJunk);
    const unknownUnits = Math.ceil(rest / 3);
    if (unknownUnits > 0) {
      const cur1605 = goodsMap.get(16050095) || 0;
      goodsMap.set(16050095, Math.min(9e15, cur1605 + unknownUnits * UNKNOWN_UNIT_TOKENS));
    }

    const resources = [];
    goodsMap.forEach((n, id) => {
      const clampedN = Math.min(9e15, n);
      if (clampedN > 0) {
        resources.push({
          ResourceTypeSub: 1605,
          ModelId: Number(id),
          Num: clampedN
        });
      }
    });

    if (resources.length > 0) {
      const totalUnits = knownUnits + unknownUnits;
      sendRewardMail(conn, {
        target: String(playerId),
        title: "Bù Chuyển Hóa Yêu Hồn",
        content: `Do lỗi trước đây, các lần Chuyển Hóa / Hoàn Trả Yêu Hồn của bạn chỉ trả vàng mà thiếu nguyên liệu hoặc Lệnh Yêu Hồn. Thư này bù lại phần còn thiếu cho tổng số ${totalUnits} Yêu Hồn đã xử lý.`,
        resources
      });
    }

    conn.execute(
      "DELETE FROM player_goods WHERE player_id = ? AND goods_model_id = 15060001",
      [playerId]
    );

    return { junk, knownUnits, unknownUnits, resources };
  } catch (err) {
    console.warn("compensateLostZhenjue error:", err);
    return null;
  }
}
