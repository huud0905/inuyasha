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
            file = "ym.mp3",
        },
    },
    {
        -- 切换地图
        map = {
            file = "btgs.jpg",  -- 地图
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
                tag    = "戈薇",   -- 本剧情主将唯一标识
                heroID = 12011005, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "寺庙住持",   -- 本剧情主将唯一标识
                heroID = 12013056, -- 主角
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
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "幸好有座寺庙，终于可以好好休息一下了。",
            sound     = "279.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "寺庙住持", -- 谁说话，使用"主将出现"时配置的tag
            text      = "刚才大家遭遇的是一种叫做“蜘蛛头”的妖怪，它们已经连续袭击了好几座村庄。",
            sound     = "280.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "戈薇",
            },
            {
                tag    = "寺庙住持",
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
            {
                tag    = "犬夜叉",
                heroID = 12011004,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "蜘蛛头袭击村庄？……怎么回事，根据我的感知，这附近应该没有四魂碎片才对。",
            sound     = "281.mp3",
            sound1    = "2811.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "所以嘛，休息一下就该继续赶路才对！ ",
            emotion = "10",
            sound     = "282.mp3",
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
                tag    = "戈薇",
                heroID = 12011005,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "不要这样嘛……现在上路的话遇到可怕的蜘蛛头怎么办！我们留下来啦！",
            sound     = "283.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "怎么回事，犬夜叉今天似乎跟平时不太一样。",
            sound     = "284.mp3",
            sound1    = "2841.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "戈薇",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "寺庙住持",
                heroID = 12013056,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "寺庙住持", -- 谁说话，使用"主将出现"时配置的tag
            text      = "请各位放心，整个寺院已经被我布下了结界，蜘蛛头绝对无法闯进来。",
            sound     = "285.mp3",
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
