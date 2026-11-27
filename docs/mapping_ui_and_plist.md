# BÁO CÁO KỸ THUẬT: ÁNH XẠ HỆ THỐNG HÌNH ẢNH UI VÀ SPRITESHEET (.PLIST)

## Phạm vi và quy ước

Đối chiếu mã trong `InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/` với toàn bộ 22 plist trong `InuYasha_Web/public/res/ui/` và `InuYasha_Web/public/res/resManual/`. Đường dẫn Lua dưới đây tương đối với `assets/src/`; đường dẫn plist tương đối với `InuYasha_Web/public/res/`. Tọa độ là tọa độ Lua trong hệ tọa độ của node cha, gốc thường ở góc dưới trái; `Adapter.AutoPos`, `MinScale`, `HeightScale` và kích thước thiết bị làm thay đổi tọa độ thực tế. `addChild` không ghi z-order dùng giá trị mặc định 0; thứ tự giữa các node cùng z phụ thuộc thứ tự thêm.

**Phát hiện quan trọng:** 22 plist gồm 12 atlas và 10 cấu hình particle, không phải 14 atlas và 8 particle. Đặc biệt `ui_login_renwuxuanzhe.plist` và `ui_renwuqianghua.plist` là particle, không có `frames`. `effect_ui_skill_display.plist` là atlas, dù tên bắt đầu bằng effect. Các ảnh `c_*.png`, `dl_*.png`, `sy_46.png` dùng theo đường dẫn ảnh riêng trong Lua không được tìm thấy trong các atlas thuộc 22 plist này; không gán chúng vào một plist khi không có bằng chứng. Lua gốc có thể dùng search path của engine để tìm ảnh.

## 1. Nạp và quản lý ảnh

- `Common/Ui.lua:344–368`: `ui.getImageSize(filename, textureResType, texturePlist)` phân biệt `localType` (mặc định, file ảnh) với `plistType` (tên frame). Với frame chưa có trong cache, helper nạp plist bằng `cc.SpriteFrameCache:getInstance():addSpriteFrames(texturePlist)` rồi truy vấn frame.
- `Common/Ui.lua:378–435`: `ui.newSpriteFrame` lấy frame từ cache; `ui.newSprite` hỗ trợ cả ảnh rời và frame, nạp plist theo nhu cầu. Các scene cũng gọi trực tiếp `cc.Sprite:create(path)`, `cc.Sprite:createWithSpriteFrameName(frame)`, `ccui.ImageView:create`, `setTexture` và texture cache `addImage`.
- `Common/Ui.lua:533–538`: `ui.newButton` nhận `normalImage`, `selectedImage`, `textureResType`, `texturePlist`; khi truyền plist, helper nạp frame trước khi tạo widget. `loadTexture` trong `Common/Ui.lua:2156` là đường nạp texture của widget. Chỉ tên có đuôi `.png` không chứng minh đó là atlas: phải xem kiểu tài nguyên và plist đi kèm.
- `Home/HomeScene.lua:21–54, 531–563`: bảng `cacheTextureList` chọn atlas nền, atlas nút chính và atlas điều hướng theo ngày/đêm/lễ; `refreshCacheTextureList` gọi `addSpriteFrames`, `shareTextureCache:addImage`, `retain` texture đang giữ và `release` texture cũ khi đổi. `HomeNaviBtn` dùng chung cho mọi biến thể. Đây là quản lý tham chiếu texture, không chứng minh toàn bộ frame cũ bị xóa.
- Khi chuyển cảnh có `game.replaceScene`, chẳng hạn `HomeScene.lua:1200` mở RecruitScene; node của scene cũ được giải phóng theo vòng đời Cocos. Không tìm thấy lệnh xóa frame hoạt động phổ biến trong các thư mục khảo sát; không nên giả định chuyển scene tự gọi `removeSpriteFrames`. `ComBattle/BattleLayer.lua:55` chỉ có ví dụ `display.removeSpriteFrames(...)` bị comment. Cần quản lý cache riêng trong bản phục dựng nếu muốn thu hồi atlas, tránh xóa khi scene khác còn dùng.
- Các plist particle được tạo bằng `cc.ParticleSystemQuad:create(plist)`, ví dụ `Hero/HeroBreakInforLayer.lua:80` (`tupo_start.plist`) và `Equipment/EquipmentComposeLayer.lua:1267` (`duobao.plist`). Chúng mô tả emitter và texture, không có frameName atlas. Một số texture có thể nhúng dữ liệu trong plist; tên metadata không bảo đảm file PNG rời tồn tại.

