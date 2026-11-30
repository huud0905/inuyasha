--[[
    文件名：Guide.Talk.demo.lua
    描述：新手引导对话场景配置demo
    创建人：杨科
    创建时间：2016.05.11
-- ]]
local DEFINE = TalkView.DEF

local Talk_demo = {
        {
        music = {
            file = "xiee.mp3",
        },
    },
    {
        -- 切换地图
        map = {
            file = "xg.jpg",  -- 地图
            move = true,              -- 创建后是否移动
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
                tag    = "杀生丸",   -- 本剧情主将唯一标识
                heroID = 12012005, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "邪见",   -- 本剧情主将唯一标识
                heroID = 12012006, -- 主角
                pos    = DEFINE.right, -- 站左边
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
            text = "在众人踏上寻玉之旅的同时",
            size = 35,     -- 字体大小
            y    = 420,    -- 高度(总高1136)
        },
    },
    {
        -- 延时
        delay = {
            time = 0.5, -- 时长 0.5 秒
        },
    },
    {
        -- 打字机
        typer = {
            tag  = "line2",
            text = "野外某处",
            size = 35,
            y    = 320,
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
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "杀生丸少爷……",
            sound     = "165.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "什么事？",
            sound     = "166.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我认为犬夜叉肯定知道您父亲墓地的所在。",
            sound     = "167.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "犬夜叉……我不想提起这个名字呢…… ",
            emotion = "9",
            sound     = "168.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "请、请原谅我……          ",
            emotion = "8",
            sound     = "169.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "何况那家伙已经死了。在五十年前，就已经被巫女桔梗封印了。",
            sound     = "170.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "但最近那封印已经解除了……",
            sound     = "171.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "解除了？……哼。",
            emotion = "9",
            sound     = "172.mp3",
        },
    },
    {
        delay = {
            time = 0.5,
        },
    },

    -- 结束后自动闭幕
}

return Talk_demo
