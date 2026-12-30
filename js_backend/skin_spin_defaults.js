// Bảng mặc định của Vòng Quay Skin, sửa được trong adnim
// Weight cộng lại là 10000, 100 = 1%
const TIERS = [
  { weight: 550, ids: [19010001, 19010002, 19010005, 19010006, 19010007, 19010008, 19010009, 19010010, 19010013, 19010014] },
  { weight: 450, ids: [19010003, 19010004, 19010011, 19010012, 19010015, 19010016] },
  { weight: 200, ids: [29010001, 29010002, 29010003, 29010004, 29010005, 29010006] },
  { weight: 50, ids: [29010007, 29010008, 29010009, 29010010, 29010011, 29010012, 29010013, 29010014, 29010015, 29010016] },
  { weight: 33, ids: [29010017, 29010018] },
  { tier: 5, weight: 34, ids: [29010019] },
];

export const SKIN_SPIN_POOL = TIERS.flatMap((tier, i) =>
  tier.ids.map((id) => ({ Res: `${id < 29000000 ? 1901 : 2901},${id},1`, Tier: tier.tier ?? i + 1, Weight: tier.weight })),
);

export const SKIN_SPIN_PRICE = [
  { Times: 1, Price: 1000 },
  { Times: 10, Price: 9000 },
];
