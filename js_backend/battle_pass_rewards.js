// Bảng quà Chiến Lệnh: 50 cấp, hàng miễn phí và hàng cao cấp. Định dạng "loại,mã,số lượng||...". Sửa được trong adnim (nhóm Chiến Lệnh).
// 16060024 = Quà Mảnh Thần A: máy chủ tự đổi thành A, B, C theo mùa (mùa 1 là A). 150 mảnh ghép được 1 thần tướng.
export const BATTLE_PASS_REWARDS = [
  { Id: 1, Free: "1112,0,200000", Premium: "1112,0,500000" },
  { Id: 2, Free: "1605,16050001,20", Premium: "1605,16050001,100" },
  { Id: 3, Free: "1111,0,30", Premium: "1606,16060019,1" },
  { Id: 4, Free: "1605,16050065,20", Premium: "1605,16050065,100" },
  { Id: 5, Free: "1605,16050003,2", Premium: "1602,16020014,5" },
  { Id: 6, Free: "1112,0,200000", Premium: "1112,0,500000" },
  { Id: 7, Free: "1605,16050001,20", Premium: "1605,16050001,100" },
  { Id: 8, Free: "1111,0,30", Premium: "1606,16060019,1" },
  { Id: 9, Free: "1605,16050065,20", Premium: "1605,16050065,100" },
  { Id: 10, Free: "1602,16020015,1||1111,0,200", Premium: "1606,16060024,150" },
  { Id: 11, Free: "1112,0,400000", Premium: "1112,0,1000000" },
  { Id: 12, Free: "1605,16050001,40", Premium: "1605,16050001,200" },
  { Id: 13, Free: "1111,0,40", Premium: "1606,16060019,1" },
  { Id: 14, Free: "1605,16050065,40", Premium: "1605,16050065,200" },
  { Id: 15, Free: "1602,16020014,3", Premium: "1606,16060031,1" },
  { Id: 16, Free: "1112,0,400000", Premium: "1112,0,1000000" },
  { Id: 17, Free: "1605,16050001,40", Premium: "1605,16050001,200" },
  { Id: 18, Free: "1111,0,40", Premium: "1606,16060019,1" },
  { Id: 19, Free: "1605,16050065,40", Premium: "1605,16050065,200" },
  { Id: 20, Free: "1602,16020015,1||1111,0,300", Premium: "1606,16060024,150" },
  { Id: 21, Free: "1112,0,600000", Premium: "1112,0,1500000" },
  { Id: 22, Free: "1605,16050001,60", Premium: "1605,16050001,300" },
  { Id: 23, Free: "1111,0,50", Premium: "1606,16060019,1" },
  { Id: 24, Free: "1605,16050065,60", Premium: "1605,16050065,300" },
  { Id: 25, Free: "1606,16060024,50", Premium: "1111,0,1000" },
  { Id: 26, Free: "1112,0,600000", Premium: "1112,0,1500000" },
  { Id: 27, Free: "1605,16050001,60", Premium: "1605,16050001,300" },
  { Id: 28, Free: "1111,0,50", Premium: "1606,16060019,1" },
  { Id: 29, Free: "1605,16050065,60", Premium: "1605,16050065,300" },
  { Id: 30, Free: "1602,16020015,1||1111,0,400", Premium: "1606,16060024,150" },
  { Id: 31, Free: "1112,0,800000", Premium: "1112,0,2000000" },
  { Id: 32, Free: "1605,16050001,80", Premium: "1605,16050001,400" },
  { Id: 33, Free: "1111,0,60", Premium: "1606,16060019,1" },
  { Id: 34, Free: "1605,16050065,80", Premium: "1605,16050065,400" },
  { Id: 35, Free: "1602,16020014,5", Premium: "1606,16060031,1" },
  { Id: 36, Free: "1112,0,800000", Premium: "1112,0,2000000" },
  { Id: 37, Free: "1605,16050001,80", Premium: "1605,16050001,400" },
  { Id: 38, Free: "1111,0,60", Premium: "1606,16060019,1" },
  { Id: 39, Free: "1605,16050065,80", Premium: "1605,16050065,400" },
  { Id: 40, Free: "1602,16020015,1||1111,0,500", Premium: "1606,16060024,150" },
  { Id: 41, Free: "1112,0,1000000", Premium: "1112,0,2500000" },
  { Id: 42, Free: "1605,16050001,100", Premium: "1605,16050001,500" },
  { Id: 43, Free: "1111,0,70", Premium: "1606,16060019,1" },
  { Id: 44, Free: "1605,16050065,100", Premium: "1605,16050065,500" },
  { Id: 45, Free: "1606,16060024,50", Premium: "1111,0,1000" },
  { Id: 46, Free: "1112,0,1000000", Premium: "1112,0,2500000" },
  { Id: 47, Free: "1605,16050001,100", Premium: "1605,16050001,500" },
  { Id: 48, Free: "1111,0,70", Premium: "1606,16060019,1" },
  { Id: 49, Free: "1605,16050065,100", Premium: "1605,16050065,500" },
  { Id: 50, Free: "1606,16060024,50||1111,0,600", Premium: "1606,16060024,150||1111,0,1000" },
];

