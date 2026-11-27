# ĐẶC TẢ GIAO THỨC MẠNG & CẤU TRÚC GÓI TIN CLIENT-SERVER

Dokument này cung cấp đặc tả chi tiết về cấu trúc HTTP Request, HTTP Response, các gói tin khởi động, cơ chế mã hóa/ký tên và chiến lược lưu trữ cache dựa trên mã nguồn thực tế của trò chơi *InuYasha*.

---

## 1. Cấu trúc gói tin HTTP gửi đi (`HttpRequest`)

### 1.1. URL Endpoint & Server URL Format
- **Server URL Format**: Lấy từ thông tin server đã lưu (`LocalData:getLoginServer()`), ghép với đuôi mặc định `__PAGE_NAME`.
  - Đường dẫn file: `Network/HttpClient.lua` (dòng 23-25, 143)
  - Endpoint mặc định: `__PAGE_NAME = "/client.aspx"`
  - Cấu trúc URL hoàn chỉnh: `[ServerUrl]/client.aspx` (Ví dụ: `http://game.server.com:8080/client.aspx`)
- **SDK Passport URL Format** (Dùng cho đăng ký/đăng nhập/SDK tại `Login/AccountManage.lua` và `Login/AccountManageEx.lua`):
  - Base URL: `http://passport.moqikaka.com` hoặc `http://192.168.1.226:8889/v2`
  - Các API endpoints:
    - Đăng ký: `{__OnlineSDKAddr}/sdk/Register?email=%s&pwd=%s&phone=%s&appid=%d&udid=%s` (hoặc `account` thay vì `email` ở bản Ex).
    - Đăng nhập: `{__OnlineSDKAddr}/sdk/login?email=%s&pwd=%s&appid=%d`
    - Quick Login / Default: `{__OnlineSDKAddr}/sdk/Default?udid=%s&appid=%d`

### 1.2. HTTP Header, Content-Type & Cơ chế Ký tên (Sign)
- **HTTP Method**: 
  - Game Server (`HttpClient.lua`): `POST` (Sử dụng `cc.XMLHttpRequest` với `responseType = cc.XMLHTTPREQUEST_RESPONSE_BLOB`).
  - SDK Server (`AccountManage.lua`): `GET` (Sử dụng `cc.XMLHTTPREQUEST_RESPONSE_STRING` / `JSON`).
- **Content-Type**: Mặc định của `cc.XMLHttpRequest` (POST JSON string payload).
- **Cơ chế ký tên (`sign` / MD5 / Token / PartnerId)**:
  - **SDK Request Sign** (`AccountManage.lua` dòng 49-62):
    1. Trích xuất toàn bộ query string từ URL (từ sau ký tự `?`).
    2. Mã hóa chuỗi query bằng `CommunicationDataEncodeClass` (Key mặc định hoặc `LoginKey` của platform).
    3. Chuyển đổi kết quả (loại bỏ `\r\n`).
    4. Tạo chữ ký MD5 dạng hex: `signString = MD5.sumhexa(signString, false)`.
    5. Gắn thêm vào cuối URL: `&sign=<signString>`.
  - **Game Server Request Sign** (`StartGameScene.lua` dòng 496-515):
    - Khi lấy danh sách server (`ServerList_Client.ashx`):
      `encryptedString = MD5.sumhexa(PartnerID .. GameVersionID .. RandNum .. LoginKey)`
    - Khi vào game (`requestEnterGame`):
      `encryptedString = MD5.sumhexa(PartnerID .. ServerID .. PlayerId .. RandNum .. LoginKey)`

### 1.3. JSON Envelope Payload (`HttpRequest` Body)
Toàn bộ request gửi qua `HttpClient.lua` (dòng 152-177) được đóng gói dưới dạng một đối tượng JSON với cấu trúc chuẩn sau:

```json
{
  "PartnerId": "string",       // ID đối tác phát hành (hoặc UserLoginInfo.PartnerId nếu PartnerId == 1121)
  "ServerId": 123,             // ID máy chủ hiện tại
  "Session": "string",         // Session ID của người chơi (trống nếu là request đăng nhập)
  "PlayerId": "string",        // ID người chơi (trống nếu chưa khởi tạo)
  "GameVersionId": "string",   // Phiên bản game (lấy từ LocalData hoặc IPlatform)
  "ResourceVersionName": "string", // Tên phiên bản tài nguyên
  "MAC": "string",             // Địa chỉ MAC thiết bị
  "IDFA": "string",            // IDFA / Device UUID
  "ModuleName": "string",      // Tên module (ví dụ: "Player")
  "MethodName": "string",      // Tên phương thức (ví dụ: "Login", "GetInitData")
  "Data": {},                  // Table chứa các tham số riêng của method (truyền vào dưới dạng Array/Table)
  "ExtensionString": {
    "GuideInfo": [             // Dữ liệu新手引导 (Newbie Guide) cần đồng bộ
      {
        "GuideId": 123,
        "Ordinal": 1
      }
    ],
    "APPError": []             // Thông tin lỗi client thu thập được
  },
  "SendTick": 123456789        // Timick hiện tại từ NetworkResData
}
```

