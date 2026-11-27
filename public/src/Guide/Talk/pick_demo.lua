local demo = {
{
talk = {
tag    = "主角",
text   = "这部分流程在另一个文件(Guide/Talk/pick_demo.lua)里。当然配置在同一个文件里也是可以的",
sound  = "p_0032.mp3",
sound1 = "p_0032m.mp3",
},
},
{
pick = {
tips = "pick 功能可配置 2~3 条选项",
{ -- 选项1
text = "1",
next = {
{
talk = {
tag = "主角",
text = "使用子文件可以避免嵌套太深哦",
},
},
},
},
{ -- 选项2
text = "2",
next = {
{
textBD = {
show = true,
text = "选项2",
},
},
{
delay = {
time = 1,
},
},
},
},
{ -- 选项3
text = "3",
next = {
{
talk = {
tag = "主角",
text = "选项3",
},
},
},
},
}, -- end of pick
},
}

-- 返回 demo.lua

return demo
