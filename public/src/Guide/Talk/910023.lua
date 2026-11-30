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
            file = "lzql.jpg",  -- 地图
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
                tag    = "飞天",   -- 本剧情主将唯一标识
                heroID = 12012015, -- 主角
                pos    = DEFINE.right, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "冥加",   -- 本剧情主将唯一标识
                heroID = 12011010, -- 主角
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
            tag       = "冥加", -- 谁说话，使用"主将出现"时配置的tag
            text      = "小心，那是雷兽兄弟中的飞天！",
            emotion = "2",
            sound     = "253.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "飞天", -- 谁说话，使用"主将出现"时配置的tag
            text      = "犬夜叉，快点把手上的四魂之玉碎片献上来。",
            sound     = "254.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "飞天",
            },
            {
                tag    = "冥加",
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
                tag    = "满天",
                heroID = 12012014,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "糟了，阿篱还在满天的手里。",
            emotion = "2",
            sound     = "255.mp3",
            sound1    = "2551.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "满天", -- 谁说话，使用"主将出现"时配置的tag
            text      = "哈哈，这个女人一点反应都没有，就跟死掉了一样。",
            sound     = "256.mp3",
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
