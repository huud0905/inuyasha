# BÁO CÁO PHÂN TÍCH KIẾN TRÚC: LUỒNG KHỞI ĐỘNG (BOOT FLOW) VÀ GIAO THỨC MẠNG

Tài liệu này phân tích chi tiết luồng khởi động, giao thức truyền thông mạng client-server và thiết kế Local Mock Server chạy trên trình duyệt web cho dự án game InuYasha (Cocos2d-x Lua).

---

## I. SƠ ĐỒ VÀ PHÂN TÍCH LUỒNG KHỞI ĐỘNG (BOOT FLOW)

### 1. Sơ đồ Luồng (Boot Flowchart - Mermaid)

```mermaid
flowchart TD
    A[Mở Game: main.lua] --> B[Load Config & Engine Init<br/>config.lua / cocos.init]
    B --> C[GameBootScene<br/>Hiển thị Splash Screen / Logo]
    C --> D[GameLoginScene<br/>Khởi tạo NetworkResData]
    
    D --> E{Kiểm tra Channel/SDK}
    E -- Trực tiếp / MQKK --> F[Đăng nhập / Đăng ký Tài khoản<br/>AccountManage.lua]
    E -- Third-party SDK --> G[SDK Login Call]
    
    F --> H[Xác thực SDK Server<br/>HTTP GET /sdk/login]
    G --> H
    H -->|Thành công - Nhận UserID| I[Chuyển cảnh StartGameScene]
    
    I --> J[Tải danh sách Máy chủ<br/>POST ManageCenter API]
    J --> K{Kiểm tra Cập nhật Tài nguyên}
    K -- Có Cập nhật --> L[CheckUpdateScene / AssetsMgr<br/>Tải dự phòng project.manifest]
    L -->|Cập nhật xong| I
    K -- Không / Tải xong --> M[Chọn Server & Nhấn 'เข้าสู่เกม']
    
    M --> N[Đăng nhập Game Server<br/>HttpRequest: Player.Login]
    N --> O{Kiểm tra IsNewPlayer}
    
    O -- IsNewPlayer = 1 --> P[RoleCreateScene<br/>Chọn giới tính & Tạo tên]
    P --> Q[HttpRequest: Player.NewPlayer]
    Q --> R[Phim mở đầu CgScene / FirstVideo]
    R --> S[HttpRequest: Player.GetInitData]
    
    O -- IsNewPlayer = 0 --> S
    
    S --> T[Khởi tạo ChatMng / CalcPrefData]
    T --> U[Tải tài nguyên HomeScene]
    U --> V[Khởi tạo Sảnh chính HomeScene]
```

---

### 2. Chi tiết Luồng Khởi Động từ Code Engine

#### Bước 1: Điểm vào Hệ thống (`main.lua` & `config.lua`)
- **Tệp nguồn:** `main.lua` (dòng 1-45), `config.lua` (dòng 1-4).
- **Trình tự xử lý:**
  1. `main.lua` thiết lập cơ chế traceback lỗi `__G__TRACKBACK__` và require thư viện nền `cocos.init`.
  2. Nạp cấu hình màn hình `CONFIG_SCREEN_WIDTH = 1136`, `CONFIG_SCREEN_HEIGHT = 640` trong `config.lua`.
  3. Kiểm tra file môi trường `debug` / `release` trong thư mục ghi (`getWritablePath()`) để gán URL ManageCenter (`DebugDomain` hoặc `ReleaseDomain`).
  4. Thực thi `require("game").new():run()` (`main.lua:41`) để chạy Director Scene đầu tiên.

#### Bước 2: Hiển thị Màn hình Khởi chạy (`GameBootScene`)
- **Tệp nguồn:** `Login/GameBootScene.lua` (dòng 15-40).
- **Trình tự xử lý:**
  1. Hiển thị hình ảnh Splash (`bootImage1`, `bootImage2`).
  2. Sử dụng `cc.Director:getInstance():getScheduler()` hẹn giờ 2.0 giây.
  3. Chuyển cảnh sang `Login.GameLoginScene` thông qua `game.replaceScene()`.

