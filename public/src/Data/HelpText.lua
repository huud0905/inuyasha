-- Mô tả của nút "?" trong game. Mỗi dòng đều theo đúng việc máy chủ đang làm (soát 27/12/2026).
-- Đổi luật trong js_backend thì sửa dòng tương ứng ở đây. Không ghi con số nào sửa được trong adnim.
local CLOSE_LINE = "Nhớ bấm nhận trước khi hết giờ, sự kiện đóng rồi thì không nhận được nữa."

local HelpText = {
    -- ===== Sự kiện: khoá là số của sự kiện, hoặc tên màn =====
    TimedChargeTotal = {
        "1. Cộng tất cả số tiền bạn nạp trong thời gian sự kiện.",
        "2. Đủ mốc nào thì nhận quà mốc đó. Nạp nhiều thì nhận được cả những mốc thấp hơn.",
        "3. Mỗi mốc nhận một lần.",
        "4. " .. CLOSE_LINE,
    },
    TimedChargeSingle = {
        "1. Mỗi mốc ứng với một gói nạp. Phải nạp một lần đúng bằng số tiền ghi ở mốc.",
        "2. Nạp gói to hơn không tính cho mốc nhỏ. Nhiều lần nạp nhỏ cũng không cộng lại thành mốc lớn.",
        "3. Mỗi mốc nhận một lần trong cả sự kiện.",
        "4. " .. CLOSE_LINE,
    },
    TimedUseTotal = {
        "1. Cộng Kim Cương bạn tiêu ở mọi chỗ trong game từ lúc sự kiện mở.",
        "2. Kim Cương chỉ bị giữ tạm, như đặt đấu giá, gửi lì xì hoặc đặt cược, thì không tính.",
        "3. Tiêu đủ mốc nào thì nhận quà mốc đó, mỗi mốc một lần.",
        "4. " .. CLOSE_LINE,
    },
    TimedAccumDays = {
        "1. Ngày nào nạp từ 20.000đ trở lên thì được tính một ngày. Nạp nhiều lần trong ngày được cộng lại.",
        "2. Mỗi ngày chỉ tính một lần. Các ngày không cần liền nhau.",
        "3. Ngày mới bắt đầu lúc 0 giờ.",
        "4. Đủ số ngày của mốc nào thì nhận quà mốc đó, mỗi mốc một lần.",
        "5. " .. CLOSE_LINE,
    },
    TimedDoubleDiamond = {
        "1. Trong đợt này, mỗi gói nạp được tặng thêm Kim Cương một lần cho mỗi nhân vật.",
        "2. Mua gói này không làm mất lượt tặng của gói khác.",
        "3. Gói đã dùng lượt tặng thì mua tiếp vẫn nhận Kim Cương như bình thường.",
        "4. Đã mua gói trong đợt mà chưa được tặng thì nút Nhận sẽ sáng. Bấm vào để lấy phần còn thiếu.",
    },
    TimedChargeGiftLayer = {
        "1. Mỗi lần nạp, bạn được một lượt chọn quà ở mức bằng số tiền vừa nạp và ở mọi mức thấp hơn.",
        "2. Mỗi mức có vài món để chọn. Mỗi lượt lấy một món, mỗi món lấy một lần trong ngày.",
        "3. Lượt chọn chỉ dùng trong ngày. Sang 0 giờ thì mất lượt chưa dùng, nên hãy chọn quà ngay sau khi nạp.",
    },
    TimedPrayTree = {
        "1. Cộng Kim Cương bạn tiêu ở mọi chỗ trong game từ lúc sự kiện mở.",
        "2. Tiêu đủ mức của phần quà nào thì nhận phần quà đó, mỗi phần một lần.",
        "3. " .. CLOSE_LINE,
    },
    TimedRecruitEquipLayer = {
        "1. Cứ 24 giờ được triệu hồi miễn phí một lần. Những lần khác dùng Kim Cương, triệu hồi 10 lần một lúc thì rẻ hơn.",
        "2. Cứ 10 lần thì chắc chắn có ít nhất một món phẩm chất cao. Các lần còn lại cũng có thể ra.",
        "3. Mỗi lần triệu hồi được 10 điểm. Đủ điểm thì mở rương tích điểm, mỗi rương một lần.",
        "4. Hết sự kiện, ba người nhiều điểm nhất máy chủ nhận quà xếp hạng trong Khu Quà ngoài sảnh. Bằng điểm thì ai đạt trước xếp trên.",
        "5. " .. CLOSE_LINE,
    },
    TimedSlotLayer = {
        "1. Nạp trong lúc sự kiện đang mở, cứ đủ 20.000đ được tặng 1 vé quay. Số lẻ cộng dồn sang lần nạp sau trong cùng đợt.",
        "2. Quay thường tốn 1 vé. Quay cao cấp tốn 5 vé và quà tốt hơn.",
        "3. Quay thường được 10 điểm, quay cao cấp được 20 điểm.",
        "4. Quà trúng vào thẳng túi của bạn.",
        "5. Vé còn thừa được giữ lại cho đợt sau. Điểm và bảng xếp hạng thì mỗi đợt tính lại từ đầu.",
        "6. Hết sự kiện, ba người nhiều điểm nhất mỗi máy chủ nhận quà xếp hạng trong Khu Quà ngoài sảnh. Cần từ 500 điểm. Bằng điểm thì ai đạt trước xếp trên.",
    },
    TimedSmashEggLayer = {
        "1. Nạp trong lúc sự kiện đang mở, cứ đủ 20.000đ được tặng 1 Búa Vàng. Số lẻ cộng dồn sang lần nạp sau trong cùng đợt.",
        "2. Mỗi quả trứng tốn 1 Búa Vàng. Đập được 1 quả, 10 quả, hoặc Đập Tối Đa để dùng hết búa một lượt.",
        "3. Mỗi quả ra một món ngẫu nhiên trong danh sách quà trên màn hình, vào thẳng túi của bạn.",
        "4. Búa còn thừa không mất, được giữ lại cho đợt sau.",
    },
    TimedPointsMallLayer = {
        "1. Nạp tiền thì được điểm. Nạp càng nhiều, điểm càng nhiều.",
        "2. Dùng điểm để đổi đồ. Mỗi món có số lần đổi giới hạn.",
        "3. Đợt sau mở lại thì điểm và số lần đổi tính lại từ đầu, nên hãy đổi hết điểm trước khi hết giờ.",
    },
    ["4700"] = {
        "1. Mỗi đèn có một việc cần làm, ghi ngay dưới đèn. Làm xong thì đèn sáng và bạn nhận quà.",
        "2. Sáng 3, 5 và 7 đèn thì có thêm quà mốc.",
        "3. Sáng đủ 10 đèn thì Cây Thông rực sáng và bạn nhận quà lớn nhất.",
        "4. " .. CLOSE_LINE,
    },
    ["4413"] = {
        "1. Trong thời gian sự kiện, đánh Quyết Đấu nhận nhiều Danh Vọng hơn, số lần nhân ghi trên màn hình.",
        "2. Tính cho cả trận thắng, trận thua và Khiêu Chiến Nhanh. Quà xếp hạng hằng ngày không được nhân.",
        "3. Bạn không cần nhận gì cả, cứ đánh như bình thường.",
    },
    ["4414"] = {
        "1. Trong thời gian sự kiện, đánh Đấu Võ nhận nhiều điểm đổi quà hơn, số lần nhân ghi trên màn hình.",
        "2. Tính cho trận thắng và Khiêu Chiến Nhanh. Rương lượt đánh và điểm xếp hạng không được nhân.",
        "3. Bạn không cần nhận gì cả, cứ đánh như bình thường.",
    },
    ["4415"] = {
        "1. Trong thời gian sự kiện, Vàng nhận ở Kho Vàng tăng thêm như ghi trên màn hình.",
        "2. Tính cho Vàng khi thắng ải, mở rương và vượt hết ải. Kim Cương và món khác giữ nguyên.",
        "3. Bạn không cần nhận gì cả, cứ đánh như bình thường.",
    },
    ["4420"] = {
        "1. Trong thời gian sự kiện, Chiến Công nhận ở Mộ Thần Binh được nhân lên như ghi trên màn hình.",
        "2. Tính cho cả thắng ải, Vượt Ải Nhanh và rương sao. Màn chọn ải đã hiện số sau khi nhân.",
        "3. Bạn không cần nhận gì cả, cứ đánh như bình thường.",
    },
    ["4431"] = {
        "1. Trong thời gian sự kiện, mỗi lượt đánh Yêu Vương có thể rơi thêm món ghi trên màn hình, hạ được hay không đều tính.",
        "2. Mỗi món có tỉ lệ riêng, có thể rơi nhiều món cùng lúc. Đánh Toàn Lực được tính như 3 lượt.",
        "3. Món rơi vào thẳng túi và hiện ở màn kết quả.",
    },
    ["4433"] = {
        "1. Trong thời gian sự kiện, mỗi trận thắng Ải Thường có thể rơi thêm món ghi trên màn hình.",
        "2. Quét nhiều lượt thì mỗi lượt đều được tính. Ải Tinh Anh và Ác Mộng không tính.",
        "3. Món rơi vào thẳng túi và hiện ở màn kết quả.",
    },
    ["4416"] = {
        "1. Trong thời gian sự kiện, triệu hồi trang bị bằng Kim Cương được giảm giá như ghi trên màn hình.",
        "2. Giảm cho cả triệu hồi 1 lần và 10 lần.",
        "3. Bạn không cần nhận gì cả. Giá ở màn Triệu Hồi Trang Bị đã là giá giảm.",
    },
    ["4417"] = {
        "1. Trong thời gian sự kiện, chiêu mộ tướng bằng Kim Cương được giảm giá như ghi trên màn hình.",
        "2. Bạn không cần nhận gì cả. Giá ở màn Triệu Hồi đã là giá giảm.",
    },
    ["4418"] = {
        "1. Trong thời gian sự kiện, hợp thành ra trang bị đúng phẩm chất ghi trên màn hình thì có cơ hội được 2 món thay vì 1.",
        "2. Bạn không cần nhận gì cả, cứ hợp thành như bình thường.",
    },
    ["4419"] = {
        "1. Trong thời gian sự kiện, triệu hồi ra trang bị đúng phẩm chất ghi trên màn hình thì có cơ hội được tặng thêm một món giống hệt.",
        "2. Bạn không cần nhận gì cả, cứ triệu hồi như bình thường.",
    },
    ["4421"] = {
        "1. Xếp hạng theo tổng số tiền nạp trong thời gian sự kiện. Mỗi máy chủ có bảng xếp hạng riêng.",
        "2. Mỗi hạng cần nạp tới một mức tối thiểu. Chưa đủ mức của hạng trên thì bạn được xếp vào hạng thấp hơn mà mình đủ mức.",
        "3. Hết sự kiện, quà tự gửi vào Khu Quà ngoài sảnh. Bạn không cần bấm nhận ở đây.",
    },
    ["4422"] = {
        "1. Xếp hạng theo tổng Kim Cương đã tiêu trong thời gian sự kiện. Mỗi máy chủ có bảng xếp hạng riêng.",
        "2. Mỗi hạng cần tiêu tới một mức tối thiểu. Chưa đủ mức của hạng trên thì bạn được xếp vào hạng thấp hơn mà mình đủ mức.",
        "3. Hết sự kiện, quà tự gửi vào Khu Quà ngoài sảnh. Bạn không cần bấm nhận ở đây.",
    },
    TimedActivityRankLayer = {
        "1. Nạp tiền trong lúc sự kiện mở thì được điểm. Mỗi máy chủ có bảng xếp hạng riêng.",
        "2. Tiêu điểm ở Shop Tích Điểm không làm bạn tụt hạng. Bằng điểm thì ai đạt trước đứng trên.",
        "3. Hết sự kiện, ai đứng ở hạng có quà và có từ 100 điểm thì được gửi quà vào Khu Quà.",
    },
    TimedMountExchangeLayer = {
        "1. Cứ tiêu 10 Kim Cương ở bất cứ đâu trong game thì được 1 điểm.",
        "2. Dùng điểm để đổi phi hành khí bậc cao hơn. Phải có bậc trước thì mới đổi được bậc sau.",
        "3. Điểm cũng mua được chip của phi hành khí. Mỗi loại chip có số lần mua giới hạn.",
    },
    TimedExchange = {
        "1. Dùng Kim Cương hoặc Vàng để đổi lấy món ghi trên màn hình.",
        "2. Mỗi món có số lượt cho riêng bạn và số lượt chung của cả máy chủ. Hết lượt chung thì không ai đổi được nữa.",
        "3. Vài món cần đủ cấp hoặc đủ VIP.",
    },
    TimedMoneyTreeLayer = {
        "1. Rung cây bằng Kim Cương. Mỗi lần rung được một món quà ngẫu nhiên.",
        "2. Những lần đầu rẻ nhất. Giá tăng dần rồi giữ nguyên, không tăng mãi.",
        "3. Rung đủ số lần thì nhận thêm quà mốc. Nhận hết một trang mốc thì mở trang mốc tiếp theo.",
        "4. " .. CLOSE_LINE,
    },
    InviteFriendLayer = {
        "1. Gửi mã mời cho bạn bè. Bạn ấy chơi ở máy chủ nào cũng nhập được.",
        "2. Chỉ người mới nhập được mã: lúc tạo nhân vật, hoặc ở màn này trong 24 giờ đầu khi chưa quá cấp 40.",
        "3. Người mới đủ cấp và đủ số ngày online thì cả hai nhận quà mốc đó. Ngày không vào game thì không tính.",
        "4. Người mới nạp cộng dồn đủ 20.000đ, 100.000đ, 500.000đ từ lúc nhập mã thì cả hai có thêm quà, mỗi mốc một lần.",
        "5. Mỗi tài khoản mời được tối đa 30 bạn, tính chung cả ba máy chủ.",
        "6. Mỗi tài khoản chỉ được tính là người mới một lần. Bạn dùng chung tài khoản với bạn thì không tính.",
        "7. Dùng chung thiết bị vẫn được, nhưng mỗi thiết bị chỉ tính một người mới ở mỗi máy chủ.",
        "8. Bạn mới dùng chung mạng (wifi) với bạn thì chỉ tính tối đa 2 người.",
        "9. Hai người không nhập mã của nhau được.",
        "10. Hết thời gian ghi trên màn này thì không nhận quà được nữa, nhớ nhận trước.",
    },
    TimedAccumulatedLoginLayer = {
        "1. Mỗi ngày vào game được tính một ngày. Các ngày không cần liền nhau.",
        "2. Đủ số ngày của mốc nào thì nhận quà mốc đó, mỗi mốc một lần.",
        "3. " .. CLOSE_LINE,
    },
    DafuWengScene = {
        "1. Nạp trong lúc sự kiện đang mở, cứ đủ 20.000đ được tặng 1 Xúc Xắc. Số lẻ cộng dồn sang lần nạp sau trong cùng đợt.",
        "2. Mỗi Xúc Xắc gieo một lần, đi theo số chấm và nhận quà của ô bạn dừng lại. Gieo 10 lần thì nhận quà của cả 10 ô.",
        "3. Bấm vào một ô để xem quà của ô đó.",
        "4. Đi qua ô xuất phát là xong một vòng. Đủ số vòng thì bấm rương bên trái để nhận quà vòng, mỗi mốc một lần.",
        "5. Xúc Xắc còn thừa được giữ lại cho đợt sau. Số vòng và quà vòng chỉ tính trong đợt này, hãy nhận hết rương trước khi hết giờ.",
    },
    SkinSpinLayer = {
        "1. Mỗi đợt có một skin làm giải lớn, còn lại là quà kèm. Tỉ lệ của từng món ghi ngay trên màn hình.",
        "2. Trong quà kèm có mảnh của chính skin đó. Đủ mảnh thì vào Túi ghép thành skin.",
        "3. Trúng skin bạn đã có thì đổi thành mảnh, bằng mức phân giải.",
        "4. Quay 10 lần: băng dừng ở món hiếm nhất, sau đó hiện đủ 10 món.",
        "5. Quà vào túi ngay khi bấm quay, thoát giữa chừng cũng không mất.",
        "6. Skin của tướng nào thì chỉ tướng đó mặc được.",
    },
    LimitthebountyLayer = {
        "1. Đây là quà tặng miễn phí trong thời gian sự kiện.",
        "2. Nhân vật từ cấp 20 trở lên thì nhận được, mỗi nhân vật một lần.",
    },
    TimeSpikeLayer = {
        "1. Đây là quà tặng miễn phí trong thời gian sự kiện.",
        "2. Nhân vật từ cấp 10 trở lên thì nhận được, mỗi nhân vật một lần.",
    },
    TimeSpikeKingLayer = {
        "1. Tổng số tiền đã nạp đạt mức ghi ở gói nào thì gói đó được mở khoá.",
        "2. Gói đã mở khoá mua bằng Kim Cương với giá ghi trên gói.",
        "3. Mỗi gói mua một lần trong cả sự kiện.",
    },
    ShaDianBaoZangLayer = {
        "1. Tổng số tiền đã nạp đạt mức ghi ở gói nào thì gói đó được mở khoá.",
        "2. Gói có ghi giá Kim Cương thì trả thêm số Kim Cương đó khi nhận.",
        "3. Mỗi gói nhận một lần.",
    },
    ActiveFeedbackLayer = {
        "1. Quà chia theo thời gian online 30, 60 và 120 phút.",
        "2. Mỗi phần quà nhận một lần.",
    },
    IntegralRankingScene = {
        "1. Cứ tiêu 10 Kim Cương ở bất cứ đâu trong game thì được 1 điểm.",
        "2. Đủ điểm của rương nào thì mở rương đó, mỗi rương một lần.",
        "3. Bảng xếp hạng chỉ để xem ai nhiều điểm hơn, không có quà theo hạng.",
    },
    LimitStoreScene = {
        "1. Mỗi lượt hàng bày 6 món, rẻ hơn mua ở nơi khác. Mỗi món mua một lần trong lượt hàng đó.",
        "2. Hết giờ đếm ngược thì có hàng mới, không mất gì.",
        "3. Muốn đổi hàng sớm thì dùng 1 Lệnh Làm Mới hoặc Kim Cương. Đổi bằng Kim Cương càng nhiều lần thì càng đắt.",
    },
    YiJiDuoBaoLayer = {
        "1. Đã nạp từ 20.000đ trở lên thì được tham gia.",
        "2. Bấm tham gia rồi nhận quà ngay, không phải chờ quay số.",
        "3. Mỗi nhân vật tham gia một lần.",
    },
    OpenSeriveCompetitionLayer = {
        "1. Có 7 mục tiêu cho 7 ngày, như đạt cấp hoặc đạt lực chiến.",
        "2. Đạt mục tiêu nào thì nhận quà mục tiêu đó, mỗi mục một lần.",
    },
    LimittedTimedRecruitLayer = {
        "1. Cứ 20 giờ được chiêu mộ miễn phí một lần. Những lần khác dùng Kim Cương, chiêu mộ 10 lần một lúc thì rẻ hơn.",
        "2. Mỗi lần có 1% cơ hội trúng Tướng Đỏ. Chiêu mộ đủ 100 lần mà chưa trúng thì chắc chắn trúng. Trúng rồi thì đếm lại từ đầu.",
        "3. Khi trúng, bạn tự chọn một tướng trong danh sách của mục đang mở.",
        "4. Mỗi lần được 10 điểm. Đủ điểm thì mở rương, mỗi rương một lần.",
        "5. Đủ 1.000 điểm (100 lần) mới vào bảng xếp hạng. Hết sự kiện, quà xếp hạng tự gửi vào Khu Quà ngoài sảnh. Bằng điểm thì ai đạt trước xếp trên.",
    },
    DinnerLayer = {
        "1. Mỗi ngày có 3 bữa: 12 đến 14 giờ, 18 đến 20 giờ và 21 đến 23 giờ.",
        "2. Vào đúng giờ thì bấm nhận, mỗi bữa một lần.",
        "3. Lỡ bữa nào thì mất bữa đó, không nhận bù được.",
    },
    LuckyCatLayer = {
        "1. Mỗi lượt tốn 1 Mèo Thần Tài và được Vàng. Cấp nhân vật càng cao, Vàng càng nhiều.",
        "2. Mèo có 6 bậc. Bậc càng cao thì mỗi lượt được càng nhiều Vàng.",
        "3. Sau mỗi lượt, mèo có thể lên bậc. Bậc mới chỉ giữ trong 5 phút, nên hãy dùng tiếp ngay.",
        "4. Số lượt mỗi ngày tăng theo VIP, tính lại lúc 0 giờ.",
    },
    MonthlySignLayer = {
        "1. Mỗi ngày điểm danh một lần, miễn phí.",
        "2. Lỡ ngày nào thì có thể bù ngày đó bằng 50 Kim Cương, miễn là còn trong tháng.",
        "3. Sang tháng mới, bảng điểm danh bắt đầu lại từ ngày 1.",
    },
    VipWelfareLayer = {
        "1. Mỗi ngày nhận một lần, làm mới lúc 0 giờ.",
        "2. Ai cũng nhận được, kể cả VIP 0. VIP càng cao thì quà càng nhiều.",
        "3. Hôm nay không nhận thì mai không được cộng dồn.",
    },
    LevelPlanLayer = {
        "1. Cần VIP 11 trở lên.",
        "2. Mỗi gói giá 1.500 Kim Cương. Nhân vật đạt cấp ghi ở gói thì mua được và nhận ngay số Kim Cương ghi trên gói.",
        "3. Mỗi gói mua một lần.",
    },
    CDKExchangeLayer = {
        "1. Nhập mã quà rồi bấm đổi, quà vào thẳng túi của bạn.",
        "2. Mỗi nhân vật dùng mỗi mã một lần.",
        "3. Mã có thể hết hạn hoặc hết lượt dùng.",
    },
    ShiWanDiamond = {
        "1. Tính tổng số ngày bạn vào game. Các ngày không cần liền nhau.",
        "2. Đủ số ngày của mốc nào thì nhận Kim Cương của mốc đó, mỗi mốc một lần.",
        "3. Từ 1/1/2027, các mốc sau ngày 30 cần VIP 4 trở lên. VIP càng cao thì nhận càng nhiều.",
    },
    OldUserComeBackLayer = {
        "1. Dành cho nhân vật từ cấp 30, nghỉ chơi từ 14 ngày trở lên rồi quay lại.",
        "2. Quay lại là nhận ngay một phần quà trở về. Sau đó mỗi ngày vào game nhận thêm một phần, tổng cộng 7 phần.",
        "3. Bạn có 14 ngày để nhận đủ 7 phần.",
    },

    -- ===== Màn chính trong game =====
    AdventureNormal = {
        "1. Mỗi trận tốn Thể Lực. Thắng thì nhận EXP, Vàng và đồ rơi.",
        "2. Mỗi ải có tối đa 3 sao. Đủ sao trong chương thì mở được rương của chương đó.",
        "3. Sao kiếm được ở đây dùng để Ngộ Đạo trong mục Tu Luyện, giúp cả đội mạnh lên.",
        "4. Ải đã qua có thể đánh lại nhiều lần để gom đồ.",
        "5. Thể Lực tự hồi 1 điểm mỗi 6 phút khi chưa đầy.",
        "6. Bật Auto mà thua một ải thì game đánh lại ải đó thêm 2 lần, vẫn thua mới sang ải khác. Thua không mất Thể Lực.",
        "7. Rương sao và rương đường của mỗi chương cho Kim Cương, chương càng về sau càng nhiều. Kim Cương được cộng thêm theo VIP và theo số ngày chăm. Cách tính xem ở nút ? của Kho Báu.",
    },
    AdventureElite = {
        "1. Mỗi ngày có hai đợt, lúc 0 giờ và 18 giờ. Mỗi đợt được bù lại thành 3 lượt.",
        "2. Lượt không cộng dồn, nên hãy đánh hết trước 18 giờ và trước 0 giờ.",
        "3. Thắng một ải thì mở ải kế tiếp.",
        "4. Lần đầu qua mỗi ải có quà riêng, nhớ bấm nhận. Trong đó có ít nhất 1.000 Kim Cương, cộng thêm theo VIP và theo số ngày chăm. Cách tính xem ở nút ? của Kho Báu.",
        "5. Mỗi trận tốn 10 Thể Lực. Kim Cương chỉ rơi trong vài trận đầu của ngày.",
    },
    AdventureBoss = {
        "1. Đánh thường tốn 1 lượt và 5 Thể Lực. Đánh Toàn Lực tốn 3 lượt và 15 Thể Lực, bù lại Công của đội tăng gấp 3 và ra trận đã đầy Nộ.",
        "2. Sức của Yêu Vương tính theo chính đội hình của bạn, nên đội mạnh hay yếu đều đánh được.",
        "3. Yêu Vương không gục ngay trong trận. Hết trận, sát thương bạn gây ra mới trừ vào thanh máu ở màn ngoài.",
        "4. Lượt tự hồi mỗi 30 phút. Có thể mua thêm, số lần mua tăng theo VIP.",
        "5. Mỗi trận được điểm, từ 18 đến 20 giờ được gấp đôi. Đủ điểm trong ngày thì mở rương ở Nhận Phần Thưởng.",
        "6. Mỗi tuần, 10 người nhiều điểm nhất nhận mảnh Bảo Vật Cam trong Khu Quà.",
    },
    AdventureNightmare = {
        "1. Quái mạnh hơn Ải Thường nhiều, đồ rơi cũng quý hơn. Mỗi trận tốn 10 Thể Lực.",
        "2. Qua hết các ải của một chương thì mở chương kế tiếp.",
        "3. Đủ sao trong chương thì mở được rương sao.",
        "4. Số lần đánh mỗi ải làm mới lúc 0 giờ. Hết lượt có thể đặt lại bằng Kim Cương.",
    },
    XzyyMainScene = {
        "1. Mỗi ngày có 20 lượt, làm mới lúc 0 giờ. Lượt không cộng dồn.",
        "2. Bạn leo tiếp từ tầng đang đứng, không bao giờ bị đưa về tầng đầu.",
        "3. Trước mỗi ải, chọn mức 1, 2 hoặc 3 sao. Mức càng nhiều sao thì đối thủ càng mạnh.",
        "4. Dùng sao để chọn bùa lợi, giúp cả đội mạnh hơn khi leo tiếp.",
        "5. Vượt Ải Nhanh giúp quét những ải bạn đã đạt 3 sao. Mỗi ải quét tốn một lượt.",
        "6. Bảng xếp hạng tính theo tổng số sao. Mỗi tuần, Top 10 nhận Kim Cương trong Khu Quà.",
        "7. Công Huân kiếm được dùng để mua đồ ở mục Đổi Thưởng.",
    },
    LightenStarScene = {
        "1. Dùng sao kiếm được ở Mạo Hiểm và Vàng để Ngộ Đạo.",
        "2. Mỗi lần Ngộ Đạo cộng thêm Công, Thủ hoặc HP. Phần đã cộng là vĩnh viễn.",
        "3. Ngộ Đạo đủ số lần thì tư chất của Nhân Vật Chính tăng lên.",
        "4. Ngộ Đạo Nhanh làm tối đa 10 lần một lúc.",
        "5. Các bậc sau cần đủ cấp nhân vật.",
    },
    ShrineScene = {
        "1. Dùng Đá Vinh Dự để nuôi ba viên hồn: một viên cộng HP, một viên cộng Công, một viên cộng Thủ cho cả đội.",
        "2. Cứ tổng cấp của các viên tăng thêm 10 thì giới hạn Hoạt Lực tăng 1.",
        "3. Tăng Lv Nhanh và Tăng Tối Đa giúp dùng nhiều đá một lúc.",
        "4. Đá phẩm chất thấp được dùng trước, đá tốt được giữ lại sau cùng.",
    },
    XunYuScene = {
        "1. Mỗi lượt Tầm Ngọc nhận Vàng, EXP và có thể nhặt được đồ.",
        "2. Giữ được tối đa 25 lượt, cứ 15 phút hồi 1 lượt. Vài mốc Ngộ Đạo giúp giữ được nhiều lượt hơn.",
        "3. Hết lượt có thể mua thêm. Số lần mua mỗi ngày tăng theo VIP.",
        "4. Đủ số lượt trong ngày thì mở được các rương phía trên. 0 giờ đếm lại từ đầu, rương chưa mở sẽ mất.",
    },
    TimedTreasure = {
        "1. Chọn một trong các kho báu bên trái. Mỗi kho báu cho một loại quà khác nhau.",
        "2. Mỗi kho báu có 5 lượt mỗi ngày, không tốn Thể Lực, làm mới lúc 0 giờ.",
        "3. Gây sát thương càng cao thì quà mỗi lượt càng nhiều. Mức quà ghi ở bảng bên phải.",
        "4. Đạt mốc sát thương thì nhận thêm Kim Cương ở ô phía dưới, gốc 400 mỗi mốc. Sang ngày mới các mốc mở lại từ đầu.",
        "5. Số Kim Cương đó được cộng thêm theo VIP: VIP 1 +3%, VIP 6 +20%, VIP 12 +50%, từ VIP 20 là +100%.",
        "6. Chăm: ngày nào mở đủ 5 rương Nhiệm Vụ Ngày thì được tính 1 ngày. Đủ 7 ngày được +10%, đủ 14 ngày được +20%. Mỗi ngày bỏ lỡ bị trừ 7 ngày.",
    },
    GoddessKissScene = {
        "1. Mỗi ngày có 5 lượt Ước. Mỗi lượt thắp sáng ngẫu nhiên từ 1 đến 6 viên ngọc.",
        "2. Chưa ưng thì bấm Đổi Vận để thắp thêm ngọc. Mỗi ngày có 5 lần Đổi Vận miễn phí, sau đó tốn vật phẩm hoặc Vàng.",
        "3. Bấm OK để chốt lượt. 1, 2, 3, 4, 5, 6 viên ngọc cho 1, 3, 6, 10, 15, 20 điểm.",
        "4. Đủ điểm thì nhận quà ở mục Nhận Thưởng.",
    },
    GrabTreasureScene = {
        "1. Gom đủ mảnh thì ghép được Bảo Vật: Thú Cưỡi và Sách.",
        "2. Mỗi lần Tầm Bảo tốn 2 Hoạt Lực. Thắng thì nhận Vàng, EXP và có cơ hội được mảnh.",
        "3. Đối thủ có nút Cướp Mảnh đang giữ đúng mảnh bạn tìm. Cướp được thì họ mất 1 mảnh.",
        "4. Đối thủ tên Bóng chỉ là hình bóng của người chơi khác, đánh không ai mất mảnh.",
        "5. Mỗi ngày một người mất nhiều nhất 3 mảnh, và không bị cùng một người cướp hai lần. Từ 0 đến 8 giờ không ai bị cướp.",
        "6. Bấm Đình Chiến thì 2 giờ không ai cướp được mảnh của bạn, dùng nhiều lần thì cộng thêm giờ. Đi cướp người khác thì mất Đình Chiến.",
        "7. Đối thủ càng mạnh hơn bạn thì càng khó thắng.",
        "8. Tự Động Tìm Báu đánh nhiều lần liền. Hợp Nhanh ghép hết số mảnh đang đủ.",
    },
    GodDomainStartScene = {
        "1. Hai phe, mỗi phe 5 người, tranh 5 cứ điểm. Bấm chiếm, sau 10 giây cứ điểm về phe mình và sinh điểm Tài Nguyên. Giữ càng nhiều cứ điểm, điểm lên càng nhanh.",
        "2. Phe đủ 2.000 điểm Tài Nguyên trước thì thắng. Hết 30 phút thì phe nhiều điểm hơn thắng.",
        "3. Cứ điểm có địch thì phải đánh thắng hết mới chiếm được. Trận đánh thật bằng đội hình. Bị hạ thì về điểm xuất phát chờ 30 giây, muốn hồi sinh ngay thì tốn 30 Kim Cương. Người trong đội vào chung một phe, ai chưa vào kịp thì máy đánh thay. Chỗ còn lại là đội hình người chơi gần Lực Chiến của đội, do máy điều khiển.",
        "4. Chiếm xong một cứ điểm được 100 Vinh Dự. Đánh thắng được 120, đánh thua được 40. Mỗi ngày chỉ 30 lần chiếm và 30 lần đánh đầu tiên có Vinh Dự.",
        "5. Rương Ngày mở theo số trận và Chiến Tích trong ngày. Thắng một lần đánh hoặc chiếm xong một cứ điểm được 10 Chiến Tích. Trận phải có ít nhất một lần đánh hoặc chiếm mới được tính. 0 giờ mỗi ngày tính lại từ đầu.",
        "6. Vinh Dự dùng để đổi đồ trong cửa hàng. Bảng xếp hạng tính theo Vinh Dự kiếm được trong tuần, bằng nhau thì ai đạt trước đứng trên.",
        "7. Lập đội tối đa 3 người, mời bạn bè hoặc người cùng Công Hội đang mở game. Đội trưởng bấm bắt đầu thì cả đội vào chung một trận.",
        "8. Mở ô khảm để gắn kỹ năng. Không gắn được hai kỹ năng cùng loại.",
        "9. 0 giờ thứ Hai chốt hạng tuần và gửi quà vào Khu Quà, rồi bảng xếp hạng tính lại từ đầu. Vinh Dự bạn đang có thì giữ nguyên.",
    },
    CSBSecondScene = {
        "1. 32 người có Lực Chiến cao nhất của cả ba máy chủ vào Top 32. Danh sách chốt lúc 0 giờ thứ Hai.",
        "2. Có 4 bảng, cùng 32 người nhưng xếp cặp khác nhau. Mỗi cặp đánh 2 trận, hoà 1-1 thì đánh thêm trận thứ ba.",
        "3. Hệ thống tự cho hai đội hình đánh với nhau. Bấm vào trận để xem lại.",
        "4. Quà tính theo hạng cao nhất của bạn trong 4 bảng. 23 giờ Chủ Nhật gửi quà vào Khu Quà.",
    },
    UnchartedTerritoryMainScene = {
        "1. Phải đủ 6 tướng trong đội hình mới vào được. Mỗi ngày có 10 lượt, ghép trận và chiếm lãnh địa đều tốn 1 lượt.",
        "2. Ghép trận là đánh với đội hình của người chơi có Lực Chiến gần bằng bạn. Trận nào quá 30 hiệp thì bên tấn công thua.",
        "3. Thắng được 1 sao và 80, 90 hoặc 100 Uy Vọng tuỳ khu. Đủ 5 sao thì lên khu tiếp theo, có 3 khu. Ở khu 3, thua bị trừ 1 sao, hết sao mà thua nữa thì xuống khu 2.",
        "4. Thua thì được chọn mượn 1 tướng của đội vừa thắng bạn. Có 3 ô Lính Thuê để giữ tướng mượn, kéo vào đội hình để dùng ở Bí Cảnh.",
        "5. Lãnh địa trống thì chiếm được ngay, có người giữ thì phải thắng họ. Chiếm được thì nhận 50 Uy Vọng và được bảo hộ 30 giây. Mỗi khu bạn chỉ giữ một lãnh địa.",
        "6. Giữ lãnh địa thì mỗi giây sinh 1, 2 hoặc 4 Linh Khí tuỳ khu, tính nhiều nhất 2 giờ mỗi ngày. Mở lại Bí Cảnh để nhận. Linh Khí dùng để mua đồ ở Tiệm Bí Cảnh.",
        "7. Trong lúc giữ, đội của bạn yếu dần: mỗi phút giảm 1% chỉ số, nhiều nhất 50%.",
        "8. Đủ số trận thắng thì nhận quà theo mốc. Số trận thắng cộng dồn qua các ngày, mỗi mốc nhận một lần. Bảng xếp hạng tính theo Uy Vọng.",
    },
    FairPvpScene = {
        "1. Mỗi ngày có 10 lượt miễn phí. Hết lượt thì mua thêm, mỗi lượt 500 Kim Cương.",
        "2. Trận đấu dùng đội hình xếp trong màn này. Mọi tướng cùng cấp 100 và có chỉ số chuẩn, không tính trang bị hay Lực Chiến của bạn.",
        "3. Có 3, 4 hoặc 5 tướng cùng phe thì cả đội tăng 10%, 15% hoặc 20% Máu, Công và Thủ. Ô 1–3 là hàng đầu, ô 4–6 đứng sau: nên để tướng nhiều Máu ở hàng đầu.",
        "4. Đối thủ là người chơi có điểm gần bằng bạn. Trận nào quá 30 hiệp thì bên tấn công thua.",
        "5. Thắng được 10 điểm, thua bị trừ 10 điểm. Bảng xếp hạng tính theo điểm, bằng điểm thì ai đánh ít trận hơn đứng trên.",
        "6. Thắng 1, 3 và 6 trận trong ngày thì mở được rương có 700, 800 và 600 Kim Cương, ai cũng như nhau. Số trận thắng và rương tính lại lúc 0 giờ.",
        "7. Mỗi mùa dài một tuần. 23 giờ Chủ Nhật chốt hạng, 50 người đầu nhận quà trong Khu Quà. Phải đánh ít nhất 1 trận trong tuần mới có hạng.",
        "8. Từ 0 giờ thứ Hai mọi người bắt đầu lại với 1.000 điểm.",
    },
    GuildPvpScene = {
        "1. Vòng đầu mỗi tuần, các Công Hội trong máy chủ được ghép cặp theo tổng quỹ. Từ vòng sau, hội có số trận thắng gần bằng nhau thì gặp nhau.",
        "2. Mỗi hội có 3 đội, mỗi đội 4 người. Đội nào đấu đội nấy, từng người một, ai thua thì người sau vào thay. Hội thắng ít nhất 2 đội là thắng trận.",
        "3. Người có Lực Chiến cao hơn thì dễ thắng hơn, nhưng vẫn có may rủi. Vị trí trống là thiếu một người đánh.",
        "4. Hội Trưởng, Hội Phó và Tinh Anh được xếp đội và Cổ Vũ. Chưa xếp thì hệ thống tự chia 12 người mạnh nhất vào 3 đội.",
        "5. Mỗi lần Cổ Vũ tốn 50 Kim Cương và tăng 10% sức cho một đội đến hết tuần. Mỗi người Cổ Vũ một lần mỗi tuần, mỗi đội nhận nhiều nhất 10 lần.",
        "6. Có 5 vòng: 32, 16, 8, 4 và 2, đánh lúc 19 giờ từ thứ Ba đến thứ Bảy. Đặt cược và Cổ Vũ khoá lúc 18 giờ.",
        "7. Mỗi vòng đặt cược một lần, tốn 200, 300, 400, 500 và 600 Kim Cương. Sau 19 giờ mở bảng cược để nhận thưởng. Đoán đúng được trả theo tỉ lệ trên bảng, cao nhất gấp 5 lần. Đoán sai thì mất Kim Cương đã đặt.",
        "8. Hết tuần, các hội xếp hạng theo số trận thắng, bằng nhau thì theo số đội thắng. Từ 0 giờ thứ Hai, mỗi thành viên vào màn Công Hội nhận quà như bảng Phần Thưởng, kèm Vàng.",
        "9. Vào hội sau 18 giờ thứ Bảy thì không có quà của tuần đó. Mỗi tuần tính lại từ 0 giờ thứ Hai.",
    },
    GuildBossLayer = {
        "1. Mỗi ngày có 2 lượt. Hết lượt thì mua lại bằng 100 Kim Cương, nhiều nhất 5 lần mỗi ngày.",
        "2. Lượt đánh và bảng xếp hạng tính lại lúc 0 giờ.",
        "3. Sát thương của cả hội cộng dồn vào máu Yêu Vương. Hạ được thì Yêu Vương lên cấp và nhiều máu hơn.",
        "4. Mỗi lượt được Vàng theo sát thương gây ra, từ 5.000 đến 100.000.",
        "5. Cổ Vũ thì cả hội tăng 20% sát thương trong 30 phút.",
        "6. Xếp hạng tính theo tổng sát thương trong ngày, chỉ để so tài, không có quà theo hạng.",
    },
    GGZJHomeScene = {
        "1. Có 15 ải, đánh lần lượt. Đối thủ là đội hình của người chơi khác.",
        "2. Mỗi trận tốn 2 Hoạt Lực. Thua thì đánh lại ải đó.",
        "3. Qua ải 3, 6, 9, 12 và 15 thì mở được rương. Qua cả 15 ải thì nhận thêm quà.",
        "4. Đối thủ quá mạnh thì bấm làm mới để đổi người khác, tốn 20 Kim Cương.",
        "5. Mỗi ngày thuê được 1 Lính Thuê, của thành viên cùng Công Hội hoặc của hệ thống.",
        "6. Kéo tướng để đổi vị trí ra trận.",
        "7. Ải tính lại lúc 0 giờ. Từ 23:50 đến 24:00 không đánh được.",
    },
    MoveSoulHero = {
        "1. Di Hồn đổi một tướng thành tướng khác, giữ nguyên cấp, Đột Phá và Chuyển Sinh.",
        "2. Chỉ đổi được sang các tướng hiện ra trong danh sách.",
        "3. Nhân vật chính và tướng đang mặc Thời Trang thì không Di Hồn được.",
        "4. Tốn Kim Cương. Tư chất, Đột Phá và Chuyển Sinh càng cao thì càng tốn.",
    },
    MoveSoulTreasure = {
        "1. Di Hồn đổi một Bảo Vật thành Bảo Vật khác, giữ nguyên cấp và bậc.",
        "2. Chỉ đổi được sang Bảo Vật cùng loại và cùng phẩm chất, từ tư chất 10 trở lên.",
        "3. Sách EXP và Ngựa EXP không Di Hồn được.",
        "4. Tốn Kim Cương. Bậc càng cao thì càng tốn.",
    },
    GodWeaponLayer = {
        "1. Nâng Thần Khí bằng Trang Bị từ phẩm chất Cam trở lên, chưa cường hoá và chưa đột phá. Đồ đã dùng thì mất.",
        "2. Mỗi lần bỏ từ 1 đến 4 món. Phẩm chất càng cao thì càng nhiều EXP, đồ thuộc bộ nhiều hơn đồ lẻ.",
        "3. Với mỗi Thần Khí, lần Tăng Lv đầu được gấp 8 EXP, lần 2 và 3 gấp 4, lần 4 đến 7 gấp 2, từ lần 8 thì như thường.",
        "4. Nút N.Liệu tự bỏ đồ vào ô theo thứ tự Cam, Hồng, Đỏ, Vàng.",
        "5. Nút Tối Đa chỉ dùng đồ Cam và không được nhân EXP. Số món nó dùng cũng tính vào số lần Tăng Lv ở trên.",
        "6. Thần Khí cấp càng cao thì chỉ số của tướng mang nó càng tăng.",
    },
    ArenaHomeScene = {
        "1. Đánh người xếp trên mình. Thắng thì bạn lấy hạng của họ, họ xuống hạng của bạn.",
        "2. Mỗi trận tốn 2 Hoạt Lực. Thua không bị tụt hạng.",
        "3. Mỗi lần lập kỷ lục hạng mới thì được thưởng thêm Kim Cương.",
        "4. 22 giờ mỗi ngày chốt hạng. Quà theo hạng gửi vào Khu Quà ngoài sảnh.",
        "5. Danh Vọng kiếm được dùng để đổi đồ ở nút Đổi. Vài món cần đủ hạng.",
    },
    RecruitScene = {
        "1. Có ba cách triệu hồi: Mộng Cảnh, Túc Mệnh và Linh Hồn. Loại tướng có thể ra ghi ở đầu mỗi thẻ.",
        "2. Túc Mệnh và Linh Hồn có lần miễn phí theo giờ. Khi có, chữ miễn phí hiện ngay trên thẻ.",
        "3. Mộng Cảnh: triệu hồi 10 lần một lúc chắc chắn có ít nhất 1 tướng tư chất 10 trở lên.",
        "4. Linh Hồn: trong 10 lần liên tiếp chắc chắn có ít nhất 1 tướng tư chất 13 trở lên.",
        "5. Trùng tướng thì được thêm thẻ của tướng đó, dùng để Đột Phá hoặc Chuyển Hóa.",
    },
    InstanceNewMainScene = {
        "1. Chọn ải và độ khó rồi lập đội 3 người. Tìm Nhanh giúp ghép đội ngay, thiếu người thì hệ thống tự thêm.",
        "2. Mỗi ngày có 3 lượt, làm mới lúc 0 giờ.",
        "3. Lần đầu qua mỗi ải có quà riêng.",
        "4. Qua ải rồi thì cho một tướng Trấn Thủ ải đó, tốn Thể Lực. Đủ 12 giờ thì vào nhận quà.",
        "5. Muốn nhận quà Trấn Thủ sớm thì trả Kim Cương.",
        "6. Huy Chương kiếm được dùng để đổi đồ ở Shop Phụ Bản.",
    },
    WrestleRaceScene = {
        "1. Mỗi trận tốn 1 lượt và Hoạt Lực. Lượt tự hồi mỗi giờ, giữ được tối đa 10 lượt, có thể mua thêm.",
        "2. Thắng được 10 điểm, thua vẫn được 5 điểm. Đánh Toàn Lực tốn 2 lượt và được gấp đôi điểm.",
        "3. Bảng xếp hạng tính theo điểm.",
        "4. Mỗi mùa kéo dài 2 hoặc 3 ngày và chốt lúc 23 giờ. Xem đồng hồ đếm ngược trên màn hình để biết giờ chốt.",
        "5. 23 giờ mỗi ngày có quà Vàng theo hạng, hết mùa thì có quà lớn hơn. Quà gửi vào Khu Quà ngoài sảnh.",
        "6. Đánh đủ số lượt trong ngày thì mở được các rương ở góc trên. Nhớ mở trước 0 giờ.",
    },
    PetTeamHuntScene = {
        "1. Mỗi ngày có 3 lượt săn. Hết lượt có thể mua thêm bằng Kim Cương.",
        "2. Đội có 3 người. Thiếu người thì hệ thống tự thêm cho đủ. Ghép đội cao cấp tốn thêm Kim Cương.",
        "3. Kéo hình người chơi để đổi thứ tự ra trận.",
        "4. Thắng thì nhận mảnh của Sủng Vật đang hiện trên màn hình cùng Xu Sủng Vật.",
        "5. Muốn săn Sủng Vật khác thì bấm Làm Mới. Mỗi ngày có 5 lần làm mới miễn phí.",
    },
    BattlePassScene = {
        "1. Mỗi mùa dài 30 ngày. Hết mùa thì điểm và cấp tính lại từ đầu.",
        "2. Điểm Nhiệm Vụ Ngày cũng là điểm Chiến Lệnh. Cứ 150 điểm lên 1 cấp, cao nhất là cấp 50.",
        "3. Nhiệm vụ tuần mở dần theo từng tuần và cho nhiều điểm hơn.",
        "4. Mỗi cấp có một phần quà miễn phí. Mở Cao Cấp thì có thêm hàng quà thứ hai, nhận được cả những cấp đã qua.",
        "5. Sau cấp 50, người đã mở Cao Cấp cứ 150 điểm được 1 rương bí ẩn. Mở Cao Cấp muộn vẫn được tính điểm đã tích.",
        "6. Thiếu điểm thì mua cấp bằng Kim Cương được.",
        "7. Nhớ nhận hết quà trước khi mùa kết thúc.",
    },
    DailyTasksLayer = {
        "1. Làm các việc trong danh sách để được điểm. Bấm Đi để tới đúng chỗ cần làm.",
        "2. Đủ điểm thì mở được các rương ở phía trên.",
        "3. 0 giờ mỗi ngày, danh sách và điểm làm lại từ đầu. Nhớ mở rương trước giờ đó.",
        "4. Mở đủ 5 rương là được tính 1 ngày chăm. Đủ 7 ngày thì Kim Cương ở Kho Báu và rương chương tăng 20%, đủ 14 ngày tăng 40%. Mỗi ngày bỏ lỡ bị trừ 7 ngày.",
    },
    GuildHomeScene = {
        "1. Xây Dựng: mỗi ngày một lần, góp Kim Cương để hội có quỹ và bạn có điểm Cống Hiến. Lượt xây dựng làm mới lúc 0 giờ.",
        "2. Shop: dùng Cống Hiến để mua đồ. Cấp cửa hàng của hội càng cao thì càng nhiều món.",
        "3. Hoạt Động Công Hội: đánh Boss Công Hội và Phó Bản cùng cả hội.",
        "4. Lính Thuê: cho hội mượn tướng của bạn, người khác thuê thì bạn được Hoạt Lực.",
        "5. Quản Lý: Hội Trưởng và Phó Hội Trưởng dùng quỹ hội để nâng cấp các công trình.",
        "6. Hội Trưởng vắng mặt đủ 7 ngày thì thành viên có thể luận tội để thay người.",
    },
    GuildWeekLayer = {
        "1. Cả hội cùng góp điểm trong tuần. Đủ mốc thì mọi người trong hội đều có quà.",
        "2. Mỗi người góp tối đa 100 điểm mỗi ngày. Các cách góp điểm ghi ở bên phải.",
        "3. Bạn phải tự góp từ 100 điểm trong tuần thì mới nhận được quà mốc.",
        "4. 0 giờ thứ Hai bắt đầu tuần mới, điểm tính lại từ đầu.",
        "5. Vào hội giữa tuần thì sang tuần sau mới nhận được quà mốc.",
    },
    FriendScene = {
        "1. Mỗi ngày tặng Hoạt Lực cho mỗi người bạn một lần. Tặng không làm bạn mất Hoạt Lực.",
        "2. Hoạt Lực bạn bè tặng nằm ở mục Hoạt Lực, nhớ vào nhận.",
        "3. Tìm bạn mới ở mục Đề Cử. Người trong Danh Sách Chặn không gửi lời mời cho bạn được.",
    },
    RankScene = {
        "1. Chọn loại xếp hạng ở bên trái, chọn phạm vi ở hàng trên: máy chủ của bạn, liên máy chủ hoặc bạn bè.",
        "2. Bấm vào một người để xem hồ sơ và đội hình của họ.",
        "3. Mỗi ngày, ở mỗi bảng bạn được khen một người và nhận Vàng.",
    },
    MysticalStoreScene = {
        "1. Mua đồ bằng Mảnh Hồn. Mảnh Hồn có được khi Chuyển Hóa tướng tư chất cao.",
        "2. Cứ 2 giờ shop tự bày hàng mới và bạn được thêm lượt làm mới miễn phí.",
        "3. Hết lượt miễn phí thì dùng 1 Lệnh Làm Mới hoặc Kim Cương.",
        "4. Món có chữ Duyên là món hợp với tướng bạn đang có trong đội.",
    },
    EquipCompose = {
        "1. Đặt 5 món cùng phẩm chất để hợp thành 1 món phẩm chất cao hơn.",
        "2. Muốn ra đúng loại, ví dụ vũ khí, thì đặt 5 món cùng loại đó.",
        "3. Hợp Nhanh giúp hợp nhiều lần một lúc.",
        "4. Đá quý: 4 viên cùng loại cùng cấp hợp thành 1 viên cấp cao hơn. Từ Lv16 cần 5 viên.",
        "5. Có Đá Song Sinh đúng cấp muốn ra thì nhận 2 viên, mỗi lần tốn 1 Đá Song Sinh. Đá này tự được dùng khi bấm Hợp Thành.",
        "6. Hợp Nhanh và nâng đá đang gắn trên tướng không dùng Đá Song Sinh.",
    },
    EquipEnhance = {
        "1. Cường hóa tốn Vàng và tăng chỉ số của món trang bị.",
        "2. Cấp cường hóa cao nhất bằng hai lần cấp nhân vật của bạn.",
        "3. Muốn lấy lại nguyên liệu đã dùng thì vào Hoàn Trả ở mục Chuyển Hóa.",
    },
    HeroListScene = {
        "1. Tăng Lv: tốn Đá Hồn và Vàng. Cấp tướng không vượt quá cấp nhân vật của bạn.",
        "2. Đột Phá: tốn Đá Đột Phá và Vàng. Bậc cao cần thêm thẻ của chính tướng đó. Mỗi bậc mở thêm thiên phú.",
        "3. Chuyển Sinh: dùng Đan Chuyển Sinh lấp đầy các ô, đủ ô thì tướng lên một bậc chuyển sinh.",
        "4. Kết Giới: gắn Linh Châu vào 6 ô để tăng chỉ số.",
        "5. Yêu Hóa: mở khi tướng đã đột phá đủ bậc.",
        "6. Đủ mảnh thì ghép tướng mới ở mục Mảnh Tướng.",
    },
    BagScene = {
        "1. Rương và gói quà: chọn món rồi bấm Dùng để mở.",
        "2. Mảnh: gom đủ số ghi trên món thì bấm Hợp Thành.",
        "3. Góc trên bên phải là sức chứa của túi. Bấm dấu cộng để mở rộng bằng Kim Cương.",
    },
    FavoriteLayer = {
        "1. Bấm hình trái tim để thích một món, tối đa 30 món. Bấm lần nữa để bỏ thích.",
        "2. Số tim tính chung cả ba máy chủ.",
        "3. Thích một món không tốn gì và không làm thay đổi sức mạnh.",
    },
}

-- Những trang sự kiện đã có sẵn nút "?" bên trong, màn Sự Kiện không vẽ thêm nút thứ hai
local HAS_OWN_BUTTON = {
    TimedSlotLayer = true, TimedMoneyTreeLayer = true, TimedMountExchangeLayer = true, TimedRecruitEquipLayer = true,
    TimedActivityRankLayer = true, DafuWengScene = true, IntegralRankingScene = true, YiJiDuoBaoLayer = true,
    ActiveFeedbackLayer = true, LimittedTimedRecruitLayer = true,
}

-- Khoá của một mục trong màn Sự Kiện: ưu tiên số sự kiện, sau đó tới tên màn
function HelpText.ofItem(item)
    if not item then return nil end
    local page = item.page or {}
    for _, id in ipairs({ page.enumId or 0, page.id or 0 }) do
        if HelpText[tostring(id)] then return HelpText[tostring(id)] end
    end
    local name = page.module or item.path or page.openLayer
    local key = name and tostring(name):match("([^%.]+)$")
    if not key or HAS_OWN_BUTTON[key] then return nil end
    return HelpText[key]
end

return HelpText
