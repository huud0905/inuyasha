import { BATTLE_PASS_BOX, BATTLE_PASS_BOX_VIP, BATTLE_PASS_REWARDS } from "./battle_pass_rewards.js"; // Bảng quà Chiến Lệnh
import { SKIN_SPIN_POOL, SKIN_SPIN_PRICE } from "./skin_spin_defaults.js";

export const EXTRA_REWARD_TABLES_B = {
  "skinspin.pool": { group: "Vòng Quay Skin", label: "Quà trong vòng quay: đúng một skin (Bậc 5) và các quà mồi. Trọng số 100 = 1% khi tổng là 10.000. Mảnh skin tự đổi theo skin đang mở", build: () => structuredClone(SKIN_SPIN_POOL) },
  "skinspin.price": { group: "Vòng Quay Skin", label: "Giá quay 1 lần và 10 lần (Kim Cương)", build: () => structuredClone(SKIN_SPIN_PRICE) },
  "battlepass.rewards": { group: "Chiến Lệnh", label: "Quà 50 cấp Chiến Lệnh (miễn phí và cao cấp). Quà Mảnh Thần A tự đổi A, B, C theo mùa", build: () => structuredClone(BATTLE_PASS_REWARDS) },
  "battlepass.box": { group: "Chiến Lệnh", label: "Rương bí ẩn dự phòng, chỉ dùng khi bảng Cao Cấp trống (Weight 100 = 1%)", build: () => structuredClone(BATTLE_PASS_BOX) },
  "battlepass.boxvip": { group: "Chiến Lệnh", label: "Rương bí ẩn sau cấp 50, chỉ Cao Cấp (Weight 100 = 1%)", build: () => structuredClone(BATTLE_PASS_BOX_VIP) },
  "card.buy": { group: "Thẻ tháng", label: "Quà kích hoạt theo loại thẻ", build: ({ _reward_entry }) => ({
    1: [_reward_entry(1111, 3000)],
    2: [_reward_entry(1111, 6000)],
  }) },
  "card.weekly": { group: "Thẻ tháng", label: "Quà hằng tuần theo loại thẻ", build: ({ _reward_entry }) => ({
    1: [_reward_entry(1606, 30, 16060035)],
    2: [_reward_entry(1606, 30, 16060035), _reward_entry(1602, 1, 16020014)],
  }) },
  "card.daily": { group: "Thẻ tháng", label: "Quà hằng ngày theo loại thẻ", build: ({ _reward_entry }) => ({
    1: [_reward_entry(1111, 500), _reward_entry(1112, 500000), _reward_entry(1605, 150, 16050001)],
    2: [_reward_entry(1111, 1000), _reward_entry(1112, 1000000), _reward_entry(1605, 150, 16050065)],
  }) },
  "daydayfund.bonus": { group: "Quỹ đầu tư", label: "Quà cộng thêm khi thu hoạch Quỹ Kim Tệ", build: ({ _reward_entry }) => ([
    _reward_entry(1111, 50),
  ]) },
  "opencontest.days": { group: "Máy chủ mới", label: "Quà đua hạng theo ngày", build: ({ _reward_entry }) => ({
    1: [_reward_entry(1603, 5, 16030006)],
    2: [_reward_entry(1603, 10, 16030008)],
    3: [_reward_entry(1602, 1, 16020012)],
    4: [_reward_entry(1112, 500000)],
    5: [_reward_entry(1112, 500000)],
    6: [_reward_entry(1605, 1, 16050066)],
    7: [_reward_entry(1111, 300)],
  }) },
  "shareinvite.gifts": { group: "Chia sẻ và mời bạn", label: "Quà chia sẻ, nhập mã và mời bạn", build: ({ _reward_entry }) => ({
    facebook: [_reward_entry(1111, 20)],
    firstShare: [_reward_entry(1111, 100), _reward_entry(1112, 50000)],
    dailyShare: [_reward_entry(1112, 50000)],
    bindCode: [_reward_entry(1111, 100), _reward_entry(1112, 50000)],
    eachInvite: [_reward_entry(1111, 50), _reward_entry(1112, 20000)],
    milestone: [_reward_entry(1605, 5, 16050002)],
  }) },
  "invite.gifts": { group: "Chia sẻ và mời bạn", label: "Mời Bạn Có Quà: Host là quà người mời, Guest là quà người mới", build: () => ([
    { Id: 1, Lv: 20, Days: 2, Host: "1603,16030006,30||1605,16050001,1000", Guest: "1111,0,1000||1112,0,1000000||1603,16030006,5" },
    { Id: 2, Lv: 35, Days: 4, Host: "1603,16030006,50||1605,16050001,2000||1606,16060025,50", Guest: "1111,0,2500||1112,0,5000000||1606,16060024,50" },
    { Id: 3, Lv: 45, Days: 7, Host: "1603,16030006,80||1602,16020060,10||1111,0,3000||1606,16060025,100", Guest: "1111,0,10000||1112,0,15000000||1606,16060024,100||1602,16020060,5" },
  ]) },
  "invite.pay": { group: "Chia sẻ và mời bạn", label: "Mời Bạn Có Quà, khi bạn mới nạp: Vnd là tổng tiền nạp từ lúc nhập mã", build: () => ([
    { Id: 1, Vnd: 20000, Host: "1603,16030006,20||1111,0,500", Guest: "1606,16060024,50||1111,0,600" },
    { Id: 2, Vnd: 100000, Host: "1603,16030006,50||1606,16060025,50||1111,0,1500", Guest: "1606,16060024,100||1602,16020059,5||1111,0,3000" },
    { Id: 3, Vnd: 500000, Host: "1603,16030006,150||1606,16060025,150||1111,0,10000", Guest: "1606,16060024,450||1111,0,20000" },
  ]) },
  "login.gifts": { group: "Đăng nhập", label: "Quà truy nã giới hạn và quà chớp nhoáng", build: ({ _reward_entry }) => ({
    bounty: [_reward_entry(1111, 50)],
    spike: [_reward_entry(1111, 50)],
  }) },
  "monthsign.fixed": { group: "Đăng nhập", label: "Quà cố định của điểm danh tháng", build: () => ({
    material: "1605,16050001,5",
    diamond: "1111,0,100",
  }) },
  "oldplayer.gifts": { group: "Người chơi trở lại", label: "Quà trở về và quà hằng ngày", build: () => ({
    back: "1111,0,300||1112,0,100000||1605,16050001,10",
    daily: "1111,0,150||1112,0,50000||1603,16030006,2",
  }) },
  "comeback.gifts": { group: "Người chơi trở lại", label: "Quà người quay lại (nghỉ 14 ngày), Ngày 0 là quà trở về", build: () => ([
    { Day: 0, Reward: "1111,0,300||1112,0,200000||1605,16050001,50||1603,16030006,10" },
    { Day: 1, Reward: "1111,0,150||1605,16050001,20" },
    { Day: 2, Reward: "1111,0,150||1605,16050065,10" },
    { Day: 3, Reward: "1111,0,150||1603,16030006,5" },
    { Day: 4, Reward: "1111,0,150||1605,16050001,30" },
    { Day: 5, Reward: "1111,0,150||1605,16050065,20" },
    { Day: 6, Reward: "1111,0,150||1605,16050096,20" },
    { Day: 7, Reward: "1111,0,150||1602,16020013,1" }
  ]) },
  "guildweek.steps": { group: "Công Hội", label: "Quà mốc nhiệm vụ hội hằng tuần", build: () => ([
    { Id: 1, Need: 1000, Reward: "1112,0,100000||1605,16050001,20" },
    { Id: 2, Need: 2500, Reward: "1605,16050065,10||1113,0,200" },
    { Id: 3, Need: 5000, Reward: "1111,0,300||1605,16050001,30" },
    { Id: 4, Need: 8000, Reward: "1111,0,500||1605,16050096,20" }
  ]) },
  "worldboss.basic": { group: "Đại Yêu Giáng Thế", label: "Quà tham gia (1) và quà hạ boss (2)", build: () => ([
    { Id: 1, Reward: "1112,0,50000||1605,16050001,20" },
    { Id: 2, Reward: "1111,0,200||1605,16050065,10" }
  ]) },
  "worldboss.rank": { group: "Đại Yêu Giáng Thế", label: "Quà hạng chung các máy chủ", build: () => ([
    { Id: 1, From: 1, To: 1, Reward: "1111,0,1500" },
    { Id: 2, From: 2, To: 2, Reward: "1111,0,1200" },
    { Id: 3, From: 3, To: 3, Reward: "1111,0,1000" },
    { Id: 4, From: 4, To: 10, Reward: "1111,0,600" },
    { Id: 5, From: 11, To: 30, Reward: "1111,0,300" },
    { Id: 6, From: 31, To: 100, Reward: "1111,0,150" }
  ]) },
  "worldboss.local": { group: "Đại Yêu Giáng Thế", label: "Quà hạng trong từng máy chủ", build: () => ([
    { Id: 1, From: 1, To: 1, Reward: "1111,0,500" },
    { Id: 2, From: 2, To: 2, Reward: "1111,0,300" },
    { Id: 3, From: 3, To: 3, Reward: "1111,0,200" }
  ]) },
  "oldplayernewserver.level": { group: "Người chơi trở lại", label: "Quà đạt cấp ở máy chủ mới", build: () => ([
    { Id: 10, NeedLv: 10, Reward: "1111,0,200||1112,0,50000" },
    { Id: 20, NeedLv: 20, Reward: "1111,0,400||1605,16050001,10" },
    { Id: 30, NeedLv: 30, Reward: "1111,0,600||1605,16050002,5" },
    { Id: 40, NeedLv: 40, Reward: "1111,0,1000||1605,16050003,10" },
    { Id: 50, NeedLv: 50, Reward: "1111,0,1500||1602,16020013,1" },
  ]) },
  "oldplayernewserver.domain": { group: "Người chơi trở lại", label: "Quà trở lại ở máy chủ mới", build: () => ({
    Reward: "1111,0,1000",
  }) },
  "success.tasks": { group: "Mục tiêu trưởng thành", label: "Quà nhiệm vụ khi thiếu cấu hình gốc", build: ({ _reward_entry }) => ([
    { Id: 1, NeedNum: 1, Num: 1, Status: 1, ResourceList: [_reward_entry(1112, 5000)] },
    { Id: 2, NeedNum: 5, Num: 0, Status: 0, ResourceList: [_reward_entry(1111, 50)] },
    { Id: 3, NeedNum: 10, Num: 0, Status: 0, ResourceList: [_reward_entry(1501, 5, 16050001)] },
  ]) },
  "success.gifts": { group: "Mục tiêu trưởng thành", label: "Quà hoàn thành và quà nhận mặc định", build: ({ _reward_entry }) => ({
    total: [_reward_entry(1111, 1500), _reward_entry(1606, 1, 16060010), _reward_entry(1605, 500, 16050065)],
    fallback: [_reward_entry(1112, 5000), _reward_entry(1111, 20)],
  }) },
  "critical.tasks": { group: "Nhiệm vụ giới hạn", label: "Quà tiêu kim cương và đăng nhập", build: () => ({
    spend: "1111,0,300||1605,16050001,10",
    login: "1112,0,100000||1605,16050003,3",
    fallback: "1112,0,10000",
  }) },
  "noel.lamps": { group: "Nhiệm vụ giới hạn", label: "Quà Thắp Sáng Noel (10 đèn, mốc 3/5/7 đèn, tree = đủ 10 đèn)", build: () => ({
    1: "1111,0,1000||1112,0,300000||1605,16050003,20",
    2: "1111,0,500||1112,0,500000||1605,16050001,100",
    3: "1111,0,500||1112,0,500000||1605,16050065,100",
    4: "1111,0,750||1112,0,500000||1606,16060031,1",
    5: "1111,0,500||1112,0,500000||1605,16050065,100",
    6: "1111,0,500||1112,0,1000000||1605,16050020,50",
    7: "1111,0,500||1112,0,500000||1606,16060035,10",
    8: "1111,0,500||1112,0,1000000||1605,16050001,100",
    9: "1111,0,7500||1112,0,2000000||1606,16060035,20||1606,16060010,1",
    10: "1111,0,1000||1112,0,500000||1605,16050065,150",
    moc3: "1111,0,1500||1112,0,1000000||1605,16050001,150||1606,16060024,10",
    moc5: "1111,0,2500||1112,0,2000000||1605,16050065,200||1606,16060024,30",
    moc7: "1111,0,5000||1112,0,3000000||1605,16050065,300||1606,16060024,40",
    tree: "1608,16080001,1||1111,0,10000||1112,0,5000000||1606,16060024,70",
  }) },
  "chargescore.rank": { group: "Tích điểm nạp", label: "Quà top 5 bảng xếp hạng tích điểm", build: () => ({
    1: "1111,0,15000||1606,16060008,1||1606,16060035,100",
    2: "1111,0,10000||1606,16060031,1||1606,16060035,70",
    3: "1111,0,6000||1606,16060010,1||1606,16060035,50",
    4: "1111,0,3500||1605,16050065,800||1606,16060035,30",
    5: "1111,0,2000||1605,16050065,500||1606,16060035,20",
  }) },
  "wheel.rankreturn": { group: "Vòng quay may mắn", label: "Quà hoàn trả theo hạng vòng quay", build: () => ({
    1: "1111,0,15000",
    2: "1111,0,10000",
    3: "1111,0,6000",
  }) },
  "playervit.meal": { group: "Đăng nhập", label: "Quà tiệc thể lực", build: () => ({
    Reward: "1102,0,50||1103,0,20",
  }) },
  "wechat.giftbag": { group: "Chia sẻ và mời bạn", label: "Quà túi WeChat", build: ({ _reward_entry }) => ([
    _reward_entry(1111, 88),
    _reward_entry(1112, 88888),
  ]) },
  "yiyuan.draw": { group: "Sự kiện", label: "Quà Đoạt Bảo và vàng thưởng thêm", build: ({ _reward_entry }) => ({
    main: [_reward_entry(1605, 10, 16050002), _reward_entry(1111, 250)],
    extra: [_reward_entry(1112, 500000)],
  }) },
};