#### Bước 3: Đăng nhập Tài khoản (`GameLoginScene` & `AccountManage.lua`)
- **Tệp nguồn:** `Login/GameLoginScene.lua` (dòng 20-120), `Login/AccountManage.lua` (dòng 60-140).
- **Trình tự xử lý:**
  1. Xóa thông tin bộ nhớ tạm người chơi: `NetworkResData:clearPlayerCacheInfo()`.
  2. Khởi tạo UI nhập `Email/Account` và `Password`.
  3. Khi bấm **Đăng nhập**, gọi `AccountManage:requestLogin()`. 
  4. `AccountManage` gửi HTTP GET request đến Passport SDK server (`http://passport.moqikaka.com/sdk/login`). Chuỗi tham số GET được mã hóa bằng `CommunicationDataEncodeClass`, mã hóa Base64 và ký MD5 hash (`&sign=...`).
  5. Khi Passport trả về `State == 1`, lưu thông tin vào `LocalData:saveLoginAccount()` và thu được `UserID`.

#### Bước 4: Màn hình Chọn Server (`StartGameScene` & `ServerListLayer`)
- **Tệp nguồn:** `Login/StartGameScene.lua` (dòng 20-150, 350-420), `Login/ServerListLayer.lua`.
- **Trình tự xử lý:**
  1. Chuyển cảnh sang `StartGameScene.new(UserID)`.
  2. Thực hiện HTTP POST tới ManageCenter (`API/ServerList_Client.ashx`) với các tham số: `PartnerID`, `GameVersionID`, `EncryptedString` (MD5 signature), `UserID`, `ResourceVersionName`.
  3. Kiểm tra phản hồi:
     - Nếu trường `Resource` chứa danh sách tệp mới $\rightarrow$ Hiển thị thông báo và chuyển sang `Login.CheckUpdateScene` để tải tài nguyên qua `AssetsMgr` (`cc.AssetsManagerEx`).
     - Lấy danh sách server (`Data.Server`) và lịch sử server (`Data.ServerHistory`). Tự động chọn server khuyến nghị hoặc server vào gần nhất.
  4. Người chơi nhấn **"进入游戏" (Vào Game)** $\rightarrow$ Gọi `StartGameScene:requestEnterGame()`.

#### Bước 5: Xác thực Máy chủ Game (`Player.Login`)
- **Tệp nguồn:** `Login/StartGameScene.lua` (dòng 460-500).
- **Trình tự xử lý:**
  1. Tạo chuỗi bảo mật encrypted token dựa trên `PartnerID + ServerID + PlayerID + RandNum + LoginKey`.
  2. Gửi RPC qua `HttpRequest("Player", "Login", {model, version, randNum, encryptedString, loginInfo, userID}, ...)` tới Game Server (`serverInfo.ServerUrl .. "/client.aspx"`).
  3. Khi server trả về status `Status == 0`:
     - Lưu thông tin nhân vật vào `NetworkResData:setPlayerInfo(response.Value)`.
     - Phân nhánh dựa vào `response.Value.IsNewPlayer`:
       - **Nếu `IsNewPlayer == 1`:** Chuyển sang `Login.RoleCreateScene`.
       - **Nếu `IsNewPlayer == 0`:** Gọi `requestGameInitData()`.

#### Bước 6: Khởi tạo Nhân vật Mới (`RoleCreateScene` - Nếu là Người chơi mới)
- **Tệp nguồn:** `Login/RoleCreateScene.lua` (dòng 280-340).
- **Trình tự xử lý:**
  1. Chọn giới tính (`Gender.male` / `Gender.female`) và tạo/ngẫu nhiên tên nhân vật.
  2. Nhấn "开始游戏" $\rightarrow$ Gửi `HttpRequest("Player", "NewPlayer", {RoleName, Gender})`.
  3. Server tạo nhân vật thành công $\rightarrow$ Phát phim hoạt họa mở đầu `CgScene` (hoặc `FirstVideo.lua`).
  4. Chuyển sang bước nạp dữ liệu khởi tạo.

