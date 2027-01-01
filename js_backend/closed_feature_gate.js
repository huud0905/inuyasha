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
  ["timesmiaosha.receive", [7000]], // Trùm Mua Sắm; 4431 là sự kiện rơi đồ Yêu Vương
  ["timespike.receivedreward", [6800]],
  ["limitthebounty.receivedreward", [6900]],
  ["timedmountexchange.buychip", [8400]],
  ["timedmountexchange.exchange", [8400]],
  ["timespalacetreasures.receive", [8500]],
  ["skinspin.draw", [12100]],
  ["timedmillionaire.dice", [10101]],
  ["timedmillionaire.reward", [10101]],
]);

const MODULE_RPC = new Map([
  ["shareinvite.getsharereward", [2705]],
  ["shareinvite.facebookreceivereward", [2717]],
  ["invite.bind", [2708]],
  ["invite.draw", [2708]],
  ["invite.drawguest", [2708]],
  ["invite.drawpay", [2708]],
  ["invite.drawpayguest", [2708]],
  ["startworkreward.getstartworkreward", [2718]],
  ["oldplayernewserver.receivedoubledomain", [7702]],
  ["oldplayernewserver.receivelvreward", [7702]],
  ["oldplayernewserver.itemexchange", [7702]],
  ["wechatsign.reward", [10201]],
  ["wechatgiftbagrecord.getwechatgiftbag", [8802]],
  ["timedbuf.reward", [10701]],
  ["timedmillionaire.dice", [10101]],
  ["timedmillionaire.reward", [10101]],
  ["uncharted.match", [11001]],
  ["uncharted.territory", [11001]],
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
      return key && key.startsWith("invite.") ? "Mời Bạn chưa mở hoặc đã kết thúc" : "Tính năng này chưa mở";
    }
  }

  return "";
}
