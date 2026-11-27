# Đặc tả tài nguyên cho InuYasha Web

Khảo sát trên workspace ngày 21/11/2026, ở chế độ chỉ đọc. Phạm vi chính là hai cây `res` được nêu dưới đây và mã Lua đi kèm. Báo cáo này mô tả dữ liệu hiện có; chưa thực hiện sao chép, chuyển đổi hay kiểm thử hiển thị trên trình duyệt.

## 1. Nguồn tài nguyên và quy tắc hợp nhất

Quy ước trong tài liệu:

- **OBB**: `InuYasha_5.0.4.98_LuaSrc/Android/obb/com.cmn.inuyasha/main.98.com.cmn.inuyasha/res`
- **Assets APK**: `InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/res`
- **Đích Web**: `InuYasha_Web/public/res`

### 1.1. Kết quả đối chiếu

| Chỉ tiêu | OBB | Assets APK |
|---|---:|---:|
| Số file | 3.672 | 2.993 |
| Tổng kích thước | 116.267.943 byte | 66.757.856 byte |
| File `.png` | 2.915 | 1.303 |
| File `.jpg` | 101 | 64 |
| File `.mp3` | 655 | 294 |
| File `.skel` | 0 | 499 |
| File `.atlas` | 0 | 499 |
| File `.plist` | 0 | 22 |

So sánh toàn bộ đường dẫn tương đối dưới hai thư mục `res` cho kết quả:

- **0 đường dẫn trùng nhau**.
- 3.672 đường dẫn chỉ có trong OBB.
- 2.993 đường dẫn chỉ có trong Assets APK.
- Hợp của hai cây có **6.665 đường dẫn file**.

Hai cây là các phần **bổ sung cho nhau**. Ví dụ, `animation/a_qietu.skel` và `animation/a_qietu.atlas` nằm trong Assets APK, còn trang ảnh `animation/a_qietu.png` nằm trong OBB. Chỉ lấy một cây sẽ làm thiếu tài nguyên cần thiết.

### 1.2. Base hay patch?

Có thể xác định chắc chắn nguồn đóng gói: một cây thuộc **APK assets**, cây còn lại thuộc **Android OBB expansion**. Không có bằng chứng trong phép so sánh này để kết luận OBB là bản patch mới hơn, hoặc Assets APK là bản patch mới hơn: chúng không có file cùng đường dẫn để so phiên bản.

Assets APK có `res/project.manifest`, chứa metadata của hệ thống cập nhật tài nguyên; mã Lua cũng dùng `cc.AssetsManagerEx`. Điều đó cho thấy game **có cơ chế cập nhật**, nhưng không chứng minh rằng một trong hai cây khảo sát là thư mục patch đã tải. Muốn áp dụng cập nhật sau khi phát hành cần tìm thêm thư mục lưu trữ update thực tế và kiểm tra cấu hình search path, manifest và phiên bản của nó.

### 1.3. Chiến lược merge đề xuất

1. Sao chép nguyên nội dung **Assets APK** vào `public/res/`, giữ nguyên đường dẫn, tên và chữ hoa/thường.
2. Bổ sung nguyên nội dung **OBB** vào cùng `public/res/`.
3. Với hai cây khảo sát hiện tại, bước 2 không ghi đè file nào vì không có đường dẫn trùng. Thứ tự hai bước có thể đổi mà kết quả vẫn giống nhau.
4. Nếu sau này bổ sung một cây patch, **không tự động coi OBB hay APK thắng trong mọi xung đột**. Ghi nhận từng xung đột, đối chiếu manifest/version và search path của bản game tương ứng; chỉ cho patch đã xác thực ghi đè base.
5. Sau merge, kiểm tra số lượng, hash, tên có phân biệt hoa/thường và các phụ thuộc atlas. Trên máy chủ Linux, hai tên chỉ khác chữ hoa/thường có thể dẫn đến lỗi mà Windows không bộc lộ.

Tài liệu manifest gốc có 4.140 mục `assets`, gồm 2.992 đường dẫn `res/` và 1.148 mục ngoài `res/`. Cả 2.992 mục `res/` đều tồn tại trong hợp hai cây. File `project.manifest` tự thân là file thứ 2.993 của Assets APK, không nằm trong 2.992 mục đó.

**Giới hạn:** hợp hai cây bảo toàn đầy đủ 6.665 file đã khảo sát, nhưng chưa thể bảo đảm game đầy đủ 100% so với mọi bản cập nhật từ máy chủ hay dữ liệu sinh động lúc chạy. Cần kiểm tra thêm các nguồn update, tham chiếu động và tài nguyên ngoài hai cây `res`.

## 2. Spine Animation

### 2.1. Phiên bản và định dạng

Tất cả **499/499 file `.skel`** trong Assets APK đều có chuỗi phiên bản **`2.1.27`** trong 100 byte đầu. Không thấy `.skel` trong OBB.