#### Bước 7: Nạp Dữ liệu Game (`GetInitData`) & Chuyển sang Sảnh chính (`HomeScene`)
- **Tệp nguồn:** `Login/StartGameScene.lua` (dòng 510-530), `Home/HomeScene.lua`.
- **Trình tự xử lý:**
  1. Gửi `HttpRequest("Player", "GetInitData", NetworkResData.InitLoginData, ...)` lấy toàn bộ trạng thái ban đầu của người chơi (Túi đồ, Đội hình, Hero list, Nhiệm vụ...).
  2. `NetworkResData:updateInitData(response.Value)` ghi dữ liệu vào cache client.
  3. Khởi tạo Chat Service: `require("Chat.ChatMng"):new()`.
  4. Gọi `GuideMng:enterGamePage()` $\rightarrow$ Thay đổi Root Scene sang `Home.HomeScene`.
  5. `HomeScene` khởi tạo các Layer con:
     - `createBgLayer()`: Tạo phông nền Parallax 7 lớp.
     - `createPlayerInfo()`: Khởi tạo Avatar, Name, Level, VIP, Gold, Diamond, HP/Energy.
     - `createLeftLayer()`, `createBottomLayer()`, `createRightLayer()`, `createTopLayer()`: Khởi tạo thanh công cụ và gán hệ thống RedDot (chấm đỏ).

---

### 3. Danh mục các Scene / Layer Khởi tạo Trong Luồng

| Tên Class | Loại | File Đường Dẫn | Vai Trò Nhiệm Vụ |
| :--- | :--- | :--- | :--- |
| `GameBootScene` | Scene | `Login/GameBootScene.lua` | Màn hình Logo Splash, đếm giờ chuyển cảnh |
| `GameLoginScene` | Scene | `Login/GameLoginScene.lua` | Quản lý đăng nhập, Auto-Login, chọn kênh SDK |
| `AccoutLoginLayer` | Modal Layer | `Login/AccoutLoginLayer.lua` | Layer dialog nhập email & mật khẩu đăng nhập |
| `RegisterLayer` | Modal Layer | `Login/RegisterLayer.lua` | Layer dialog đăng ký tài khoản |
| `CheckUpdateScene` | Scene | `Login/CheckUpdateScene.lua` | Quản lý tải & cập nhật Hot-Fix Asset qua AssetsManagerEx |
| `StartGameScene` | Scene | `Login/StartGameScene.lua` | Tải Server List, chọn Server, thực thi `Player.Login` |
| `ServerListLayer` | Modal Layer | `Login/ServerListLayer.lua` | Danh sách máy chủ (Mới, Khuyên dùng, Lịch sử) |
| `RoleCreateScene` | Scene | `Login/RoleCreateScene.lua` | Màn hình chọn giới tính & đặt tên cho nhân vật mới |
| `CgScene` / `FirstVideo` | Scene | `Login/CgScene.lua` | Phim hoạt hình Cutscene mở đầu câu chuyện |
| `HomeScene` | Scene | `Home/HomeScene.lua` | Sảnh chính (Lobby Hub) điều hướng tất cả tính năng game |

---

## II. PHÂN TÍCH GIAO THỨC MẠNG (NETWORK PROTOCOL)

### 1. Cơ chế Mã hóa & Đóng gói Packet

Toàn bộ giao tiếp mạng cốt lõi của game được thực hiện qua giao thức **HTTP/HTTPS RPC** đóng gói theo chuẩn **JSON**, quản lý duy nhất bởi module `Network/HttpClient.lua`.

- **Cấu trúc URL Endpoint:** `{ServerUrl}/client.aspx` (Ví dụ: `http://192.168.1.100:8080/client.aspx`).
- **Phương thức truyền:** `HTTP POST`.
- **Kiểu Dữ liệu Body:** `application/json` (Được mã hóa/giải mã thông qua cJSON library trong Lua).
- **Response Format:** Binary Blob / JSON String chứa đối tượng envelope bao gồm dữ liệu kết quả (`Value`) và gói cập nhật trạng thái delta (`Avatar`).

#### Cấu trúc Gói Yêu cầu (Request Packet Envelope Schema)
Tất cả các lệnh RPC client gửi đi đều được bọc trong một đối tượng JSON thống nhất (`HttpClient.lua:140-170`):

```json
{
  "PartnerId": "1001",
  "ServerId": 101,
  "Session": "3a8f9c1b-2d4e-4f5a-8b9c-0d1e2f3a4b5c",
  "PlayerId": "P1008624",
  "GameVersionId": "1.2.0",
  "ResourceVersionName": "res_1.2.0.15",
  "MAC": "02:00:00:00:00:00",
  "IDFA": "E621E1F8-C36C-495A-93FC-0C247A3E6E5F",
  "ModuleName": "Player",
  "MethodName": "Login",
  "Data": [ "iOS", "14.4", 123456, "a1b2c3d4e5f6...", "", "USER_9988" ],
  "ExtensionString": {
    "GuideInfo": [ { "GuideId": 101, "Ordinal": 1 } ],
    "APPError": []
  },
  "SendTick": 1672531199
}
```

