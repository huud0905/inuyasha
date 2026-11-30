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
                tag    = "七宝",   -- 本剧情主将唯一标识
                heroID = 12011009, -- 主角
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
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "让我来告诉你们铁碎牙的真正威力吧！",
            emotion = "9",
            sound     = "456.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "七宝", -- 谁说话，使用"主将出现"时配置的tag
            text      = "整、整座山都被削掉了！",
            emotion = "2",
            sound     = "457.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你们终于明白，铁碎牙只能被区区半妖使用，是多么浪费了吧！",
            emotion = "9",
            sound     = "458.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "七宝",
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
            text      = "可恶……",
            emotion = "2",
            sound     = "459.mp3",
            sound1    = "4591.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "主角",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "戈薇",
                heroID = 12011005,
                pos    = DEFINE.left, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "住手，杀生丸！",
            emotion = "2",
            sound     = "460.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "那个女人的箭，竟然解除了破碎牙的变化……",
            sound     = "461.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "杀生丸",
            },
            {
                tag    = "戈薇",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "戈薇",
                heroID = 12011005,
                pos    = DEFINE.right, -- 站右边
            },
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
            text      = "不要和他废话，攻击他的右臂！",
            emotion = "2",
            sound     = "462.mp3",
            sound1    = "4621.mp3",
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
