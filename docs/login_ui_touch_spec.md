# Đặc tả kỹ thuật UI, Touch/Click, Scheduler & Mạng: GameLoginScene -> StartGameScene -> HomeScene

---

## 1. Toàn bộ cây UI của `GameLoginScene` (bao gồm nhánh `channel == "mqkk"`) & `StartGameScene`

Đặc tả này liệt kê toàn bộ UI widget, nút, EditBox, Label, Sprite và MenuItem được tạo trong luồng đăng nhập khởi đầu, bao gồm file nguồn, vị trí tọa độ, zOrder, visible, anchor và hàm khởi tạo/lifecycle trigger chúng.

### A. `GameLoginScene` (`InuYasha_Web/public/src/Login/GameLoginScene.lua`)
- **Khởi tạo (`ctor` - dòng 19-61):**
  - **StartPageBgLayer**: `require("Common.StartPageBgLayer").new()` được thêm vào scene (`self:addChild(tempLayer)`) chứa nền bầu trời, hiệu ứng Spine 2.1.27 và logo INUYASHA (tổng cộng 41 nodes).
  - Kiểm tra kênh thanh toán (`channel` qua `IPlatform:getInstance():getConfigItem("Channel")`). 
    - Nhánh `not self.mIsMqkk` (kênh bên thứ 3 khác `mqkk` / rỗng): Gọi `self:createThirdPlatformUI()`. Tạo duy nhất nút Đăng nhập (`self.mButtonLogin`) tại `Adapter.AutoPos(568, 110)` (dòng 239-251), scale theo `Adapter.MinScale`, gọi `IPlatform:getInstance():login()`.
    - Nhánh `mqkk` (hoặc rỗng/mặc định): Gọi `self:createDebugUi()` và `self:createMqkkUI()`.
- **Nhánh `createMqkkUI()` (dòng 115-224):**
  - **`lblAccountTitle`**: Label "账号:", font size 30, shadow color `ColorList.ccBlack`, tọa độ `Adapter.AutoPos(350, 230)`, scale `Adapter.MinScale`.
  - **`self.mEmailEditBox`**: EditBox nhập email/account, image `"c_71.png"`, size `cc.size(350, 55)`, tọa độ `Adapter.AutoPos(580, 230)`, scale `Adapter.MinScale`, placeholder `TR("请输入邮件地址")`, đăng ký script editbox handler (`onNameEditBoxTextEventHandle`).
  - **`lblPswTitle`**: Label "密码:", font size 30, tọa độ `x = Adapter.AutoPosX(340)`, `y = Adapter.AutoPosY(160)`, shadow `ColorList.ccBlack`, scale `Adapter.MinScale`.
  - **`self.mPswEditBox`**: EditBox nhập mật khẩu, image `"c_71.png"`, size `cc.size(350, 55)`, tọa độ `Adapter.AutoPosX(580)`, `Adapter.AutoPosY(160)`, scale `Adapter.MinScale`, inputFlag `0`, đăng ký script editbox handler (`pswEditBoxTextEventHandle`).
  - **`self.mButtonLogin`**: Nút "登录" (Đăng nhập), normalImage `"c_7.png"`, font size 24, tọa độ `Adapter.AutoPos(680, 85)`, outline `ColorList.ccOutline`, scale `Adapter.MinScale`, có `clickAction` gọi `self:requestAccountLogin(loginInfo)`.
  - **`self.mButtonRegister`**: Nút "注册" (Đăng ký), normalImage `"c_7.png"`, font size 23, size `cc.size(140, 60)`, tọa độ `Adapter.AutoPos(485, 85)`, scale `Adapter.MinScale`, `clickAction` mở `Login.RegisterLayer`.
  - **`self.mBtnRetrievePsw`**: Nút tìm lại mật khẩu, normalImage `"dl_32.png"`, tọa độ `Adapter.AutoPos(830, 150)`, `clickAction` mở `Login.RetrievePasswordLayer`.