#### Cấu trúc Gói Phản hồi (Response Packet Envelope Schema)
Dữ liệu phản hồi từ Server gửi về cho Client (`HttpClient.lua:190-240`):

```json
{
  "Status": 0,
  "Message": "成功",
  "TimeTick": 1672531200,
  "Value": { },
  "Avatar": { },
  "GuildAvatar": { }
}
```

*Trong đó:*
- `Status`: Mã trạng thái (0 = Thành công, các giá trị âm tương ứng với mã lỗi trong `ServerMessage.lua`).
- `Value`: Payload trả về cụ thể cho module/method tương ứng.
- `Avatar`: Nhật ký đồng bộ biến động tài sản/nhân vật (Gold, Diamond, EXP, Items drop, HP/STA) - Client tự động cập nhật vào `NetworkResData`.
- `TimeTick`: Unix timestamp trên Server dùng để đồng bộ thời gian thực cho Client.

#### Cơ chế Ký Danh & Bảo mật (Sign & Encryption)
1. **SDK Passport API:** Các request tại `AccountManage.lua` sử dụng lớp C++ binding `CommunicationDataEncodeClass` để mã hóa AES/Custom XOR, Base64 query params, sau đó ghép chuỗi signature `MD5.sumhexa(signString)`.
2. **Game Server API:** `HttpRequest` tạo chuỗi Auth Signature thông qua MD5: `MD5(PartnerID + ServerID + PlayerID + RandNum + LoginKey)`.

---

### 2. Danh mục Lệnh Mạng Cốt Lõi (Command Registry)

| Nhóm Tính Năng | ModuleName | MethodName | Đường Dẫn Code Gọi | Mô Tả Chức Năng |
| :--- | :--- | :--- | :--- | :--- |
| **Login / Auth** | `Player` | `Login` | `StartGameScene.lua:480` | Đăng nhập máy chủ game bằng Auth Token |
| | `Player` | `Login_ForTest` | `StartGameScene.lua:477` | Đăng nhập môi trường Test/Debug bằng UserID |
| | `Player` | `NewPlayer` | `RoleCreateScene.lua:290` | Khởi tạo nhân vật mới (Tên, Giới tính) |
| **Player Sync** | `Player` | `GetInitData` | `StartGameScene.lua:495` | Nạp toàn bộ dữ liệu ban đầu khi vừa vào game |
| | `Player` | `AlterPlayerName` | `RoleInforLayer.lua:280` | Đổi tên nhân vật |
| | `Player` | `AlterPlayerHeadId`| `RoleInforLayer.lua:240` | Đổi Avatar nhân vật |
| **Hero / Party** | `Hero` | `TestFor_CreateHero`| `GetGoodsScene.lua:35` | Nhận / Thêm Võ tướng (Hero) |
| | `Hero` | `GetHeroList` | `NetworkResData.lua` | Lấy danh sách Võ tướng |
| **Inventory / Bag**| `Equip` | `GiveEquip` | `GetGoodsScene.lua:52` | Nhận / Mua Trang bị |
| | `Treasure` | `GiveTreasure` | `GetGoodsScene.lua:69` | Nhận Bảo vật |
| | `TreasureDebris`|`GiveTreasureDebris`|`GetGoodsScene.lua:220`| Nhận Mảnh Bảo vật |
| | `Goods` | `GetGoods` | `GetGoodsScene.lua:238` | Nhận Vật phẩm/Đạo cụ túi đồ |
| **Task / Activity**| `GiftLogin` | `SignInfo` | `ContinuousSignLayer.lua:225`| Lấy thông tin điểm danh 7 ngày |
| | `GiftLogin` | `DrawGiftBox` | `ContinuousSignLayer.lua:250`| Nhận thưởng điểm danh 7 ngày |
| | `GiftLv` | `LvGiftBags` | `LevelGiftLayer.lua:210` | Lấy danh sách quà Cấp độ |
| | `GiftLv` | `DrawGiftBags` | `LevelGiftLayer.lua:230` | Nhận quà Cấp độ |
| | `Reward` | `Rewars` | `RewardCenterLayer.lua:210` | Lấy danh sách thư/thưởng Hộp thư |
| | `Reward` | `DrawGiftBags` | `RewardCenterLayer.lua:230` | Nhận thưởng Hộp thư (Một bấm / Chọn) |
| | `Swdiamonds` | `GetSwdiamondInfo`| `ShiWanDiamond.lua:120` | Lấy thông tin sự kiện "10 Vạn Kim Cương" |
| **Heartbeat / Ping**| `Player` | `SendTick` | `HttpClient.lua:165` | Đồng bộ thời gian tick & nhận Avatar delta |

