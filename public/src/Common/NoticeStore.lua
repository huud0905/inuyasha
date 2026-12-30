--[[
    文件名：NoticeStore.lua
    描述：Thông báo do admin viết và tin nào đã đọc trên máy này
--]]
local NoticeStore = {}

-- giữ 2 phút, và tải lại ngay khi admin vừa sửa mà người chơi đang ở sảnh hoặc màn Sự Kiện
local s_notices = {}
local s_noticeKey = nil
local s_loadedAt = 0
local s_unread = 0
local s_read = nil
local s_readList = nil
local READ_FILE = "NoticeRead.txt"
local READ_MAX = 60

local function sigOf(n)
	local text = tostring(n.Title or "") .. "\n" .. tostring(n.Content or "")
	local h = 7
	for i = 1, string.len(text) do
		local byte = string.byte(text, i)
		h = (h * 31 + byte) % 1000000007
	end
	return tostring(h)
end

local function loadRead()
	if s_read then
		return
	end
	local data = LocalData:readFileData(READ_FILE)
	if type(data) == "table" and type(data.List) == "table" then
		s_readList = data.List
	else
		s_readList = {}
	end
	s_read = {}
	for _, sig in ipairs(s_readList) do
		s_read[sig] = true
	end
end

-- Tin mới từ lần mở mục Thông Báo gần nhất, giữ chữ NEW ở từng tin tới khi bấm vào xem
local s_fresh = {}

-- Thông báo có sẵn trong máy chủ thì không bao giờ tính là mới
local function isUnread(n)
	if n.IsDefault == true or n.IsDefault == 1 then
		return false
	end
	loadRead()
	return not s_read[sigOf(n)]
end

local function updateUnread()
	s_unread = 0
	for _, n in ipairs(s_notices) do
		if isUnread(n) then
			s_unread = s_unread + 1
		end
	end
end

function NoticeStore.keyOf(n)
	return sigOf(n)
end

function NoticeStore.list()
	return s_notices
end

function NoticeStore.unread()
	return s_unread
end

function NoticeStore.isUnread(n)
	return isUnread(n)
end

function NoticeStore.markRead(n)
	if isUnread(n) then
		local sig = sigOf(n)
		s_read[sig] = true
		table.insert(s_readList, sig)
		while #s_readList > READ_MAX do
			local oldSig = table.remove(s_readList, 1)
			s_read[oldSig] = nil
		end
		LocalData:saveDataToFile(READ_FILE, { List = s_readList })
		updateUnread()
	end
end

-- Mở mục Thông Báo là coi như đã xem: chấm đỏ tắt một lần, khỏi phải bấm từng tin
function NoticeStore.markAllRead()
	for _, n in ipairs(s_notices) do
		if isUnread(n) then
			s_fresh[sigOf(n)] = true
			NoticeStore.markRead(n)
		end
	end
end

function NoticeStore.isFresh(n)
	return s_fresh[sigOf(n)] == true
end

function NoticeStore.clearFresh(n)
	s_fresh[sigOf(n)] = nil
end

function NoticeStore.load(force, callback)
	local player = NetworkResData:getPlayerInfo()
	local key = tostring(player and player.PlayerId)
	if not force and s_noticeKey == key and os.time() - s_loadedAt < 120 then
		updateUnread()
		if callback then
			callback()
		end
		return
	end
	HttpRequest("Notice", "GetNoticeList", {}, function(response)
		if response and response.Status == 0 and type(response.Value) == "table" then
			s_noticeKey = key
			s_loadedAt = os.time()
			s_notices = {}
			for _, entry in ipairs(response.Value) do
				if type(entry) == "table" then
					table.insert(s_notices, entry)
				end
			end
			updateUnread()
		end
		if callback then
			callback()
		end
	end)
end

return NoticeStore