---

## 2. Cấu trúc gói tin phản hồi từ Server (`HttpResponse`)

### 2.1. Envelope Chung
Mọi phản hồi từ Game Server (`HttpClient.lua` dòng 203) tuân theo cấu trúc bọc (envelope):
- **Status**: Mã trạng thái (`0` là thành công; các mã khác tương ứng với `ServerMessage.lua`).
- **Value**: Dữ liệu payload chính (có thể là table, string hoặc số tùy method).
- **Avatar**: (Tùy chọn) Dữ liệu cập nhật nhanh trạng thái nhân vật (`NetworkResData:updateAvatar`).
- **GuildAvatar**: (Tùy chọn) Dữ liệu cập nhật nhanh bang hội (`NetworkResData:updateGuildAvatar`).
- **TimeTick**: (Tùy chọn) Đồng hồ thời gian server (`NetworkResData:updateTimeTick`).

### 2.2. Định dạng dữ liệu các Request trọng yếu giai đoạn khởi động

#### a. Đăng nhập tài khoản (`/sdk/login` hoặc `AccountManage:requestLogin`)
- **Đường dẫn file**: `Login/AccountManage.lua` (dòng 71-82)
- **Cấu trúc phản hồi JSON Mock**:
```json
{
  "State": 1,
  "Message": "成功",
  "Result": {
    "UserID": "UID_100862024",
    "Token": "mock_token_abc123xyz",
    "Session": "mock_session_string_789",
    "PartnerId": "99"
  }
}
```

#### b. Danh sách Server (`ServerList_Client.ashx` qua `StartGameScene.lua`)
- **Đường dẫn file**: `Login/StartGameScene.lua` (dòng 550-590)
- **Cấu trúc phản hồi JSON Mock**:
```json
{
  "Code": 0,
  "Message": "成功",
  "Data": {
    "ServerHistory": [101, 102],
    "Server": [
      {
        "ServerID": 101,
        "ServerName": "S1-InuYasha",
        "ServerUrl": "http://s1.ynqyc.moqikaka.com",
        "ServerState": 1,
        "ServerHeat": 3
      }
    ],
    "Resource": {
      "Url": "http://res.ynqyc.moqikaka.com/res/",
      "ResourceVersionName": "1.0.1"
    },
    "UserInfo": {
      "UserID": "UID_100862024",
      "PartnerId": "99"
    },
    "Notice": "Chào mừng đến với thế giới Khuyển Dạ Xoa!"
  }
}
```

#### c. Đăng nhập / Tạo nhân vật (`Player/Login` & `Player/NewPlayer`)
- **Đường dẫn file**: `Login/StartGameScene.lua` (dòng 610-630)
- **Cấu trúc phản hồi JSON Mock (Player/Login - Thành công)**:
```json
{
  "Status": 0,
  "Msg": "成功",
  "TimeTick": 1600000000,
  "Value": {
    "PlayerId": "PID_888888",
    "PlayerName": "InuYashaFan",
    "Lv": 15,
    "Vip": 3,
    "Diamond": 8888,
    "Gold": 999999,
    "IsNewPlayer": 0,
    "LastLoginTime": 1599999000,
    "Session": "session_token_active_xyz"
  }
}
```

#### d. Khởi tạo dữ liệu người chơi (`Player/GetInitData` & `Player/GetInfo`)
- **Đường dẫn file**: `Login/StartGameScene.lua` (dòng 640-660), `Data/NetworkResData.lua` (dòng 23-45)
- **Cấu trúc phản hồi JSON Mock (`Player/GetInitData` Value)**:
```json
{
  "PlayerInfo": {
    "PlayerId": "PID_888888",
    "PlayerName": "InuYashaFan",
    "Lv": 15,
    "Diamond": 8888,
    "Gold": 999999,
    "VIT": 120,
    "STA": 20
  },
  "HeroInfo": [
    {
      "Id": "H_01",
      "HeroModelId": 1101,
      "Lv": 15,
      "Step": 1,
      "HP": 5000,
      "AP": 1200,
      "DEF": 400
    }
  ],
  "EquipInfo": [],
  "TreasureInfo": [],
  "GoodsPropsInfo": [
    {
      "Id": "G_01",
      "GoodsModelId": 16050001,
      "Num": 99
    }
  ],
  "SlotInfo": [
    {
      "SlotId": 1,
      "HeroId": "H_01",
      "HeroModelId": 1101
    }
  ],
  "BagInfo": [
    {
      "BagModelId": 1001,
      "Size": 100,
      "ExpandNum": 0
    }
  ]
}
```

