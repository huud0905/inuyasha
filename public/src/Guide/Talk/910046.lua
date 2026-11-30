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
            file = "xz.jpg",  -- 地图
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
                tag    = "主角",   -- 本剧情主将唯一标识
                heroID = 0, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "戈薇",   -- 本剧情主将唯一标识
                heroID = 12011005, -- 主角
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
            text      = "哎？他手上的念珠，原来是右手风穴的封印。而且刚才是他自己封印那个风穴的。",
            emotion = "10",
            sound     = "417.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "看起来不像是坏人嘛。喂，你为什么抢夺四魂之玉。",
            sound     = "418.mp3",
            sound1    = "4181.mp3",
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
            text      = "我之所以搜集四魂之玉，是因为要找到一个叫做“奈落”的妖怪并消灭它。",
            sound     = "419.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "弥勒", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这只妖怪可以变成各种形态蒙蔽人心，我右手的风穴，就是因为他的诅咒而遗留下的，世代相传。",
            emotion = "2",
            sound     = "420.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "弥勒", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这个风穴会一年比一年大，而解除封印的唯一办法，就是杀死奈落。",
            emotion = "2",
            sound     = "421.mp3",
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
                tag    = "犬夜叉",
                heroID = 12011004,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "等等——你说奈落可以变化成各种形态？难道当年我和桔梗的误会——",
            emotion = "2",
            sound     = "422.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "很有可能就是这只叫做“奈落”的妖怪搞的鬼！",
            emotion = "2",
            sound     = "423.mp3",
            sound1    = "4231.mp3",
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