// Rương bí ẩn sau cấp 50: mỗi dòng là một món có thể ra. Tổng Weight là 10000, nên Weight 100 = 1%. Sửa được trong adnim.
// Người chơi miễn phí
export const BATTLE_PASS_BOX = [
  { Id: 1, Res: "1112,0,2000000", Weight: 2500 }, // 2 triệu Vàng
  { Id: 2, Res: "1111,0,100", Weight: 2200 }, // 100 Kim Cương
  { Id: 3, Res: "1605,16050065,500", Weight: 1600 }, // 500 Đan Chuyển Sinh
  { Id: 4, Res: "1605,16050001,1000", Weight: 1300 }, // 1.000 Đá Đột Phá
  { Id: 5, Res: "1602,16020059,1", Weight: 1200 }, // Quà Trang Bị Cam
  { Id: 6, Res: "1602,16020060,1", Weight: 500 }, // Quà Trang Bị Hồng
  { Id: 7, Res: "1606,16060010,1", Weight: 400 }, // Quà Tướng Tư Chất 15
  { Id: 8, Res: "1606,16060005,30", Weight: 200 }, // 30 Quà Mảnh Thần C
  { Id: 9, Res: "1606,16060034,1", Weight: 95 }, // Quà Thần Tướng D: chọn Tứ Đấu Thần hoặc Inu Kimi
  { Id: 10, Res: "1111,0,100000", Weight: 5 }, // 100.000 Kim Cương
];

// Người đã mở Cao Cấp: cùng món, tỉ lệ ngang nhau hết, trừ 100.000 Kim Cương
export const BATTLE_PASS_BOX_VIP = [
  { Id: 1, Res: "1112,0,2000000", Weight: 1110 }, // 2 triệu Vàng
  { Id: 2, Res: "1111,0,100", Weight: 1110 }, // 100 Kim Cương
  { Id: 3, Res: "1605,16050065,500", Weight: 1110 }, // 500 Đan Chuyển Sinh
  { Id: 4, Res: "1605,16050001,1000", Weight: 1110 }, // 1.000 Đá Đột Phá
  { Id: 5, Res: "1602,16020059,1", Weight: 1110 }, // Quà Trang Bị Cam
  { Id: 6, Res: "1602,16020060,1", Weight: 1110 }, // Quà Trang Bị Hồng
  { Id: 7, Res: "1606,16060010,1", Weight: 1110 }, // Quà Tướng Tư Chất 15
  { Id: 8, Res: "1606,16060005,30", Weight: 1110 }, // 30 Quà Mảnh Thần C
  { Id: 9, Res: "1606,16060034,1", Weight: 1110 }, // Quà Thần Tướng D: chọn Tứ Đấu Thần hoặc Inu Kimi
  { Id: 10, Res: "1111,0,100000", Weight: 10 }, // 100.000 Kim Cương
];
