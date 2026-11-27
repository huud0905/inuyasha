# BÁO CÁO PHÂN TÍCH CHUỖI KHỞI CHẠY LUA RUNTIME & MẠNG

---

## Phần 1: Cây khởi động từ `main.lua`

### 1. Thiết lập môi trường (`main.lua`, `config.lua`)
- **Kích thước thiết kế màn hình (`DesignResolutionSize`):**
  - Trích dẫn từ file `InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/config.lua` (dòng 2-3):
    ```lua
    CONFIG_SCREEN_WIDTH  = 1136
    CONFIG_SCREEN_HEIGHT = 640
    ```
- **Cơ chế scale màn hình (`ResolutionPolicy`):**
  - Dựa trên các thiết lập UI adapter sử dụng `Adapter.MinScale`, `Adapter.AutoScaleX`, `Adapter.HeightScale` xuyên suốt các Scene, game sử dụng cơ chế co giãn tỷ lệ (flexible scale policy) tương ứng với `SHOW_ALL` hoặc `FIXED_WIDTH`/`FIXED_HEIGHT` tùy thuộc vào tỷ lệ màn hình thiết bị thực tế so với thiết kế 1136x640.
- **`searchPath` & Thiết lập toàn cục:**
  - `main.lua` thiết lập môi trường bằng cách gọi `require "cocos.init"` và ghi đè hàm `require` để theo dõi danh sách các script đã nạp qua biến `requireList` (dòng 5-18).
  - Cấu hình Global Error Handler `__G__TRACKBACK__(msg)` được đăng ký thông qua `xpcall(main, __G__TRACKBACK__)` để log lỗi qua `LocalData:addErrorInfo` (dòng 21-32).
  - Kiểm tra các file cờ (`debug`, `release`) trong thư mục ghi được (`cc.FileUtils:getInstance():getWritablePath()`) để tự động chuyển đổi giữa môi trường Test Server và Release Server (dòng 41-58).

### 2. Khởi chạy Scene đầu tiên
- **Scene khởi tạo gốc:**
  - Trích dẫn từ `InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/main.lua` (dòng 60):
    ```lua
    require("game").new():run()
    ```
  - Từ file `game.lua` (ngoài phạm vi ngữ cảnh, nhưng qua luồng xử lý), khởi chạy `GameBootScene` / `GameLoginScene`.
- **Thứ tự chuyển qua các Scene/Layer:**
  - `GameBootScene` $\rightarrow$ `GameLoginScene` (`Login.GameLoginScene`) $\rightarrow$ `StartGameScene` (Chọn Server) $\rightarrow$ `RoleCreateScene` (nếu tạo mới nhân vật) $\rightarrow$ `HomeScene` (`Home.HomeScene`).

---

## Phần 2: Cơ chế nạp tài nguyên & Dựng giao diện ở từng Scene

### 1. Màn hình Đăng nhập & Chọn Server (`GameLoginScene.lua`)
- **Nạp tài nguyên & Thành phần giao diện:**
  - Gọi layer nền chung qua `Common.StartPageBgLayer` (dân dụng cho cả màn hình chờ và đăng nhập) (`GameLoginScene.lua`, dòng 25-27).
  - Khởi tạo giao diện nhập tài khoản/mật khẩu (nếu là channel `mqkk`) với các ô nhập liệu (EditBox) `mEmailEditBox`, `mPswEditBox` và các nút điều hướng (Đăng nhập, Đăng ký, Quên mật khẩu) (`GameLoginScene.lua`, dòng 99-232).
- **Cơ chế căn chỉnh:**
  - Sử dụng các hàm tiện ích `Adapter.AutoPos()`, `Adapter.MinScale`, `Adapter.AutoScaleX` để scale vị trí và kích thước linh hoạt theo độ phân giải thiết bị (`GameLoginScene.lua`, dòng 114, 115, v.v.).

### 2. Màn hình Sảnh chính (`HomeScene.lua`)
- **Quá trình dựng các Layer:**
  - **Parallax Stage (`mParallaxNode`):** Tạo hiệu ứng chiều sâu đa lớp cho không gian nền (mây, núi xa, sương mù, núi gần, cây cối, hàng rào) (`HomeScene.lua`, dòng 480-575).
  - **Layer chức năng & HUD:**
    - `mLeftLayer`: Chứa các nút chức năng bên trái và khung chat thu gọn `Chat.ChatLayer` (`HomeScene.lua`, dòng 762-817).
    - `mBottomLayer`: Chứa thanh menu đáy (出战 - Xuất战, Hệ thống, 寻玉 - Tìm ngọc, Công hội, Bệ, Đội ngũ) và thanh tiến trình kinh nghiệm (EXP ProgressBar) (`HomeScene.lua`, dòng 820-1120).
    - `mRightLayer`: Chứa danh sách nút bên phải (Nhiệm vụ hằng ngày, Cửa hàng bí mật, Shop, v.v.) và nút hiển thị tính năng mở theo cấp độ tiếp theo (`HomeScene.lua`, dòng 1125-1390).
    - `mTopLayer`: HUD phía trên chứa các nút sự kiện, bảng xếp hạng, nạp thẻ, hoạt động 7 ngày, v.v. (`HomeScene.lua`, dòng 1395-1750).
    - `mPlayerInfoLayer`: Hiển thị thông tin nhân vật, Avatar, thanh lực chiến (FAP), thể lực (VIT),耐力 (STA), Kim cương, Vàng và cấp độ (`HomeScene.lua`, dòng 1755-1880).