Ví dụ header của `animation/a_qietu.skel`:

```text
1c 56 53 4a 6b 7a 38 54 57 62 4d 45 70 31 6e
73 75 44 69 39 50 65 34 61 56 78 61 77 07 32
2e 31 2e 32 37 ...
```

Phần ASCII tương ứng chứa `2.1.27`. Đây là skeleton **nhị phân**, không phải JSON. Mã game xác nhận cách dùng này: `assets/src/ComBattle/BattleLoadingLayer.lua` gọi `skeletonCache_insert(..., SkeletonFileType.SP_FILETYPE_BINARY)` với cặp `.skel` và `.atlas`.

Trong đó, riêng `animation/` có 471 `.skel`, 471 `.atlas`, 307 `.event` và 137 `.png` trong Assets APK. Các skeleton và atlas còn lại nằm ở nơi khác trong `res`.

### 2.2. Atlas và ảnh

Atlas là văn bản Spine, ví dụ `animation/a_qietu.atlas` bắt đầu bằng:

```text
a_qietu.png
size: 1613,309
format: RGBA8888
filter: Linear,Linear
repeat: none
```

Các vùng tiếp theo có thông tin như `rotate`, `xy`, `size`, `orig` và `offset`. Phải xử lý rotation và trimming theo atlas; không thể coi mỗi vùng là ảnh độc lập.

Kiểm tra 499 atlas theo các dòng tên trang ảnh có trường `size:` ngay sau đó phát hiện **500 trang ảnh**, và cả 500 đều tồn tại trong hợp hai cây. Đây là kiểm tra sự hiện diện trang ảnh, chưa phải kiểm thử runtime hay kiểm tra tất cả attachment trong skeleton.

Giữ các file `.event` cạnh skeleton khi merge. Chưa xác minh cấu trúc và cách game tiêu thụ các file này; không giả định rằng chỉ các event nội bộ Spine đã đủ tái tạo hành vi game.

### 2.3. Khuyến nghị runtime Web

