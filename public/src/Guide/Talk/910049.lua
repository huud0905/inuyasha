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
            file = "wx.mp3",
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
                tag    = "犬夜叉",   -- 本剧情主将唯一标识
                heroID = 12011004, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "杀生丸",   -- 本剧情主将唯一标识
                heroID = 12012005, -- 主角
                pos    = DEFINE.right, -- 站左边
            },
            -- {  -- 第二个
            --     ...
            -- }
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
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "杀生丸，你来这里做什么？！",
            emotion = "2",
            sound     = "439.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "别问无聊的问题，我是来取铁碎牙的。",
            sound     = "440.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "犬夜叉",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "主角",
                heroID = 0,
                pos    = DEFINE.left, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你的右臂——是那个叫做“奈落”的家伙给你的吧？",
            emotion = "2",
            sound     = "441.mp3",
            sound1    = "4411.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "杀生丸",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "弥勒",
                heroID = 12011006,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "弥勒", -- 谁说话，使用"主将出现"时配置的tag
            text      = "什么？！奈落？！",
            emotion = "2",
            sound     = "442.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "弥勒",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "杀生丸",
                heroID = 12012005,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "哼，乖乖的献上铁碎牙吧！",
            emotion = "9",
            sound     = "443.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "唔，好多妖怪！",
            emotion = "2",
            sound     = "444.mp3",
            sound1    = "4441.mp3",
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
