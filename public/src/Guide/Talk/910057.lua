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
            file = "yj.jpg",  -- 地图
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
                tag    = "奈落",   -- 本剧情主将唯一标识
                heroID = 12012052, -- 主角
                name   = "奈落",
                pos    = DEFINE.right, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "枫姥姥",   --剧情主将唯一标识
                heroID = 12011012, -- 主角
                pos    = DEFINE.left, -- 站左边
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
            tag       = "枫姥姥", -- 谁说话，使用"主将出现"时配置的tag
            text      = "奈落，你果然就是鬼蜘蛛吗？",
            emotion = "9",
            sound     = "487.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "奈落", -- 谁说话，使用"主将出现"时配置的tag
            text      = "“鬼蜘蛛”？真让人怀念的名字啊……",
            sound     = "488.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "奈落", -- 谁说话，使用"主将出现"时配置的tag
            text      = "不过妖怪们早已把鬼蜘蛛的身体吞噬了……妖怪们结合为一体，才诞生了今天的我……",
            sound     = "489.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "枫姥姥",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "犬夜叉",
                heroID = 12011004,
                pos    = DEFINE.left, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "为什么，你为什么要让我和桔梗互相残杀？！",
            emotion = "2",
            sound     = "490.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "奈落", -- 谁说话，使用"主将出现"时配置的tag
            text      = "四魂之玉只有在被玷污的时候，才会显现出它的美丽啊……",
            sound     = "491.mp3",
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
            text      = "可恶，来战吧！",
            emotion = "2",
            sound     = "492.mp3",
            sound1    = "4921.mp3",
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
