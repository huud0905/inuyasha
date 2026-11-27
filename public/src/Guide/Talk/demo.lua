--[[
文件名：Guide.Talk.demo.lua
描述：新手引导对话场景配置demo
创建人：杨科
创建时间：2016.05.11
-- ]]
local DEFINE = TalkView.DEF

local Talk_demo = {
{
-- 切换地图
map = {
file = "map02.jpg",  -- 地图
move = false,              -- 创建后是否移动
},
},
{
-- 切换天气
weather = {
type = DEFINE.snow,
},
},
{
-- 主将出现(可多个)
heroIn = {
{ -- 因为支持多个，所以这里多一层括号
tag    = "主角",   -- 本剧情主将唯一标识
heroID = 12010001, -- 主角
pos    = DEFINE.left, -- 站左边
},
-- {  -- 第二个
--     ...
-- }
},
},
{
-- 打字机
typer = {
tag  = "line1",
text = "DEMO",
size = 50,     -- 字体大小
y    = 420,    -- 高度(总高1136)
},
},
{
-- 延时
delay = {
time = 1.5,   -- 时长 1.5 秒
},
},
{
typer = { -- 删除文字
tag = "__all__", -- 特殊tag,表示所有显示的字体
-- 不传入text，表示删除文字
},
},
{
-- 黑幕控制
curtain = {
open = true,  -- 打开
time = 0.5,   -- 开幕动作时长
},
},
{
-- 地图滚动
mapMove = {
move = true, -- 开始或者停止滚动
time = 12,   -- 时长（变相控制速度）
},
},
{
-- 显示对话框面板(默认不显示，需要在talk前调用一次)
textBD = {
show = true,
-- text = "xxx",  -- 如果加上text会将文字显示在面板上
},
},
{
-- 说话
talk = {
tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
text      = "talk 功能是人物说话，玩家点击可以跳到下一步",
animation = "aida",
sound     = "p_0030.mp3",
sound1    = "p_0030m.mp3",
},
},
{
delay = {
time = 0.5,
},
},
{
-- 主将出现(可多个)
heroIn = {
{
tag    = "唐韵",
heroID = 12011008,
name   = "唐韵",
pos    = DEFINE.right, -- 站右边
},
},
},
{
talk = {  -- talk 会激活该主将
tag   = "唐韵",
-- 对话中用 "?=@" 表示玩家名称
text  = "?=@ <= 对话中可以用特殊符号表示玩家名",
sound = "p_0031.mp3",
},
},
{
active = {  -- 手动激活指定主将
tag    = "唐韵",  -- 用 tag 表示
active = false,  -- 反激活
},
},
{
pick = {
tips = "使用 pick 选项弹出选择菜单，玩家点击后会执行后续的 next 内容，next结束后会回到 pick 的下一条继续执行（请点击选项）",
-- effect = true,
{ -- 选项A
text = "示范三个选项的情况",
giftID = 10811,
next = require("Guide.Talk.pick_demo")
-- 选择"A"之后执行的步骤
-- 可以引用别的文件避免代码嵌套太深的问题
-- 请查看 Guide/Talk/pick_demo.lua 的内容
},-- 选项A结束
{ -- 选项B
text = "选项B",
giftID = 10812,
next = {    -- 选择"B"执行行的步骤
{
-- 抖动
shake = {
type = DEFINE.shake1,
}
},
{
talk = {
tag    = "唐韵",
text   = "使用 shake 可以抖动",
sound  = "p_0033.mp3",
sound1 = "p_0033m.mp3",
},
},
-- 适当的注释可以帮助代码阅读
}, -- end of B-next
},-- end of 选项B
},-- end of pick
},
{
textBD = {
text  = "textBD 除了控制面板显示，还可以在没有主将的情形下显示文字和播放语音（比如实现第三人称说话）",
sound = "p_0036.mp3",
},
},
{
-- 主将消失(可多个)
heroOut = {
{-- 第一个主将
tag = "主角",
},
}
},
{
textBD = {
text  = "heroOut 功能可以使主将退场",
sound = "p_0036.mp3",
},
},
{
active = {
tag = "唐韵",
active = false,
},
},
{
-- 显示对话框并提示文字
textBD = {
show = true,
text = TR("delay 功能则是暂停一定时间（3秒钟后 土冉冉 出现）")
-- sound = xxx.mp3,  -- 还可以配置音效
},
},
{
-- 延时
delay = {
time = 3,
},
},
{
-- 主将出现(可多个)
heroIn = {
{   -- 第一个主将
tag    = "土冉冉",   -- 本地图主将唯一标识
heroID = 12011019,  -- 土冉冉
pos    = DEFINE.left, -- 站左边
},
}
},
{
delay = {
time = 1,
},
},
{
talk = {
tag     = "土冉冉",
text    = "hallo！",
emotion = DEFINE.gaoxiao,
},
},
{
delay = {
time = 0.8,
},
},

-- 结束后自动闭幕
}

return Talk_demo