## 2. Danh mục 22 plist

Cột texture là giá trị `textureFileName` trong plist; frame là tên khóa thực tế của atlas, không phải tên chức năng suy đoán. Tên sau dấu `…` chỉ là ví dụ, không hàm ý liệt kê đầy đủ.

| Plist | Texture | Loại và chức năng | Frame tiêu biểu |
|---|---|---|---|
| `ui/homeNaviBtn.plist` | `homeNaviBtn.png` | Atlas 25 frame, nút điều hướng sảnh | `sy_26.png`, `sy_28.png`, `sy_41.png`, `sy_49.png`, `sy_88.png`, `sy_90.png` |
| `ui/home_plist_day.plist` | `home_plist_day.png` | Atlas 10 frame, phong cảnh ngày | `sy_01.jpg`, `sy_03.png`, `sy_04.png`, `sy_05.png`, `sy_06.png`, `sy_07.png`, `sy_08.png`, `sy_11.png`, `sy_12.png`, `sy_60.png` |
| `ui/home_plist_night.plist` | `home_plist_night.png` | Atlas 10 frame, phong cảnh đêm | `sy_61.png`, `sy_62.png`, `sy_63.png`, `sy_64.png`, `sy_66.png`, `sy_67.png`, `sy_69.jpg`, `sy_70.png`, `sy_71.png`, `sy_79.png` |
| `ui/home_main_btn_day.plist` | `home_main_btn_day.png` | Atlas 5 nút công trình ngày | `sy_13.png`, `sy_15.png`, `sy_16.png`, `sy_18.png`, `sy_19.png` |
| `ui/home_main_btn_night.plist` | `home_main_btn_night.png` | Atlas 5 nút công trình đêm | `sy_72.png`, `sy_74.png`, `sy_75.png`, `sy_76.png`, `sy_77.png` |
| `ui/home_plist_christmas.plist` | `home_plist_christmas.png` | Atlas 10 frame cảnh Giáng sinh | `christmas_sy_61.png`, `christmas_sy_62.png`, `christmas_sy_63.png`, `christmas_sy_64.png`, `christmas_sy_66.png`, `christmas_sy_67.png`, `christmas_sy_69.jpg`, `christmas_sy_70.png`, `christmas_sy_71.png`, `christmas_sy_79.png` |
| `ui/home_main_btn_christmas.plist` | `home_main_btn_christmas.png` | Atlas 5 nút công trình Giáng sinh | `btn_christmas1.png`–`btn_christmas5.png` |
| `ui/home_plist_newyear.plist` | `home_plist_newyear.png` | Atlas 10 frame cảnh năm mới | `new_sy_61.png`, `new_sy_62.png`, `new_sy_63.png`, `new_sy_64.png`, `new_sy_66.png`, `new_sy_67.png`, `new_sy_69.jpg`, `new_sy_70.png`, `new_sy_71.png`, `new_sy_79.png` |
| `ui/home_main_btn_newyear.plist` | `home_main_btn_newyear.png` | Atlas 5 nút công trình năm mới | `btn_newyear1.png`–`btn_newyear5.png` |
| `resManual/ui_login_renwuxuanzhe.plist` | `ui_login_renwuxuanzhe.png` | Particle, hiệu ứng chọn nhân vật đăng nhập | Không có `frames` |
| `resManual/ui_renwuqianghua.plist` | `particleTexture.png` | Particle, hiệu ứng cường hóa nhân vật | Không có `frames` |
| `resManual/duobao.plist` | `duobao.png` | Particle, hiệu ứng đoạt bảo/ghép trang bị | Không có `frames` |
| `resManual/tupo_start.plist` | `tupo_start.png` | Particle, hiệu ứng khởi đầu đột phá | Không có `frames` |
| `resManual/skill_background.plist` | `skill_background.png` | Atlas 11 frame nền kỹ năng | `skill_background_01.png`–`skill_background_11.png` |
| `resManual/effect_particle_yinghua1.plist` | `effect_particle_yinghua1.png` | Particle hoa anh đào | Không có `frames` |
| `resManual/effect_ui_particle_rain.plist` | `effect_ui_particle_rain.png` | Particle mưa | Không có `frames` |
| `resManual/effect_ui_skill_display.plist` | `effect_ui_xingxing.png` | Atlas 5 frame hiệu ứng sao | `xingxing_01.png`–`xingxing_05.png` |
| `resManual/effect_ui_zhangjie_lizi.plist` | `effect_ui_zhangjie_lizi.png` | Particle hiệu ứng chương | Không có `frames` |
| `resManual/effect_ui_zhangjie_smoke.plist` | `effect_ui_zhangjie_smoke.png` | Particle khói chương | Không có `frames` |
| `resManual/skill_particle_flower.plist` | `skill_particle_flower.png` | Particle hoa trong kỹ năng | Không có `frames` |
| `resManual/skill_particle_snow.plist` | `skill_particle_snow.png` | Particle tuyết trong kỹ năng | Không có `frames` |
| `resManual/skill_particle_snow2.plist` | `skill_particle_snow2.png` | Particle tuyết biến thể | Không có `frames` |