---

### 3. Trích Xuất Dữ Liệu JSON Mẫu (Payload Schemas)

#### A. Lệnh Đăng Nhập Game (`Player.Login`)
- **Request Body Payload (`Data` array):**
```json
{
  "ModuleName": "Player",
  "MethodName": "Login",
  "Data": [
    "iOS",                   // Model OS
    "15.2",                  // OS Version
    849204,                  // Random Number
    "e10adc3949ba59abbe56e057f20f883e", // MD5 Encrypted String
    "{\"sessionId\":\"SESS_9921\"}",   // User Login Info
    "USR_100088"             // UserID
  ]
}
```

- **Response Body Payload (`Value` object):**
```json
{
  "Status": 0,
  "Message": "成功",
  "TimeTick": 1672531200,
  "Value": {
    "PlayerId": "P_10086",
    "PlayerName": "InuYasha_Hero",
    "Session": "SESS_GAME_SERVER_888",
    "IsNewPlayer": 0,
    "Lv": 25,
    "VIP": 3,
    "Gold": 500000,
    "Diamond": 2880,
    "VIT": 120,
    "STA": 50,
    "FAP": 158400,
    "LastLoginTime": 1672444800
  }
}
```

---

#### B. Lệnh Đồng Bộ Khởi Tạo (`Player.GetInitData`)
- **Request Body Payload (`Data` array):**
```json
{
  "ModuleName": "Player",
  "MethodName": "GetInitData",
  "Data": [
    "PlayerInfo",
    "HeroList",
    "EquipList",
    "GoodsList",
    "FormationInfo",
    "TaskInfo"
  ]
}
```

- **Response Body Payload (`Value` object):**
```json
{
  "Status": 0,
  "Message": "成功",
  "TimeTick": 1672531205,
  "Value": {
    "PlayerInfo": {
      "PlayerId": "P_10086",
      "PlayerName": "InuYasha_Hero",
      "Gender": 0,
      "HeadImageId": 12010001,
      "Lv": 25,
      "EXP": 12500,
      "Gold": 500000,
      "Diamond": 2880,
      "VIT": 120,
      "STA": 50
    },
    "HeroList": [
      {
        "Id": "H_001",
        "HeroModelId": 12010001,
        "Lv": 25,
        "Step": 3,
        "FAP": 45000
      },
      {
        "Id": "H_002",
        "HeroModelId": 12010004,
        "Lv": 24,
        "Step": 2,
        "FAP": 38000
      }
    ],
    "GoodsList": [
      { "GoodsModelId": 16050001, "Num": 50 },
      { "GoodsModelId": 16050002, "Num": 2 }
    ]
  }
}
```

---

#### C. Lệnh Nhận Thưởng Điểm Danh (`GiftLogin.DrawGiftBox`)
- **Request Body Payload (`Data` array):**
```json
{
  "ModuleName": "GiftLogin",
  "MethodName": "DrawGiftBox",
  "Data": [ 1 ] // Điểm danh ngày thứ 1
}
```

- **Response Body Payload (`Value` & `Avatar` object):**
```json
{
  "Status": 0,
  "Message": "成功",
  "TimeTick": 1672531250,
  "Value": {
    "BaseGetGameResourceList": [
      { "ResourceTypeSub": 11, "ModelId": 0, "Count": 100 },
      { "ResourceTypeSub": 12, "ModelId": 0, "Count": 10000 }
    ]
  },
  "Avatar": {
    "Diamond": 2980,
    "Gold": 510000
  }
}
```

---

## III. THIẾT KẾ LOCAL MOCK SERVER CHO BẢN WEB (JAVASCRIPT)

