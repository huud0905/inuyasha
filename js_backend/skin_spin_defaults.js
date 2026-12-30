// Bảng mặc định của Vòng Quay Skin, sửa được trong adnim.
// Đúng một dòng là skin (giải lớn, Tier 5), còn lại là quà mồi. Weight cộng lại là 10000, 100 = 1%.
// Mảnh skin ghi mã nào cũng được, máy chủ tự đổi sang mảnh của skin đang mở.
export const SKIN_SPIN_POOL = [
  { Res: "2901,29010017,1", Tier: 5, Weight: 100 }, // Kim Hỏa Tân Niên
  { Res: "1508,15080017,50", Tier: 4, Weight: 150 },
  { Res: "1606,16060015,1", Tier: 4, Weight: 100 }, // Quà Tướng Cam (C)
  { Res: "1508,15080017,15", Tier: 3, Weight: 600 },
  { Res: "1603,16030005,1", Tier: 3, Weight: 450 }, // Quà Đá Hồn 5
  { Res: "1508,15080017,5", Tier: 2, Weight: 1400 },
  { Res: "1602,16020021,1", Tier: 2, Weight: 600 }, // Đá Trang Bị Tím
  { Res: "1602,16020044,1", Tier: 2, Weight: 600 }, // Túi Đá Lv5
  { Res: "1605,16050001,50", Tier: 1, Weight: 1600 }, // Đá Đột Phá
  { Res: "1605,16050065,30", Tier: 1, Weight: 1600 }, // Đan Chuyển Sinh
  { Res: "1605,16050034,20", Tier: 1, Weight: 1400 }, // Đá Tẩy Luyện
  { Res: "1605,16050096,20", Tier: 1, Weight: 1400 }, // Nội Đan Sủng Vật
];

export const SKIN_SPIN_PRICE = [
  { Times: 1, Price: 1000 },
  { Times: 10, Price: 9000 },
];