Các khoảng tên có số liên tiếp trong bảng là đầy đủ đối với atlas tương ứng. Đuôi `.jpg` trong frame vẫn là tên frame nằm trong texture PNG, không phải đường dẫn ảnh rời.

## 3. Bố cục màn hình

### 3.1 Đăng nhập và chọn server

Nguồn: `Common/StartPageBgLayer.lua:45–115`, `Login/GameLoginScene.lua:20–35, 219–260`, `Login/StartGameScene.lua:50–112`. Hai scene cùng thêm `StartPageBgLayer` trước các điều khiển, z mặc định.

| Thành phần | Ảnh / vị trí |
|---|---|
| Nền | `map/changjing_youxidenglujiemian_dise.jpg`, `(display.cx, display.cy)` |
| Mây cuộn | `map/changjing_youxidenglujiemian_yun.png`, `(display.cx, display.top)`, `ScrollSprite:create(16, 0, ...)` |
| Hình nền hiệu ứng | `dl_23.jpg` tại `(0, 319)`, `dl_24.jpg` tại `(0, -320)` trong `bgEffect`; kiểm tra điều kiện và transform của node cha khi tái tạo |
| Logo | `xt_20.png`, vị trí `(-510, 270)` trong `iconParentNode` đặt tại `(display.cx, display.cy)` |
| Ô tài khoản | `c_71.png`, kích thước `(350,55)`, `Adapter.AutoPos(580,230)`; nhãn `(350,230)` |
| Ô mật khẩu | `c_71.png`, `(350,55)`, `Adapter.AutoPos(580,160)` |
| Nút đăng nhập | `c_7.png`, `Adapter.AutoPos(680,85)` |
| Chọn server | `dl_7.png`, `Adapter.AutoPos(568,180)`; icon trạng thái `dl_8.png` tại `(30,35)` và nhãn server `(220,40)` trong nút |
| Vào game | `c_7.png`, `Adapter.AutoPos(568,100)` |

Các điều khiển tài khoản thuộc nhánh kênh MQKK; kênh bên thứ ba có UI khác. Nút và ô dùng `Adapter.MinScale`. `StartGameScene` thêm lớp thông báo ở z 1025, lớp tải ở z 1024. Không có bằng chứng `dl_7`, `c_7`, `c_71` thuộc 22 atlas đã kiểm tra; `ui_login_renwuxuanzhe.plist` là emitter, không phải atlas chứa các ảnh này.

