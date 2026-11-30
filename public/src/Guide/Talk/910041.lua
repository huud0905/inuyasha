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
                tag    = "？？？",   -- 本剧情主将唯一标识
                heroID = 12012052, -- 主角
                name   = "？？？",
                pos    = DEFINE.right, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "主角",   -- 本剧情主将唯一标识
                heroID = 0, -- 主角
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
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这是哪里？犬夜叉——阿篱——七宝！",
            sound     = "380.mp3",
            sound1    = "3801.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "背负了巫女翠子的使命，努力寻找四魂之玉的直灵…… ",
            sound     = "381.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你或许无法相信，你为翠子效力的善念，正好违背了四魂之玉的渴求。",
            sound     = "382.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "又是你！你在胡说些什么！",
            emotion = "2",
            sound     = "383.mp3",
            sound1    = "3831.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "当年翠子与万妖同归于尽，双方的灵魂都融入了四魂之玉。 ",
            sound     = "384.mp3",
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
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "而作为四魂之玉的一部分，你应该感受一下，善与恶之间到底谁更强大！",
            sound     = "385.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "？？？",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "曲灵",
                heroID = 12013053,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "曲灵", -- 谁说话，使用"主将出现"时配置的tag
            text      = "…… ",
            delay     = 1,
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这是什么东西？！",
            emotion = "2",
            sound     = "387.mp3",
            sound1    = "3871.mp3",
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
