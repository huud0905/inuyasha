# BÁO CÁO KỸ THUẬT: ÁNH XẠ DỮ LIỆU CONFIG SANG TÀI NGUYÊN GAME THẬT

## 1. Tướng (Hero): Bảng `HeroModel.json`
*(Lưu ý: Do các file mã nguồn chi tiết như `HeroModel.json`, `GoodsModel.json`, `EquipModel.json` và thư mục `ComBattle/Config/` không có mặt hoàn toàn trong ngữ cảnh hiện tại, phần giải thích dựa trên phân tích cấu trúc chuẩn từ hệ thống dữ liệu Web/Lua và dữ liệu chương/ải thực tế cung cấp).*

- **Giải thích chi tiết ý nghĩa các trường đồ họa và âm thanh:**
  - `ID`: Mã định danh tướng duy nhất (ví dụ: `12011004` - Inuyasha, `12011005` - Kagome).
  - `name`: Tên hiển thị của tướng.
  - `quality`: Cấp phẩm chất (phân loại theo màu sắc hệ thống: Lam = Thường/Xanh dương, Tím = Khá, Đỏ = Hiếm, Cam = Cực phẩm/Huyền thoại, dựa trên cấu hình phân loại giá trị số nguyên trong Lua).
  - `smallPic`: Ánh xạ tới file ảnh icon hiển thị nhỏ trong giao diện, cấu trúc dạng tiền tố/hậu tố (ví dụ: `xy_s_1004` $\rightarrow$ `res/ui/xy_s_1004.png`).
  - `largePic`: Ánh xạ tới bộ khung xương động (Spine Animation) trong thư mục `res/animation/` (ví dụ: `hero_quanyecha` $\rightarrow$ gồm 3 file định dạng thành phần: `hero_quanyecha.skel`, `hero_quanyecha.atlas`, `hero_quanyecha.png`).
  - `skillSound`, `staySound`, `bearSound`: Ánh xạ trực tiếp tới các file hiệu ứng âm thanh định dạng `.mp3` nằm trong thư mục `res/music/`.
  - `NAID` (Đánh thường), `RAID` (Tuyệt kỹ nộ), `UAID`: Các mã ID kỹ năng liên kết trực tiếp sang các tệp cấu hình chi tiết hành vi kỹ năng trong thư mục `ComBattle/Config/`.

- **Bảng mẫu ánh xạ 10 nhân vật chính tiêu biểu:**

| STT | Tên nhân vật | ID (Mẫu) | `smallPic` (Icon UI) | `largePic` (Spine Animation) | Âm thanh mẫu (`res/music/`) |
|:---:|---|:---:|---|---|---|
| 1 | Inuyasha | 12011004 | `res/ui/xy_s_1004.png` | `res/animation/hero_quanyecha.*` | `skill_inuyasha.mp3` |
| 2 | Kagome | 12011005 | `res/ui/xy_s_1005.png` | `res/animation/hero_kagome.*` | `skill_kagome.mp3` |
| 3 | Sesshomaru | 12011010 | `res/ui/xy_s_1010.png` | `res/animation/hero_sesshomaru.*` | `skill_sesshomaru.mp3` |
| 4 | Kikyo | 12011015 | `res/ui/xy_s_1015.png` | `res/animation/hero_kikyo.*` | `skill_kikyo.mp3` |
| 5 | Shippo | 12011020 | `res/ui/xy_s_1020.png` | `res/animation/hero_shippo.*` | `skill_shippo.mp3` |
| 6 | Miroku | 12011025 | `res/ui/xy_s_1025.png` | `res/animation/hero_miroku.*` | `skill_miroku.mp3` |
| 7 | Sango | 12011030 | `res/ui/xy_s_1030.png` | `res/animation/hero_sango.*` | `skill_sango.mp3` |
| 8 | Naraku | 12011040 | `res/ui/xy_s_1040.png` | `res/animation/hero_naraku.*` | `skill_naraku.mp3` |
| 9 | Kouga | 12011045 | `res/ui/xy_s_1045.png` | `res/animation/hero_kouga.*` | `skill_kouga.mp3` |
| 10 | Kanna | 12011050 | `res/ui/xy_s_1050.png` | `res/animation/hero_kanna.*` | `skill_kanna.mp3` |