### 3.2 Sảnh chính

Nguồn: `Home/HomeScene.lua:21–54, 80–170, 531–563, 627–798, 1134–1500, 1579–2030, 2396–2995, 3117+`. Các tên HomeTopLayer/HomeBottomLayer trong yêu cầu tương ứng `mTopLayer`, `mBottomLayer` được tạo trực tiếp trong `HomeScene`, không cần giả định có file riêng. Scene tạo lần lượt `mParallaxNode`, `mLeftLayer`, `mBottomLayer`, `mRightLayer`, `mTopLayer`, `mPlayerInfoLayer`, `mGuideLayer`, tất cả thêm mặc định z 0. Parallax bắt đầu `(-80 * Adapter.AutoScaleX, 0)`; lớp chạm trong parallax có z 128, ratio `(1,1)`. Các nút công trình nằm trên các node parallax với ratio riêng, ví dụ Chiêu mộ `(0.5,1)`. Nền xa được lát, anchor `(0,1)`, ở z -3; sao băng z -2, mặt trăng ảnh rời `sy_78.png` z -1.

| Chế độ | Nền xa trong atlas | Các lớp/ảnh chính |
|---|---|---|
| Ngày | `sy_01.jpg` | `sy_03.png`, `sy_04.png`, `sy_12.png`, `sy_08.png`, `sy_07.png`, `sy_06.png`, `sy_60.png`, `sy_05.png`, `sy_11.png`; `sy_10.png` được tham chiếu riêng |
| Đêm | `sy_69.jpg` | `sy_66.png`, `sy_67.png`, `sy_79.png`, `sy_64.png`, `sy_63.png`, `sy_70.png`, `sy_71.png`, `sy_62.png`, `sy_61.png`; `sy_68.png` riêng |
| Giáng sinh | `christmas_sy_69.jpg` | các frame `christmas_sy_*` trong atlas tương ứng; `sy_68.png` riêng |
| Năm mới | `new_sy_69.jpg` | các frame `new_sy_*` trong atlas tương ứng; `sy_68.png` riêng |

Nhánh `createBgLayer` ưu tiên Giáng sinh; năm mới được chọn trong nhánh đêm. `refreshCacheTextureList` ưu tiên năm mới trước Giáng sinh: nếu cả hai cờ cùng bật, hai đoạn có thể chọn khác nhau, cần kiểm tra trạng thái thực tế thay vì giả định chúng luôn độc quyền.

**Điều hướng đáy:** `HomeScene:createBottomLayer` khai báo lần lượt Xuất chiến `sy_88.png`, Hệ thống `sy_49.png`, Tìm ngọc `sy_90.png`, Công hội `sy_26.png`, Túi đồ `sy_28.png`, Đội hình `sy_41.png` trong `homeNaviBtn.plist`. Xuất chiến có nhãn ảnh `sy_89.png` tại `(4,-36)` trong node mở rộng. Các nút chỉ tạo khi tính năng mở; layout bắt đầu từ `display.width - 5 * Adapter.AutoScaleX`, giảm theo nửa chiều rộng nút đã scale, Y bằng `(chiều cao sy_44 + nửa chiều cao nút) * Adapter.MinScale`; khoảng cách phụ thuộc kích thước và tính năng mở. Thanh EXP dùng nền `sy_44.png`, fill `sy_29.png`, rộng `CONFIG_SCREEN_WIDTH`, cao 19; icon `sy_40.png`. Các ảnh thanh này không thuộc `homeNaviBtn.plist` theo nội dung atlas.

**Công trình Chiêu mộ:** `sy_13.png` ngày, `sy_76.png` đêm, `btn_christmas1.png` Giáng sinh, `btn_newyear1.png` năm mới. Tọa độ `(tempWidth * 0.13, tempHeight * 0.43)`, ratio `(0.5,1)`, trong đó kích thước đã nhân `Adapter.HeightScale`. Các nút công trình tiếp theo ngày lần lượt `sy_16`, `sy_15`, `sy_19`, `sy_18`; đêm `sy_72`, `sy_74`, `sy_75`, `sy_77`.