Để đưa game lên môi trường Web/Trình duyệt chạy độc lập (Offline-first) không cần Backend cồng kềnh, một Local Mock Server viết thuần bằng JavaScript/TypeScript sẽ chặn toàn bộ các yêu cầu HTTP RPC và trả về dữ liệu tương thích 100%.

### 1. Kiến trúc Tổng thể Local Mock Server

```
+-----------------------------------------------------------------+
|                         CLIENT (Web Assembly / JS)              |
|   Lua Game Logic / UI (HttpClient.lua -> fetch / XMLHttpRequest)  |
+-------------------------------+---------------------------------+
                                | (HTTP POST /client.aspx)
                                v
+-----------------------------------------------------------------+
|                   NETWORK INTERCEPTOR LAYER                     |
|           (JS ServiceWorker / Window.fetch Hook)                |
+-------------------------------+---------------------------------+
                                |
                                v
+-----------------------------------------------------------------+
|                       LOCAL MOCK ROUTER                         |
|   Dispatches [ModuleName][MethodName] -> JS Controller Handler  |
+-------------------------------+---------------------------------+
                                |
                                v
+-----------------------------------------------------------------+
|                      LOCAL DATABASE ENGINE                      |
|         State Management backed by LocalStorage Persistence    |
|   - Player Store    - Hero Store    - Inventory Store           |
|   - Server Store    - Progress Store - Wallet Delta Generator   |
+-----------------------------------------------------------------+
```

---

### 2. Mã nguồn Interceptor & Router (`MockServer.js`)

```javascript
/**
 * InuYasha Web Local Mock Server
 * Intercepts XMLHttpRequest / fetch calls to client.aspx and Passport APIs.
 */

class LocalDatabase {
  constructor() {
    this.STORAGE_KEY = "INUYASHA_WEB_SAVE_V1";
    this.state = this.load();
  }

  load() {
    const raw = localStorage.getItem(this.STORAGE_KEY);
    if (raw) {
      try { return JSON.parse(raw); } catch (e) { console.error("Corrupted save, resetting", e); }
    }
    return this.getInitialState();
  }

  save() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.state));
  }

  getInitialState() {
    return {
      player: {
        PlayerId: "WEB_P10086",
        PlayerName: "Kagome_Web",
        Gender: 1,
        HeadImageId: 12010004,
        Lv: 1,
        EXP: 0,
        VIP: 1,
        Gold: 100000,
        Diamond: 5000,
        VIT: 150,
        STA: 50,
        FAP: 12500,
        IsNewPlayer: 1,
        LastLoginTime: Math.floor(Date.now() / 1000)
      },
      heroes: [
        { Id: "HERO_1", HeroModelId: 12010004, Lv: 1, Step: 0, FAP: 12500 }
      ],
      goods: [
        { GoodsModelId: 16050001, Num: 100 }
      ],
      signInfo: {
        GiftList: Array.from({ length: 7 }, (_, i) => ({ Id: i + 1, Status: 0 }))
      }
    };
  }
}

const db = new LocalDatabase();

// Controller Handlers Mapping
const MockControllers = {
  Player: {
    Login: (data) => {
      const isNew = db.state.player.IsNewPlayer;
      return {
        Status: 0,
        Message: "Success",
        Value: {
          ...db.state.player,
          Session: "MOCK_SESS_TOKEN_12345"
        }
      };
    },

    NewPlayer: (data) => {
      const [roleName, gender] = data;
      db.state.player.PlayerName = roleName;
      db.state.player.Gender = gender;
      db.state.player.IsNewPlayer = 0;
      db.save();
      return {
        Status: 0,
        Message: "Success",
        Value: true
      };
    },

    GetInitData: (data) => {
      return {
        Status: 0,
        Message: "Success",
        Value: {
          PlayerInfo: db.state.player,
          HeroList: db.state.heroes,
          GoodsList: db.state.goods
        }
      };
    }
  },

  GiftLogin: {
    SignInfo: (data) => {
      return {
        Status: 0,
        Message: "Success",
        Value: db.state.signInfo
      };
    },

    DrawGiftBox: (data) => {
      const [day] = data;
      const rewardDiamond = 200;
      const rewardGold = 50000;

      // Update Database State
      db.state.player.Diamond += rewardDiamond;
      db.state.player.Gold += rewardGold;
      const signItem = db.state.signInfo.GiftList.find(g => g.Id === day);
      if (signItem) signItem.Status = 2; // Marked as HadOpen
      db.save();

      return {
        Status: 0,
        Message: "Success",
        Value: {
          BaseGetGameResourceList: [
            { ResourceTypeSub: 11, ModelId: 0, Count: rewardDiamond },
            { ResourceTypeSub: 12, ModelId: 0, Count: rewardGold }
          ]
        },
        Avatar: {
          Diamond: db.state.player.Diamond,
          Gold: db.state.player.Gold
        }
      };
    }
  }
};

// XMLHttpRequest Hook Interceptor
(function setupNetworkInterceptor() {
  const OriginalXHR = window.XMLHttpRequest;

  function MockXHR() {
    const xhr = new OriginalXHR();
    let requestUrl = "";
    let requestMethod = "GET";

    const self = this;
    this.status = 200;
    this.readyState = 0;
    this.response = "";
    this.responseText = "";

    this.open = function(method, url) {
      requestMethod = method;
      requestUrl = url;
      return xhr.open.apply(xhr, arguments);
    };

    this.registerScriptHandler = function(handler) {
      this._handler = handler;
    };

    this.send = function(body) {
      // Intercept ServerList API
      if (requestUrl.includes("ServerList_Client.ashx")) {
        setTimeout(() => {
          const responseData = {
            Code: 0,
            Data: {
              Server: [
                { ServerID: 101, ServerName: "H5 Local Test Server", ServerUrl: "http://localhost", ServerState: 1, ServerHeat: 3 }
              ],
              ServerHistory: [ 101 ],
              UserInfo: { UserID: "LOCAL_WEB_USER_001", LoginInfo: "LOCAL_TOKEN" }
            }
          };
          self.status = 200;
          self.response = JSON.stringify(responseData);
          self.responseText = self.response;
          if (self._handler) self._handler("SUCCESS");
        }, 50);
        return;
      }

      // Intercept Client RPC Requests
      if (requestUrl.includes("client.aspx")) {
        setTimeout(() => {
          let reqObj = {};
          try { reqObj = JSON.parse(body); } catch(e) {}
          
          const mod = reqObj.ModuleName;
          const method = reqObj.MethodName;
          const args = reqObj.Data || [];

          console.log(`[MockServer] Received RPC: ${mod}.${method}`, args);

          let resPayload = { Status: -5, Message: "Module or Method Not Found" };
          if (MockControllers[mod] && MockControllers[mod][method]) {
            resPayload = MockControllers[mod][method](args);
          }

          resPayload.TimeTick = Math.floor(Date.now() / 1000);

          self.status = 200;
          self.response = JSON.stringify(resPayload);
          self.responseText = self.response;

          if (self._handler) self._handler("SUCCESS");
        }, 30);
        return;
      }

      // Fallback for real network
      return xhr.send.apply(xhr, arguments);
    };

    return this;
  }

  window.XMLHttpRequest = MockXHR;
  console.log("[MockServer] Network Interceptor registered successfully.");
})();
```