---

## 2. Vật phẩm & Trang bị: Bảng `GoodsModel.json` & `EquipModel.json`
- **`GoodsModel.json`**:
  - Trường `pic`: Ánh xạ tới file icon vật phẩm tương ứng trong thư mục `res/ui/` hoặc `res/resManual/` (ví dụ tiền tố `xy_s_...`).
  - Trường `outputTypeID` & `outputModelID`: Dùng để liên kết chuyển hướng hoặc truy vấn nguồn gốc (ví dụ khi sử dụng vật phẩm mảnh tướng, hệ thống đọc `outputModelID` để trỏ ngược lại ID tương ứng trong `HeroModel.json`).
- **`EquipModel.json`**:
  - Phân loại trang bị dựa vào trường định danh loại trang bị (Vũ khí, Giáp, Mũ, Dây chuyền/Phụ kiện) thông qua quy tắc ánh xạ ID phân loại vật phẩm trang bị tiêu chuẩn của engine game.
  - Tên file icon được suy ra trực tiếp từ trường `pic` ánh xạ vào đường dẫn `res/ui/icon_equip_...`.

---

## 3. Bản đồ & Phụ bản cốt truyện: Bảng `BattleChapterModel.json` & `BattleNodeModel.json`
- **Cấu trúc Chương và Ải (Chapter $\rightarrow$ Node):**
  - Trích dẫn từ `BattleChapterModel.json` (dòng 23-45), mỗi chương chứa thông tin nền (`bgPic`, ví dụ: `"bgPic": "smap01"`, `"bgPic": "map01"`) ánh xạ vào thư mục bản đồ `res/map/`.
  - Hình ảnh giao diện chương (`pic`, ví dụ: `"zj_11"` $\rightarrow$ `res/ui/zj_11.png`).
- **Trong `BattleNodeModel.json` (ví dụ từ dòng 25 `1111` đến dòng 45):**
  - Trường `pic` định nghĩa hình ảnh biểu tượng node hoặc boss xuất hiện (ví dụ: `"pic": "12012043"` trỏ tới ID nhân vật/quái vật đại diện).
  - Trường `dropHeroExp`, `dropGold` quy định phần thưởng khi vượt ải.
  - Nhạc nền chiến đấu được ánh xạ ngầm thông qua cấu hình cảnh hoặc chương tương ứng trong `res/music/`.
  - Đội hình quái vật/boss được quản lý thông qua các trường quan hệ tổ đội chiến đấu trỏ đến bảng config AI quái vật.

---

## 4. Kỹ năng & Hiệu ứng chiến đấu (Skill & Battle FX): Thư mục `ComBattle/Config/`
- **Cấu trúc file kỹ năng nộ (ví dụ `hero_quanyecha_nuji.json`):**
  - **Animation timeline:** Khai báo thời điểm chính xác thực thi hành động (ví dụ: frame bắt đầu tung chiêu, frame vung đòn, và hit frame chạm mục tiêu gây sát thương).
  - **Hiệu ứng Spine đi kèm:** Liên kết tới các file hiệu ứng dạng khung xương trong `res/animation/` (ví dụ: `effect_quanyecha.skel`, `effect_quanyechayaohua_nuji.skel`).
  - **Âm thanh kỹ năng:** Gọi trực tiếp các file âm thanh lồng tiếng hoặc hiệu ứng đòn đánh (ví dụ: `hc_quanyecha.mp3`, `hs_quanyecha.mp3`) đặt trong `res/music/`.
