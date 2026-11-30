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
            file = "sdsl.jpg",  -- 地图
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
                tag    = "七宝",   --剧情主将唯一标识
                heroID = 12011009, -- 主角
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
            tag       = "七宝", -- 谁说话，使用"主将出现"时配置的tag
            text      = "阿篱，你没事了吧？",
            sound     = "376.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "恩，还好。虽然有灵魂在身体里进进出出，但好像也没什么大碍。",
            sound     = "377.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "不过，跟桔梗重逢后的犬夜叉，独自眺望远方的时候却变多了。",
            emotion = "10",
            sound     = "378.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "戈薇",
            },
            {
                tag    = "七宝",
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
            text      = "凭我的感觉，五十年前，一定有人在犬夜叉和桔梗之间动了手脚，所以才产生了某种误会……",
            sound     = "379.mp3",
            sound1    = "3791.mp3",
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