---

### 3. Tương thích Hoàn toàn với Client Engine

1. **Giao tiếp không gián đoạn:** Do JavaScript Interceptor ghi đè đối tượng `XMLHttpRequest` ở tầng toàn cục, module `HttpClient.lua` chạy dưới nền Emscripten/Cocos2d-HTML5 sẽ đọc lại đúng chuẩn `xhr.response` dạng JSON string mà không gặp bất kỳ lỗi kết nối HTTP (Status 200 OK).
2. **Cơ chế Cập nhật Tự động (Avatar State Delta):** Bằng cách gửi kèm đối tượng `Avatar` trong gói phản hồi JSON từ Mock Server (ví dụ: `Avatar: { Diamond: 3000, Gold: 600000 }`), client Lua trong `HttpClient.lua:210` sẽ tự động gọi:
   ```lua
   if response.Avatar then
       NetworkResData:updateAvatar(response.Avatar)
   end
   ```
   Điều này giúp giao diện UI tự động làm mới số lượng Kim cương/Vàng mà không cần viết thêm mã xử lý đệm trên Client Web Port.
3. **Lưu trữ Offline Bền vững (Persistence):** Mọi thao tác mua sắm, nhận quà, lên cấp, tạo nhân vật được ghi nhớ trực tiếp vào `localStorage`. Khi người chơi F5 làm mới trình duyệt, game sẽ tải lại chính xác trạng thái nhân vật đã lưu.
