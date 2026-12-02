# Hướng Dẫn Cấu Trúc Database & Quy Ước ID Sạch (`InuYasha_Web`)

Tài liệu này mô tả toàn bộ cấu trúc Database (SQLite RAM + Turso Cloud), **quy ước mã ID thuần số dễ đọc**, và **7 SQL View Tiếng Việt** giúp đọc/tra cứu trực tiếp mà không làm thay đổi cấu trúc code hay mất dữ liệu người chơi.

---

## 1. Quy Ước ID Thuần Số (Không Còn UUID Chữ Cái Rối Mắt)

Mọi bản ghi mới và toàn bộ dữ liệu hiện có sau khi migrate (`migrateDbIdsToCleanNumeric`) đều dùng **chuỗi chữ số thuần** phân tách theo dải đầu số:

| Dải ID | Bảng / Nơi Lưu | Ý Nghĩa |
|---|---|---|
| `00000001`, `00000002`, ... | `accounts.account_id` | Mã tài khoản đăng nhập thật (8 số tăng dần) |
| `00000001`, `00000002`, ... | `players.player_id` | Mã hồ sơ nhân vật thật (8 số tăng dần) |
| `10000001`, `10000002`, ... | `player_heroes.id` | Mã Tướng sở hữu (đầu số `1`) |
| `20000001`, `20000002`, ... | `player_equips.id` | Mã Trang bị: Vũ khí, Mũ, Áo, Dây chuyền (đầu số `2`) |
| `30000001`, `30000002`, ... | `player_treasures.id` | Mã Bảo vật: Sách, Thú cưỡi (đầu số `3`) |
| `40000001`, `40000002`, ... | `player_goods.id` | Mã Đạo cụ, Mảnh ghép, Nguyên liệu (đầu số `4`) |
| `5...` | `player_feature_state` (`gems`) | Đá khảm (đầu số `5`) |
| `6...` | `player_feature_state` (`pet`) | Pet / Linh Thú (đầu số `6`) |
| `7...` | `player_feature_state` (`v600_zhenjue`) | Thần Mệnh / Tâm Pháp (đầu số `7`) |
| `8...` | `player_feature_state` (`warfarespirit`) | Chiến Hồn (đầu số `8`) |
| `85...`–`89...` | `player_feature_state` | Thời trang (`87`), Yêu Đan (`85`), Thần Ấn (`86`), Thư (`88`), Công hội/Đội (`89`) |
| `90000000` | `accounts` / `players` | Tài khoản Test (`test@inuyasha.vn`) |
| `90000001`..`90000012` | `accounts` / `players` | 12 Bot Đấu Trường cố định |
| 16 chữ số ngẫu nhiên | `sessions.session_id` & `handoff_token` | Token bảo mật thuần số |

> **An toàn tương thích ngược:** Khi hệ thống đổi `account_id` cũ (dạng UUID / `acc-test-...`) sang `00000001`, server lưu bảng ánh xạ `legacy_account_id_map` trong `player_feature_state (__global__)`. Nhờ vậy, client Web/APK/Windows/iOS đang lưu `UserID` cũ vẫn đăng nhập vào đúng nhân vật của mình mà không bị tạo nhầm nick mới.

---

## 2. 13 Bảng Vật Lý Cốt Lõi

1. **`accounts`**: Tài khoản đăng nhập (`account_id`, `account_key`, mật khẩu băm, `handoff_token`, `udid`).
2. **`sessions`**: Phiên đăng nhập còn hiệu lực (`session_id`, `account_id`, `server_id`, `player_id`, `expires_at`).
3. **`players`**: Hồ sơ nhân vật theo từng server (`player_id`, `account_id`, `server_id`, `player_name`, `lv`, `vip`, `gold`, `diamond`, `fap`, `vit`, `sta`, `hero_exp`, ...).
4. **`player_slots`**: 6 ô ra trận (`slot_id` 1..6) nối tới `hero_id` và 6 ô trang bị (`weapon_id`, `helmet_id`, `clothes_id`, `necklace_id`, `book_id`, `horse_id`).
5. **`player_heroes`**: Từng Tướng đang sở hữu (mỗi Tướng 1 dòng riêng).
6. **`player_equips`**: Từng món Trang bị riêng lẻ (Vũ khí/Mũ/Áo/Dây chuyền).
7. **`player_treasures`**: Từng Bảo vật riêng lẻ (Sách/Thú cưỡi).
8. **`player_goods`**: Túi vật phẩm xếp chồng (Đạo cụ, Mảnh, Nguyên liệu).
9. **`player_chapters`**: Tiến độ sao và rương thưởng theo từng Chương ải.
10. **`player_battle_nodes`**: Chi tiết từng ải đã mở/đã vượt.
11. **`player_guides`**: Đánh dấu các bước hướng dẫn tân thủ đã qua.
12. **`player_feature_state`**: Kho JSON mở rộng cho 30+ tính năng (Đá, Pet, Chuyển sinh, Thần Binh, Công hội, Bang chiến, Cấu hình Admin ở `player_id = '__global__'`).
13. **`player_lv_relation`**: Bảng công thức EXP và giới hạn cấp/ô đồ.

---

## 3. 7 SQL Views Tiếng Việt Dễ Đọc

Bạn có thể truy vấn trực tiếp trên Turso Shell / SQLite Browser hoặc xem ngay trong tab **Soi Database** của `adnim.html`:

- **`v_tai_khoan`**: Tài khoản với cột `ma_tai_khoan`, `ten_dang_nhap`, `ngay_tao` (giờ VN +7), `dang_nhap_cuoi`.
- **`v_ho_so_nguoi_choi`**: Nối `players` + `accounts` -> `ma_nguoi_choi`, `ten_nhan_vat`, `cap_do`, `cap_vip`, `vang`, `kim_cuong`, `luc_chien`.
- **`v_doi_hinh_ra_tran`**: Đội hình 6 ô ra trận kèm `ten_nhan_vat` và 6 ID đồ đang mặc.
- **`v_tuong_nguoi_choi`**: Danh sách Tướng kèm `ten_nhan_vat`.
- **`v_tui_do_nguoi_choi`**: Gộp `player_equips` + `player_treasures` + `player_goods` vào 1 View thống nhất.
- **`v_tien_do_ai`**: Tiến độ sao theo chương kèm `ten_nhan_vat`.
- **`v_tinh_nang_nguoi_choi`**: Theo dõi JSON từng tính năng & cấu hình hệ thống `__global__`.

Ví dụ SQL nhanh:
```sql
-- Xem Top 10 người chơi lực chiến cao nhất
SELECT * FROM v_ho_so_nguoi_choi ORDER BY luc_chien DESC LIMIT 10;

-- Soi đội hình của người chơi 00000001
SELECT * FROM v_doi_hinh_ra_tran WHERE ma_nguoi_choi = '00000001';
```
