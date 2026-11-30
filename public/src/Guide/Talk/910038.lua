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
            file = "jg.mp3",
        },
    },
    {
        -- 切换地图
        map = {
            file = "sl.jpg",  -- 地图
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
                tag    = "桔梗",   -- 本剧情主将唯一标识
                heroID = 12011003, -- 主角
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
            tag       = "桔梗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "犬夜叉……五十年前，你为什么背叛我……",
            emotion = "2",
            sound     = "353.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "什、什么？ ",
            emotion = "2",
            sound     = "354.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "桔梗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你曾经说想要变成人类，而我相信了你。",
            sound     = "355.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "桔梗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "可当我带着四魂之玉去找你的时候，你却重伤了我，抢走了四魂之玉！！！",
            emotion = "2",
            sound     = "356.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "桔梗，我绝没有背叛过你！ ",
            emotion = "2",
            sound     = "357.mp3",
        },
    },
            {
                        -- 抖动
                        shake = {
                            type = DEFINE.shake1,
                        }
    },
    {
        -- 说话
        talk = {
            tag       = "桔梗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "是我太愚蠢了！有那么一瞬间，我竟然想跟你一起生活……",
            emotion = "7",
            sound     = "358.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "桔梗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我就是抱着对你的怨恨死去的，只要你活在这世上，我就永远无法得到救赎！",
            emotion = "7",
            sound     = "359.mp3",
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