#### e. Nhịp đồng hồ và sự kiện (`OnlineReward/OnlineRewardInfo`, `TimeTick`)
- Được đồng bộ định kỳ qua trường `TimeTick` ở envelope chung hoặc qua thông tin Avatar heartbeat (`SyncAvatarInfoRequest`).

---

## 3. Cơ chế lưu trữ và Cache trong Client (`NetworkResData.lua`)

`Data/NetworkResData.lua` đóng vai trò là Central Data Store (In-memory Cache) quản lý toàn bộ trạng thái tài nguyên của người chơi:
- **Cấu trúc lưu trữ In-memory**:
  - Lưu trữ dưới dạng các table Lua toàn cục trong đối tượng `NetworkResData`: `mPlayerInfo`, `mHeroList`, `mEquipList`, `mTreasureList`, `mGoodsList`, `mFormationInfo`, `mSkillList`, `mModuleInfo`, v.v.
- **Cơ chế phân phối và cập nhật**:
  - **Avatar Synchronization**: Khi bất kỳ HTTP Response nào trả về trường `Avatar` hoặc `GuildAvatar`, hàm `NetworkResData:updateAvatar()` / `updateGuildAvatar()` sẽ tự động cập nhật delta vào kho cache và bắn thông báo (`Notification:postNotification`) tới các UI Scene đang lắng nghe (`EventsName`).
  - **Drop Additions**: Các gói rơi vật phẩm (`BaseGetResource`, `ChiceResource`, `ExtraGetResource`) được tự động phân tích và nhét vào kho tương ứng thông qua `NetworkResData:addDropToResData()`.
  - **Player Reset/Logout**: Xóa toàn bộ cache thông qua `NetworkResData:clearPlayerCacheInfo()`.

---

## 4. Mẫu JSON Mock Hoàn Chỉnh cho `NetworkHook.js`

Dưới đây là tập hợp JSON mock hoàn chỉnh cho các giai đoạn khởi động quan trọng, có thể trả về trực tiếp thông qua hook mạng (`NetworkHook.js`):

### Mock 1: Response cho `/sdk/login` (Account Login)
```json
{
  "State": 1,
  "Message": "成功",
  "Result": {
    "UserID": "mock_uid_12345",
    "Token": "mock_token_success",
    "Session": "mock_session_active",
    "PartnerId": "99"
  }
}
```

### Mock 2: Response cho Server List (`ServerList_Client.ashx`)
```json
{
  "Code": 0,
  "Message": "成功",
  "Data": {
    "ServerHistory": [1],
    "Server": [
      {
        "ServerID": 1,
        "ServerName": "S1-MockServer",
        "ServerUrl": "http://127.0.0.1:8080",
        "ServerState": 1,
        "ServerHeat": 3
      }
    ],
    "Resource": {},
    "UserInfo": {
      "UserID": "mock_uid_12345",
      "PartnerId": "99"
    }
  }
}
```

### Mock 3: Response cho `Player/Login` (Enter Game)
```json
{
  "Status": 0,
  "Msg": "成功",
  "TimeTick": 1600000000,
  "Value": {
    "PlayerId": "mock_pid_999",
    "PlayerName": "HookMaster",
    "Lv": 50,
    "Vip": 10,
    "Diamond": 999999,
    "Gold": 99999999,
    "IsNewPlayer": 0,
    "LastLoginTime": 1600000000,
    "Session": "mock_session_active"
  }
}
```

### Mock 4: Response cho `Player/GetInitData` (Get Initial Data)
```json
{
  "Status": 0,
  "Msg": "成功",
  "Value": {
    "PlayerInfo": {
      "PlayerId": "mock_pid_999",
      "PlayerName": "HookMaster",
      "Lv": 50,
      "Vip": 10,
      "Diamond": 999999,
      "Gold": 99999999,
      "VIT": 150,
      "STA": 20
    },
    "HeroInfo": [
      {
        "Id": "hero_mock_1",
        "HeroModelId": 1101,
        "Lv": 50,
        "Step": 5,
        "HP": 99999,
        "AP": 9999,
        "DEF": 9999
      }
    ],
    "EquipInfo": [],
    "TreasureInfo": [],
    "GoodsPropsInfo": [],
    "SlotInfo": [
      {
        "SlotId": 1,
        "HeroId": "hero_mock_1",
        "HeroModelId": 1101
      }
    ],
    "BagInfo": [
      {
        "BagModelId": 1001,
        "Size": 200,
        "ExpandNum": 0
      }
    ],
    "ModulesInfo": []
  }
}
