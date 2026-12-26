// Chặn gọi RPC của các sự kiện hoặc tính năng chưa mở để tránh lỗ hổng nhận quà tự do.
import { getActiveTimedActivityOpenInfo, getEffectiveModulesInfo } from "./admin_engine.js";

const EVENT_RPC = new Map([
  ["timedhopetreeinfo.drawreward", [4409]],
  ["timedinfo.drawchargedaysreward", [4405, 6305, 6405]],
  ["timedinfo.drawsinglechargereward", [4401, 6302, 6402]],
  ["timedinfo.drawchargetotalreward", [4402, 6301, 6401]],
  ["timedinfo.drawusetotalreward", [4403, 6309, 6409]],
  ["timedinfo.drawacumulatedaysreward", [4427, 6308, 6408]],
  ["timedinfo.drawdoublediamondreward", [4407]],
  ["timedchargegift.receivechargegift", [4429, 6314, 6414]],
  ["timedlimitexchange.exchange", [4406, 6303, 6403]],
  ["timedchargescore.buygoods", [4428, 6311, 6411]],
  ["timedchargescore.exchange", [4428, 6311, 6411]],
  ["timedluckdrawinfo.luckdraw", [4412, 6304, 6404]],
  ["timedmoneytree.shaketree", [4432, 6305, 6405]],
  ["timedmoneytree.buy", [4432, 6305, 6405]],
  ["timedmoneytree.drawreward", [4432, 6305, 6405]],
  ["timedsmashingeggsinfo.smashingeggs", [4426, 6306, 6406]],
  ["timedxssbinfo.callequip", [4410]],
  ["timedxssbinfo.receivereward", [4410]],
  ["timesmiaosha.receive", [4431, 6314, 6414]],
]);

const MODULE_RPC = new Map([
  ["shareinvite.getsharereward", [2705]],
  ["shareinvite.facebookreceivereward", [2717]],
  ["shareinvite.addinvite", [2708]],
  ["shareinvite.receiveevery", [2708]],
  ["shareinvite.receivereward", [2708]],
  ["startworkreward.getstartworkreward", [2718]],
  ["oldplayer.receivedailyreward", [7700, 7701]],
  ["oldplayer.receivebackreward", [7700, 7701]],
  ["oldplayernewserver.receivedoubledomain", [7702, 7703]],
  ["oldplayernewserver.receivelvreward", [7702, 7703]],
  ["oldplayernewserver.itemexchange", [7702, 7703]],
  ["wechatsign.reward", [10201]],
  ["wechatgiftbagrecord.getwechatgiftbag", [8802]],
  ["timedbuf.reward", [10701]],
  ["timedmillionaire.dice", [10101]],
  ["timedmillionaire.reward", [10101]],
  ["uncharted.fight", [11001]],
  ["uncharted.occupy", [11001]],
  ["uncharted.reward", [11001]],
  ["goddomain.drawfirstenterreward", [8300]],
  ["goddomain.drawchallengereward", [8300]],
  ["goddomain.gainreward", [8300]],
]);

export function closedFeatureMessage(conn, key) {
  if (EVENT_RPC.has(key)) {
    const ids = EVENT_RPC.get(key);
    const info = getActiveTimedActivityOpenInfo(conn) || {};
    const isOpen = ids.some((id) => Array.isArray(info[String(id)]) && info[String(id)].length > 0);
    if (!isOpen) {
      return "Sự kiện này chưa mở hoặc đã kết thúc";
    }
  }

  if (MODULE_RPC.has(key)) {
    const ids = MODULE_RPC.get(key);
    const modules = getEffectiveModulesInfo(conn) || [];
    const isOpen = ids.some((id) =>
      modules.some((m) => Number(m.SubModuleId) === Number(id) && Number(m.IfOpen) === 1)
    );
    if (!isOpen) {
      return "Tính năng này chưa mở";
    }
  }

  return "";
}