- **Nhánh `createDebugUi()` (dòng 254-360):**
  - **`lblVersion`**: Label "版本号:", size 18, tọa độ `x = Adapter.AutoPosX(50)`, `y = Adapter.AutoPosY(100)`, scale `Adapter.MinScale`.
  - **`editBg` (Tìm bạn / FindFriend)**: `ccui.Scale9Sprite:create("c_84.png")`, size `cc.size(291, 53)`, pos `cc.p(160, 400)`.
  - **`self.mFindFriendEditBox`**: EditBox size `cc.size(270, 40)`, pos `291/2, 53/2`, placeholder "玩家名称", con của `editBg`.
  - **`editBg` (UserEditBox)**: Scale9Sprite `"c_84.png"`, size `cc.size(291, 53)`, pos `cc.p(160, 340)`.
  - **`self.mUserEditBox`**: EditBox placeholder "userId", con của `editBg`.
  - **`editBg` (PidEditBox)**: Scale9Sprite `"c_84.png"`, size `cc.size(291, 53)`, pos `cc.p(160, 280)`.
  - **`self.mPidEditBox`**: EditBox placeholder "pid", con của `editBg`.
  - **`self.mVersionEditBox`**: EditBox background `"c_84.png"`, size `Adapter.AutoSize(145, 45)`, pos `Adapter.AutoPos(160, 100)`, scale `Adapter.MinScale`, placeholder "版本号".
  - **`self.mBtnTestManageCenter`**: Nút "测试服", normalImage `"c_7.png"`, lightedImage `"c_151.png"`, pos `Adapter.AutoPos(160, 220)`, scale `Adapter.MinScale`.
  - **`self.mBtnManageCenter`**: Nút "正式服", normalImage `"c_7.png"`, lightedImage `"c_151.png"`, pos `Adapter.AutoPos(160, 160)`, scale `Adapter.MinScale`.
- **Lifecycle Triggers (`onEnterTransitionFinish`, dòng 25-83):**
  - Kiểm tra phiên bản `ClientVersion == "0.6"` -> hiển thị `MessageBoxLayer` cưỡng chế update (zOrder `512`).
  - Kiểm tra `obbFilePath` -> nếu tồn tại file obb chưa giải nén, tạo `LayerColor` tối (zOrder `1024`), `ui.newEffect` loading, label thông báo, `ProgressBar` (`dl_18.png`/`dl_19.png`), bắt touch event swallow -> chạy `UnzipFile`.
  - Nếu không cần giải nén, gọi thẳng `self:autoLogin()`.
- **Hàm `autoLogin()` (dòng 100-113):**
  - Nếu `LocalData:isAutoLogin()` trả về `true`, khởi tạo `LoadingWait:begin(self)`, lập lịch `scheduler:scheduleScriptFunc` sau `2.0` giây gọi `IPlatform:getInstance():login()`, unschedule và `LoadingWait:ends()`.

### B. `StartGameScene` (`InuYasha_Web/public/src/Login/StartGameScene.lua`)
- **Khởi tạo (`ctor`, dòng 18-97):**
  - **`tempLayer`**: `Common.StartPageBgLayer` thêm vào scene.
  - **`selSvrNameBtn`**: Nút chọn server, normalImage `"dl_7.png"`, pos `Adapter.AutoPos(568, 180)`, scale `Adapter.MinScale`, `clickAction` gọi `requestServerList` (nếu danh sách trống) hoặc mở `Login.ServerListLayer`.
  - **`statusSprite`**: `cc.Sprite:create("dl_8.png")`, pos `cc.p(30, 35)`, con của `selSvrNameBtn`.
  - **`self.serverNameLabel`**: Label tên server, `x = 220`, `y = 40`, size `25`, `ColorList.ccWhite`, con của `selSvrNameBtn`.
  - **`btnEnterGame`**: Nút "进入游戏" (Vào game), normalImage `"c_7.png"`, pos `Adapter.AutoPos(568, 100)`, text TR("进入游戏"), fontSize `26`, outline `ColorList.ccOutline`, scale `Adapter.MinScale`, `clickAction` gọi `requestEnterGame()`.
  - **Delay thực thi (dòng 91-96):** Gọi `performWithDelay(self, function() LoadingWait:begin(self); self:requestServerList(...) end, 0.01)` để thực hiện request danh sách server ngay sau frame đầu tiên.

---

## 2. Cơ chế chính xác của `Common/Ui.lua` & `Common/Display.lua` khi tạo UI & bắt Touch/Click

- **Các API ánh xạ Cocos trong `ui.*`:**
  - `ui.newButton` tạo `ccui.Button` (dán nhãn con qua `button:getExtendNode2():addChild(titleLabel, 1)`).
  - `ui.newEditBox` tạo `ccui.EditBox` (hỗ trợ Scale9 background).
  - `ui.newLabel` tạo `cc.Label:createWithSystemFont` hoặc `ImageLabel` (rich text).
  - `ui.newScale9Sprite` / `ccui.Scale9Sprite:create`.
  - `ui.getImageSize`: Tra cứu `needScale9List` lấy `originalSize` / `viewSize`, hoặc gọi `frame:getOriginalSizeInPixels()` / `shareTextureCache:addImage(filename):getContentSizeInPixels()`.
