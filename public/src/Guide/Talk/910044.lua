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
            file = "sm.jpg",  -- 地图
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
                tag    = "弥勒",   -- 本剧情主将唯一标识
                heroID = 12011006, -- 主角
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
            tag       = "弥勒", -- 谁说话，使用"主将出现"时配置的tag
            text      = "唉,真是一些粗暴的家伙。",
            sound     = "401.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "唔！好强烈的风！",
            emotion = "2",
            sound     = "402.mp3",
            sound1    = "4021.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "主角",
            },
            {
                tag    = "弥勒",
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
                tag    = "犬夜叉",
                heroID = 12011004,
                pos    = DEFINE.left, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "糟了，我的脚踏车被那家伙偷走了。",
            emotion = "2",
            sound     = "403.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "切，还管什么脚踏车啊。你自己都差点被他抓走了。",
            emotion = "10",
            sound     = "404.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "真是的，我一不注意，你就会出事。",
            emotion = "10",
            sound     = "405.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "犬夜叉……对不起嘛……",
            sound     = "406.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "呃……其实我也不是担心你，是担心你身上的四魂之玉碎片。",
            emotion = "5",
            sound     = "407.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我是说，四魂之玉的碎片……好像也被偷走了！",
            sound     = "408.mp3",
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
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "什么？！",
            emotion = "5",
            sound     = "409.mp3",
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