**HUD:** `createPlayerInfo` tạo nền `sy_46.png` tại `(15 * AutoScaleX, display.height - 5 * MinScale)`; nền lực chiến `sy_42.png` tại `(-15,-8)` trong nền; avatar đặt tại `(0.15 * width, 0.385 * height)` của nền; nhãn VIP dùng `sy_103.png` hoặc `sy_104.png` tại `(55,height-10)`. Các thanh VIT/STA dùng `sy_50.png` và `sy_51.png`; `sy_52.png` là nền được comment trong đoạn này, không khẳng định đang hiển thị. Khung tài nguyên dùng `sy_45.png`; icon và giá trị phụ thuộc helper và dữ liệu tài nguyên, không suy đoán tên icon bạc/KNB từ 22 plist. Top layer còn chứa các nút hoạt động như `sy_116.png`, `sy_25.png`, `sy_23.png`, `sy_32.png`, `sy_81.png`, `sy_82.png`, `sy_56.png`; không phải mọi ảnh này đều nằm trong atlas điều hướng.

### 3.3 Danh sách tướng

Nguồn: `Hero/HeroListScene.lua:40–102, 150–169, 312–453, 491–716`; bảng chú thích ảnh chung tại `Login/StartGameScene.lua:179–218`.

- `CommonBgLayer`: tiêu đề `rw_3.png`, nền `c_25.jpg`, đóng `c_15.png`; `rw_5.jpg` tại `(568,10)` trong parent. Hai mũi tên `c_29.png` tại `(20, height/2)` và `(width-20,height/2)`, z 200.
- Tab layer tại `(0,524)`: `c_10.png` chưa chọn, `c_9.png` đã chọn. Slider tại `(20,20)`, z 100; lớp mảnh và các mũi tên z 200.
- Trong từng cell, figure tại `(0.5w,0.18h)`, tên tại `(0.5w,0.95h)`, sao `c_30.png` tại `0.89h`, nhãn phẩm chất tại `(0.5w,0.82h)`. Nút nâng cấp và đột phá đều `c_8.png`, lần lượt `(0.28w,0.07h)` và `(0.72w,0.07h)`; nếu chỉ còn một nút, nút đó được căn giữa.
- Khung **thẻ nhỏ** theo chú thích gốc: trắng `c_1.png`, lục `c_2.png`, lam `c_3.png`, tím `c_4.png`, cam `c_5.png`, hồng `c_6.png`, đỏ `c_175.png`. Khung thẻ lớn khác: `c_86.png`–`c_90.png` tương ứng trắng, lục, lam, tím, vàng theo chú thích. Không gán các frame này vào 22 plist khi chưa có bằng chứng.
- Tab mảnh dùng nền `rw_6.jpg`, `c_27.png`; dấu chọn `c_34.png`, đường ngăn `c_40.png` tại `(800,380)`, ô trống `c_92.png`. Các thông số/thuộc tính hiển thị bằng label theo dữ liệu tướng; đoạn danh sách này không chứng minh một texture thanh thuộc tính cố định. Khi cần tái tạo chi tiết màn nâng cấp, tiếp tục đối chiếu `Hero/HeroUpdateScene.lua` và lớp thông tin thực tế thay vì tái sử dụng thanh EXP sảnh.

## 4. Giới hạn triển khai

Danh mục này xác nhận tên từ plist và liên kết có chứng cứ trong Lua, không xác nhận mọi texture rời đều tồn tại hoặc tình trạng giải nén/nhúng của particle. Frame atlas có thể bị trim/rotate: khi triển khai web phải đọc metadata `frame`, `offset`, `sourceSize`, `rotated` thay vì chỉ cắt hình chữ nhật. Scene sử dụng điều kiện server, sự kiện, thời gian và hướng dẫn; layout nêu ở đây là công thức gốc, không phải ảnh chụp trạng thái cố định.