- **Nguyên nhân mất nút / kích thước `0x0` trong `LuaVMHost.js`:**
  - Cây đối tượng Lua trả về từ `getSceneGraph()` chỉ serial hóa các thuộc tính `_x`, `_y`, `_w`, `_h`, `_sx`, `_sy`, v.v. Nếu Cocos/Lua khởi tạo nút bằng `ui.newButton` mà không truyền tham số `size` hoặc ảnh nền không load được kích thước gốc qua `getContentSizeInPixels()` (do texture cache stub trả về giá trị cứng `64x64`), `button:getContentSize()` có thể trả về `0x0` hoặc kích thước không chuẩn, khiến `button:getExtendNode2()` định vị sai tọa độ tâm (`buttonSize.width/2`). Trong `LuaVMHost.js` (hoặc `SpineRenderer.js`), các node thiếu `_w`/`_h` được render với box mặc định `60x60`, nhưng nếu UI Lua không gọi rõ `size` khi `normalImage` không tồn tại kích thước thật trên web, nút sẽ bị thu hẹp hoặc mất hiển thị.
- **Cơ chế Bắt Click/Touch & Hit-Test:**
  - `ui.newButton` đăng ký sự kiện bằng **`ccui.Button:addTouchEventListener`** (dòng 567 trong `Ui.lua`).
  - **Chữ ký callback TouchEvent của `ccui.Button`**: Nhận `(sender, eventType)`.
  - **Phân tích `eventType`**: 
    - `ccui.TouchEventType.began` (`= 0`) lưu vị trí bắt đầu `sender:getTouchBeganPosition()`.
    - `ccui.TouchEventType.ended` (`= 2`) lấy vị trí kết thúc `sender:getTouchEndPosition()`, tính khoảng cách `distance` theo định lý Pythagoras. Nếu `distance < (40 * Adapter.MinScale)`, phát âm thanh click và thực thi `button.mClickAction(button)`.
  - **`ui.registerSwallowTouch`**: Sử dụng `cc.EventListenerTouchOneByOne:create()`, `setSwallowTouches(true)`, đăng ký script handler với `cc.Handler.EVENT_TOUCH_BEGAN` trả về `true` (hoặc kết quả từ `params.beganEvent`), gắn qua `eventDispatcher:addEventListenerWithSceneGraphPriority(listenner, params.node)`.

---

## 3. Sử dụng Scheduler & Action Callback trong chuỗi `GameLoginScene` -> `StartGameScene` -> `HomeScene`

1. **`GameLoginScene:autoLogin()` (`GameLoginScene.lua`, dòng 100-113):**
   - Gọi `scheduler:scheduleScriptFunc(function() ... end, 2.0, false)`. Timer này trì hoãn 2.0 giây trước khi gọi `IPlatform:getInstance():login()`.
2. **`GameLoginScene` Giải nén OBB (`GameLoginScene.lua`, dòng 66-98):**
   - Sử dụng `UnzipFile:new(unzipListener)` và `cc.EventListenerTouchOneByOne`.
3. **`StartGameScene:ctor()` (`StartGameScene.lua`, dòng 91-96):**
   - Gọi `performWithDelay(self, function() ... end, 0.01)`. Hàm `performWithDelay` (thường định nghĩa trong cocos framework extension) tạo một `cc.Sequence` gồm `cc.DelayTime:create(delay)` và `cc.CallFunc:create(callback)` chạy trên action manager của node. Nếu `LuaVMHost.js` bỏ sót hoặc không chạy `ActionManager`, callback request server list sẽ **không bao giờ được gọi**, dẫn đến không lấy được danh sách server và nút "进入游戏" không có server để vào!
4. **`StartGameScene` Preload Resource (`StartGameScene.lua`, dòng 104-205):**
   - Sử dụng `scheduler:scheduleScriptFunc(function(delay) ... end, 0.1, false)` để lặp lại việc require toàn bộ file config Lua và preload texture cache từng phần nhằm tránh đơ khung hình. Sau khi hoàn thành, tự gọi `scheduler:unscheduleScriptEntry(tempSchedule)` và gỡ `tempLayer`.
5. **Chuyển Scene (`game.replaceScene` / `game.replaceRootScene`):**
   - Sử dụng hiệu ứng chuyển cảnh `CCtransitionCrossFade` để chuyển qua `StartGameScene`, `RoleCreateScene`, hoặc `HomeScene`.

---

## 4. Đối chiếu từng dòng `Network/HttpClient.lua` & `Login/AccountManage.lua` với `NetworkHook.js`

