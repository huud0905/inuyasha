# Hợp đồng kỹ thuật chính xác: GameLoginScene, Ui.lua, HttpClient.lua, HomeScene.lua

## 1. Kiểm chứng hành vi GameLoginScene
**Tại sao chỉ có 41 nodes và thiếu UI?**
- **Nguyên nhân:** Trong `GameLoginScene:ctor()` (dòng 23-35), logic điều kiện `if not self.mIsMqkk` (dòng 31) kiểm tra biến `self.mIsMqkk`. Nếu `channel` không phải là "mqkk", hàm `createThirdPlatformUI()` được gọi và thực hiện `return` ngay lập tức (dòng 34), bỏ qua `createDebugUi()` và `createMqkkUI()`.
- **Chi tiết (a):** `createMqkkUI()` và `createDebugUi()` được gọi tuần tự tại dòng 36-37. Nếu `mIsMqkk` là `false`, các hàm này không bao giờ được thực thi.
- **Chi tiết (b):** Không có lỗi `pcall` hay `LuaVMHost` nuốt lỗi. Số lượng 41 nodes là kết quả của việc chỉ load `StartPageBgLayer` (chứa các file ảnh/skel đã liệt kê) mà không có các UI components (EditBox/Button) vì luồng thực thi đã bị ngắt sớm.

## 2. Kiểm tra chi tiết `Common/Ui.lua`
- **Các method Engine C++:**
  - `ui.newButton` gọi `ccui.Button:create(normalImage, lightedImage, disabledImage, textureResType)`.
  - `ui.newEditBox` gọi `ccui.EditBox:create(size, imageNormal, imagePressed, imageDisabled)`.
  - `ui.newScale9Sprite` gọi `cc.Scale9Sprite:create(filename)`.
  - `ui.newLabel` gọi `cc.Label:createWithSystemFont` hoặc `cc.Label:createWithTTF` (dòng 640-645).
- **Custom Methods:** `getExtendNode2()` và `getExtendNode()` là các hàm mở rộng của `ccui.Button` (dòng 248-249) để chứa Label hoặc TitleImage.
- **Cơ chế `ui.newButton`:** Nhãn chữ được thêm vào `button:getExtendNode2()` (dòng 357). Nếu dùng `plistType`, nó gọi `cc.SpriteFrameCache:getInstance():addSpriteFrames(plist)` (dòng 237).
- **Cơ chế `ui.newEditBox`:** Dòng 865-873, nó tạo `ccui.EditBox` bằng cách truyền `cc.Scale9Sprite` làm background.

## 3. Kiểm tra `Network/HttpClient.lua` và `AccountManage.lua`
- **HttpClient.lua:**
  - `xhr.responseType` được đặt là `cc.XMLHTTPREQUEST_RESPONSE_BLOB` (dòng 126).
  - Handler đọc `xhr.response` (dòng 135: `response = cjson.decode(xhr.response)`).
  - **Đọc BLOB:** Cocos2d-x Lua `xhr.response` trả về chuỗi byte (string), `cjson.decode` xử lý trực tiếp chuỗi này nếu nó là JSON hợp lệ. Không có giải nén `zlib` thủ công trong code này.
- **AccountManage.lua:**
  - `xhr.responseType` là `cc.XMLHTTPREQUEST_RESPONSE_STRING` (dòng 137).
  - Đọc `request.response` (dòng 155).
  - Giải mã: Gọi `AccountManage:decryptDataWithBase64(request.response)` (dòng 156), sử dụng `CommunicationDataEncodeClass:DecryptDataWithBase64`.
  - Key JSON trả về: `State`, `Result`, `Message`.

## 4. Kiểm tra `StartGameScene.lua`, `HomeScene.lua`
- **StartGameScene:** Gọi `HttpClient` thông qua `cc.XMLHttpRequest` (dòng 265). `requestServerList` gọi `self:responseServerList` (dòng 268).
- **HomeScene:ctor():**
  - Đọc `NetworkResData:getPlayerInfo()` (dòng 75).
  - Gọi `self:refreshCacheTextureList()` (dòng 85).
  - Gọi `self:createParallaxChild()` (dòng 98) để khởi tạo các node con.
  - Không bị lỗi `nil` vì `NetworkResData` đã được khởi tạo từ `StartGameScene` trước đó.