**Mục tiêu tương thích là Spine runtime 2.1**, cùng major/minor với dữ liệu export 2.1.27. Tài liệu chính thức yêu cầu phiên bản major/minor của runtime khớp với phiên bản export. [Spine versioning](https://uk.esotericsoftware.com/spine-versioning)

Hướng triển khai:

1. Tìm và cố định một bản **Spine 2.1 runtime cho JavaScript** có nguồn gốc và giấy phép phù hợp, có bộ đọc binary 2.1; tích hợp renderer Canvas/WebGL hoặc adapter Pixi tương ứng.
2. Trước khi chọn bản dependency cụ thể, làm một mẫu thử nạp trực tiếp `.skel` + `.atlas` + trang ảnh, bao gồm atlas nhiều trang, rotation, skin, animation, event và alpha blending. Khảo sát này **chưa xác minh được một phiên bản `pixi-spine` cụ thể** hỗ trợ trực tiếp binary 2.1.27, nên không nên chốt số phiên bản theo phỏng đoán.
3. Không giả định `@esotericsoftware/spine-player` hoặc `spine-ts` bản hiện hành đọc được file 2.1: cần xác minh chính xác runtime 2.1 và API tương ứng trước khi dùng.
4. Nếu có dự án Spine nguồn và công cụ/editor phù hợp, có thể xuất lại sang phiên bản runtime mới hơn rồi kiểm thử toàn bộ animation. Chỉ chuyển `.skel` 2.1 thành `.json` 2.1 **không tự làm dữ liệu tương thích** với runtime major/minor mới.
5. Kiểm tra điều kiện sử dụng runtime và công cụ theo phiên bản được chọn. [Spine runtime architecture](https://uk.esotericsoftware.com/spine-runtime-architecture)

## 3. UI, spritesheet và tài nguyên khác

### 3.1. UI

Trong hai cây `res/ui/`:

| Định dạng | OBB | Assets APK |
|---|---:|---:|
| `.png` | 2.466 | 1.107 |
| `.jpg` | 94 | 57 |
| `.plist` | 0 | 9 |
| `.mp4` | 1 | 0 |
| `.csb` | 0 | 0 |
| `.json` | 0 | 0 |

Không tìm thấy `.csb` hoặc `.json` ở **bất kỳ vị trí nào trong hai cây `res`**. Vì vậy không nên thiết kế pipeline dựa trên giả định có sẵn layout Cocos Studio `.csb`/`.json` ở đây. Điều này không chứng minh toàn bộ UI được tạo bằng cách nào: cần tiếp tục đọc Lua và các nguồn ngoài `res` để tái tạo layout, tương tác và điều kiện hiển thị.

### 3.2. Cocos plist

Có 22 file `.plist`, đều là XML plist:

- 9 file trong `ui/`: đều khai báo metadata `format` bằng **2**. Ví dụ: `ui/homeNaviBtn.plist`, `ui/home_plist_day.plist`.
- 13 file trong `resManual/`: có ít nhất hai spritesheet khai báo format 2, gồm `effect_ui_skill_display.plist` và `skill_background.plist`; các plist còn lại không có trường `format` theo cấu trúc được kiểm tra và có thể phục vụ dữ liệu hiệu ứng/particle.

Không phát hiện plist khai báo format 3 trong tập này. Không nên xử lý mọi plist như spritesheet: cần phân loại theo cấu trúc và nơi Lua sử dụng. Với spritesheet format 2, parser phải bảo toàn thông tin khung hình, ảnh texture, rotation, offset và kích thước gốc.

### 3.3. Font, âm thanh, shader

- **Font:** trong hai cây `res`, có một file `.ttf`: `assets/res/UTMCAFETA.ttf`. Ngoài phạm vi `res` còn thấy font trong `assets/`; không tự đưa các file ngoài phạm vi vào manifest `res` nếu chưa xác định cách game dùng chúng.
- **Âm thanh:** 655 `.mp3` từ OBB và 294 từ Assets APK, tổng **949**. Giữ tên và cấu trúc `music/`; cần kiểm thử codec và chính sách phát âm thanh của trình duyệt.
- **Shader:** `resManual/image_wave.fsh`, `resManual/star.fsh`, `resManual/star.vsh`. Đây là mã shader dành cho pipeline gốc; cần kiểm tra và điều chỉnh khi chuyển sang WebGL, không coi là shader có thể dùng nguyên trạng.
- Ngoài ra có ảnh `.png`, `.jpg` và một `.mp4` trong UI. Giữ nguyên các loại file khi hợp nhất.

## 4. Manifest tài nguyên Web

Đề xuất tạo `InuYasha_Web/src/data/asset_manifest.json` **sau khi merge và kiểm tra**. Khóa dùng đường dẫn logic giống Lua, bắt đầu bằng `res/`; giá trị là URL tĩnh theo base URL triển khai.

Ví dụ cấu trúc:

```json
{
  "schemaVersion": 1,
  "baseUrl": "/",
  "assets": {
    "res/animation/a_qietu.skel": {
      "url": "res/animation/a_qietu.skel",
      "type": "spine-binary",
      "spineVersion": "2.1.27",
      "source": "apk-assets"
    },
    "res/animation/a_qietu.atlas": {
      "url": "res/animation/a_qietu.atlas",
      "type": "spine-atlas",
      "source": "apk-assets",
      "pages": ["res/animation/a_qietu.png"]
    },
    "res/animation/a_qietu.png": {
      "url": "res/animation/a_qietu.png",
      "type": "image",
      "source": "obb"
    },
    "res/UTMCAFETA.ttf": {
      "url": "res/UTMCAFETA.ttf",
      "type": "font",
      "source": "apk-assets"
    }
  }
}
```

`baseUrl` ở ví dụ là `/`; khi triển khai dưới một đường dẫn con, trình dựng manifest hoặc resolver phải dùng base URL thực tế. Không hard-code tiền tố tuyệt đối `/res/` nếu ứng dụng cần chạy dưới subpath.

### Quy tắc sinh và kiểm tra

- Duyệt hợp file sau merge; sinh một mục cho mỗi file với đường dẫn tương đối dùng dấu `/`, giữ nguyên chữ hoa/thường.
- Ghi nguồn `apk-assets`, `obb` hoặc patch đã xác thực; nên thêm kích thước và SHA-256 để kiểm chứng và quản lý cache. `project.manifest` gốc có MD5 và size, hữu ích để đối chiếu nguồn, nhưng không thay thế kiểm tra toàn bộ hợp file.
- Parse atlas để ghi các trang ảnh theo đường dẫn tương đối với file atlas; kiểm tra mọi trang tồn tại. Không nhầm tên region kết thúc bằng `.png` với tên trang atlas.
- Parse spritesheet plist riêng với particle plist; xác minh texture mà từng spritesheet tham chiếu.
- Quét literal đường dẫn trong Lua và kiểm tra so với manifest, đồng thời ghi nhận đường dẫn được ghép động để kiểm thử bằng dữ liệu và hành vi chạy thực tế.
- Kiểm tra URL trả về thành công trên môi trường triển khai, đặc biệt chữ hoa/thường, tên có ký tự đặc biệt, subpath và các file nhị phân.
- Sau merge hai cây hiện tại, đối chiếu **6.665 file** và hash từng file với nguồn tương ứng. Con số này thay đổi nếu chủ đích bổ sung patch hoặc tài nguyên khác.

Manifest là bản chỉ mục cho Web, không phải bằng chứng rằng mọi hành vi game đã được chuyển đổi. Các phụ thuộc động, layout UI, runtime Spine và nội dung cập nhật vẫn cần kiểm thử riêng.