- **Kiểm tra `cc.XMLHttpRequest` & `responseType`:**
  - Trong `HttpClient.lua` (dòng 156): `xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_BLOB`.
  - Trong `AccountManage.lua` (dòng 115): `xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_STRING`.
  - **Vấn đề cốt lõi trên Web (`NetworkHook.js`)**: Khi `xhr.responseType` là `BLOB` hoặc `DOCUMENT`, Lua code kỳ vọng `xhr.response` trả về dữ liệu thô (hoặc chuỗi json/bytes). Nếu `NetworkHook.js` gán `xhr.response = response` (chuỗi JSON), nhưng `HttpClient.lua` dùng `cjson.decode(xhr.response)`, JSON string hoạt động bình thường. Tuy nhiên, nếu game dùng mã hóa nhị phân hoặc `AccountManage.lua` gọi `AccountManage:decryptDataWithBase64(request.response)`, chuỗi trả về phải là chuỗi base64 hợp lệ đã được mã hóa.
  - **Cách sửa `NetworkHook.js`**: Đảm bảo `NetworkHook` trả về JSON string đúng chuẩn, và nếu các hàm sdk yêu cầu mã hóa base64/encrypt, `NetworkHook.js` phải trả về chuỗi bọc base64 tương thích với `CommunicationDataEncodeClass:DecryptDataWithBase64`. Hiện tại `CommunicationDataEncodeClass` trong `LuaVMHost.js` trả về nguyên bản dữ liệu (`return data or ""`), nên các response dạng JSON plain text từ `NetworkHook.js` được `cjson.decode` chính xác.
- **Key JSON trong các Response:**
  - **/sdk/login**: Trả về `State: 1, Message: "成功", Result: { UserID, Token, Session, PartnerId }`.
  - **/sdk/Default**: Trả về cấu trúc tương tự (UserID, Session).
  - **ServerList_Client.ashx**: Trả về `{ Code: 0, Message: "成功", Data: { ServerHistory, Server, Resource, UserInfo, Notice } }`.
  - **Player.Login / Player.Login_ForTest**: Trả về `{ Status: 0, Msg: "成功", TimeTick, Value: { PlayerId, PlayerName, Lv, Exp, Gold, Diamond, Vip, VIT, STA, IsNewPlayer, LastLoginTime } }`.
  - **Player.GetInitData**: Trả về `{ Status: 0, Msg: "成功", TimeTick, Value: { PlayerInfo, HeroInfo, EquipInfo, TreasureInfo, GoodsPropsInfo, SlotInfo, BagInfo, ModulesInfo } }`.
- **Tham số `xhr:registerScriptHandler(handler)`:**
  - Lua handler nhận tham số sự kiện `(event)` (ví dụ chuỗi `"SUCCESS"`). Trong `NetworkHook.js`, `self._handler("SUCCESS")` truyền đúng 1 tham số string trùng khớp với kỳ vọng của Cocos `XMLHttpRequest`.

---

## 5. Danh sách chính xác các hàm/thuộc tính cần bổ sung/sửa vào `LuaVMHost.js`, `main.js`, `NetworkHook.js`

Để hiện đủ nút & ô nhập trên `GameLoginScene` và đảm bảo click/nhập liệu thật đi qua `StartGameScene` vào `HomeScene`, cần bổ sung/sửa các điểm sau:

1. **`LuaVMHost.js` (Bổ sung ActionManager & performWithDelay shim):**
   - Đảm bảo `cc.Node` có các hàm `runAction`, `stopAllActions`, `schedule` (hỗ trợ `performWithDelay` hoạt động chính xác trong Lua framework).
   - Bổ sung stub cho `cc.DelayTime`, `cc.CallFunc`, `cc.Sequence`, `cc.Repeat`, `cc.RepeatForever` để các coroutine và timer giao diện không bị lỗi nil khi khởi tạo `StartGameScene`.

2. **`NetworkHook.js` (Bổ sung mock API cho Login & ServerList):**
   - Hoàn thiện phản hồi cho `/sdk/login`, `/sdk/Default`, và `ServerList_Client.ashx` để trả về đúng định dạng JSON mà `GameLoginScene` và `StartGameScene` mong đợi (`response.State == 1`, `response.Data.Server`).
   - Đảm bảo `ServerUrl` trỏ về endpoint mock hợp lệ để `HttpRequest` không bị lỗi kết nối.

3. **`main.js` (Xử lý Touch/Click event từ PixiJS sang Cocos/Lua):**
   - Bổ sung bộ lắng nghe sự kiện chuột/chạm (`pointerdown`, `pointerup`) trên PixiJS stage để chuyển đổi tọa độ click thành sự kiện `ccui.TouchEventType` gọi vào `cc.EventDispatcher` hoặc các button handler (`addTouchEventListener`), giúp người dùng bấm được các nút "Đăng nhập", "Chọn server", và "Vào game".