- **Nạp `.plist` vào bộ nhớ:**
  - Quản lý qua bảng `cacheTextureList` bao gồm các file texture/plist như `home_plist_day.plist/png`, `home_main_btn_day.plist/png`, và `homeNaviBtn.plist/png` (hoặc chuyển đổi theo chế độ Ngày/Đêm, Giáng sinh, Năm mới) được nạp thông qua `cc.SpriteFrameCache:getInstance():addSpriteFrames()` và `shareTextureCache:addImage()` (`HomeScene.lua`, dòng 28-65, 340-365).

---

## Phần 3: Cấu trúc Giao thức Mạng (Network Protocol & Packets)

### 1. Cơ chế truyền tin
- **Phương thức:** Game sử dụng **HTTP POST** thông qua Cocos2d-x `cc.XMLHttpRequest` nhị phân (`cc.XMLHTTPREQUEST_RESPONSE_BLOB`) để giao tiếp với server (`HttpClient.lua`, dòng 190-205).
- **Module mạng chính:** Nằm tại thư mục `assets/src/Network/`, bao gồm các file cốt lõi:
  - `HttpClient.lua`: Quản lý hàng đợi request (`RequestQueue`), đóng gói JSON, xử lý phản hồi và mã lỗi hệ thống.
  - `ServerMessage.lua`: Định nghĩa từ điển mã lỗi trả về từ server (từ `0` đến các mã lỗi âm như `-1101` Session hết hạn, `-1102` Khóa tài khoản, v.v.).
  - `Data/NetworkResData.lua`: Quản lý lưu trữ cache dữ liệu người chơi, Avatar, GuildAvatar, TimeTick, và tài nguyên rơi ra (drop items).

### 2. Các gói tin khởi tạo bắt buộc
- **Cấu trúc dữ liệu gửi chung (`HttpRequest` trong `HttpClient.lua`, dòng 135-165):**
  ```json
  {
    "PartnerId": "string",
    "ServerId": 0,
    "Session": "string",
    "PlayerId": "string",
    "GameVersionId": "string",
    "ResourceVersionName": "string",
    "MAC": "string",
    "IDFA": "string",
    "ModuleName": "string",
    "MethodName": "string",
    "Data": {},
    "ExtensionString": {
      "GuideInfo": [],
      "APPError": null
    },
    "SendTick": 1234567890
  }
  ```
- **Các gói tin khởi tạo quan trọng:**
  - **Account Auth / Login Request:** Gọi qua `AccountManage:requestLogin` để xác thực tài khoản và nhận `UserID`.
  - **Server List:** Lấy qua `API/ServerList_Client.ashx` (được định nghĩa trong `main.lua` qua `ManageCenter`).
  - **User Profile / Player Data:** Được đồng bộ qua các gói phản hồi khởi tạo (`response.Value`) khi đăng nhập vào game hoặc qua các module Player/Avatar.

### 3. Chiến lược giả lập (Mock Hook) cho Web Shim
- **Điểm ngắt (Hook Points) trong Lua:**
  1. **Hàm `HttpRequest(moduleName, methodName, dValue, callback, isLogin, guideInfo)`** tại `Network/HttpClient.lua` (dòng 115). Đây là điểm tập trung toàn bộ các request game gửi đi.
  2. **Xử lý phản hồi (Response Handler):** Tại sự kiện `onResponse` của `cc.XMLHttpRequest` (`HttpClient.lua`, dòng 205-320).
- **Chiến lược Shim:**
  - Intercept (chặn) trực tiếp tại hàm `HttpRequest` trong Lua.
  - Kiểm tra cặp `moduleName` và `methodName` (ví dụ: `Player.Login`, `Player.GetInfo`, `OnlineReward.OnlineRewardInfo`, v.v.).
  - Trả về trực tiếp một table JSON giả lập (`response`) với `Status = 0` cùng dữ liệu mặc định (PlayerId, Tên, Cấp độ, Kim cương, Vàng, Thể lực, Danh sách tướng) thông qua `callback(response)` mà không cần thực hiện kết nối mạng thực tế tới server gốc.
