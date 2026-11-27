# BÁO CÁO BẢN ĐỒ LIÊN KẾT TOÀN DIỆN MÃ NGUỒN VÀ TÀI NGUYÊN (FILE DEPENDENCY MAP)

## MỤC 1: TỔNG QUAN HỆ THỐNG LIÊN KẾT

### Thống kê file theo thư mục (src/)
Hệ thống bao gồm 8.729 node (Lua, Asset, Global). Dưới đây là phân bổ chính:
| Thư mục | Số lượng File |
| :--- | :--- |
| `Common/` | 37 |
| `Config/` | 240+ |
| `ComBattle/` | 200+ |
| `Adventure/` | 20 |
| `Home/` | 14 |
| `Login/` | 17 |
| `Guild/` | 17 |
| `Hero/` | 15 |

### Thống kê cạnh (Edges)
| Loại cạnh | Số lượng |
| :--- | :--- |
| `require` | 2.776 |
| `asset_ref` | 7.993 |
| `global_def` | 5.328 |
| `network_ref` | 113 |
| `scene_flow` | 40 |
| `class_extend` | 13 |

### Cạnh UNRESOLVED
- **Tổng số:** 768 cạnh.
- **Phân loại:** Phần lớn là các `require` động (dynamic require) sử dụng chuỗi nối (ví dụ: `require("ComBattle.Config." .. fileName)`) và các asset placeholder chưa được ánh xạ chính xác trong file hệ thống.

---

## MỤC 2: THỨ TỰ KHỞI ĐỘNG THỰC TẾ
1. **`main.lua`** (dòng 60): Gọi `require("game").new():run()`.
2. **`config.lua`**: Thiết lập độ phân giải 1136x640.
3. **`cocos.init`**: Nạp các thư viện Cocos2d-x cơ bản.
4. **`game.lua`**: Khởi tạo engine và chuyển hướng tới `Login.GameLoginScene`.
5. **`Login.GameLoginScene`**: Thực hiện xác thực tài khoản.
6. **`StartGameScene`**: Chọn server và tải dữ liệu người chơi.
7. **`Home.HomeScene`**: Màn hình sảnh chính, nạp các layer HUD và Parallax.

---

## MỤC 3: SƠ ĐỒ MERMAID

### 1. Kiến trúc phân tầng
```mermaid
graph TD
    Engine[Cocos2d-x / Quick] --> Core[Common / CSCommon]
    Core --> Config[Config Models]
    Core --> Data[Data Cache]
    Core --> UI[UI Modules: Home, Bag, Hero]
    UI --> ComBattle[Battle System]
```

### 2. Luồng chuyển cảnh
```mermaid
stateDiagram-v2
    [*] --> Boot
    Boot --> Login
    Login --> ServerSelect
    ServerSelect --> Home
    Home --> Battle
    Battle --> Home
```

### 3. Cây kế thừa
```mermaid
classDiagram
    cc_Node <|-- cc_Layer
    cc_Layer <|-- Common_Layer
    Common_Layer <|-- HomeScene
    Common_Layer <|-- BattleLayer
    Common_Layer <|-- HeroInforLayer
```

---

## MỤC 4: BẢNG PHÂN TÍCH MODULE CỐT LÕI
| Module | File chính | Phụ thuộc chính | Lệnh mạng (Module/Method) |
| :--- | :--- | :--- | :--- |
| **Login** | `GameLoginScene.lua` | `AccountManage.lua` | `Player/Login` |
| **Home** | `HomeScene.lua` | `CommonFunc.lua` | `Player/GetInfo` |
| **Hero** | `HeroUpdateScene.lua` | `HeroModel.lua` | `Hero/HeroLvUp` |
| **Battle** | `BattleEntry.lua` | `BattleData.lua` | `Battle/GetBattleInfo` |
| **Guild** | `GuildHomeScene.lua` | `GuildCommonFunc.lua` | `Guild/GetGuildInfo` |

---

## MỤC 5: DANH SÁCH FILE LÕI (FAN-IN & FAN-OUT)

### Top 5 Fan-in (Được phụ thuộc nhiều nhất)
1. `Common/ModalColorLayer.lua` (166): Base UI cho các popup.
2. `Common/Ctrl.lua` (98): Thư viện tiện ích UI.
3. `Common/CardNode.lua` (94): Component hiển thị thẻ bài.
4. `Common/MessageBoxLayer.lua` (78): Layer thông báo.
5. `Home/HomeScene.lua` (48): Hub trung tâm.

### Top 5 Fan-out (Phụ thuộc nhiều nhất)
1. `Home/HomeScene.lua` (55): Điều phối toàn bộ sảnh.
2. `Bag/BagScene.lua` (38): Quản lý kho đồ.
3. `Common/CommonFunc.lua` (37): Hàm tiện ích chung.
4. `Adventure/BattleLayer.lua` (29): Logic chiến đấu.
5. `Hero/HeroUpdateScene.lua` (28): Logic nâng cấp tướng.

---

## MỤC 6: CÁC VẤN ĐỀ VÀ RỦI RO
- **Chu trình phụ thuộc (Cycles):** Phát hiện 6 SCC (Strongly Connected Components), tiêu biểu là chu trình lớn bao gồm `main.lua` và hầu hết các Scene chính.
- **Tài nguyên:** 262 tài nguyên bị thiếu (missing asset references) và 4.381 tài nguyên không được sử dụng trên đĩa.
- **Rủi ro:** Các biến toàn cục được sử dụng trước khi định nghĩa trong `main.lua` có thể gây lỗi runtime trên môi trường Web.

---

## MỤC 7: HỆ QUẢ CHO KIẾN TRÚC WEB SHIM
1. **Thứ tự nạp:** `cocos/init.lua` → `config.lua` → `Common/` → `Config/` → `Data/` → `Login/` → `Home/`.
2. **API Stub:** Cần giả lập `cc.XMLHttpRequest`, `cc.SpriteFrameCache`, và `cc.Director`.
3. **NetworkHook:** Cần gắn hook tại `Network/HttpClient.lua` (hàm `HttpRequest`) để chặn request và trả về dữ liệu JSON giả lập.
