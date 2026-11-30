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
            file = "nt.jpg",  -- 地图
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
                tag    = "枫姥姥",   -- 本剧情主将唯一标识
                heroID = 12011012, -- 主角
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
            text      = "这些村民到底想干什么，现在才想来除掉我是不是？！",
            emotion = "2",
            sound     = "124.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我可是不会手下留情的！",
            emotion = "2",
            sound     = "125.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "枫姥姥", -- 谁说话，使用"主将出现"时配置的tag
            text      = "等等！你们千万不要伤害那些女孩！他们好像被什么东西操纵了！",
            emotion = "4",
            sound     = "126.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "说什么梦话啊，你都差点被她们砍死了。",
            emotion = "2",
            sound     = "127.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "枫姥姥", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你还不明白吗？犬夜叉。如果不打到在背后操纵她们的人……",
            emotion = "4",
            sound     = "128.mp3",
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
        talk = {  -- talk 会激活该主将
            tag   = "主角",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "小心，这些村民又攻过来了！",
            emotion = "2",
            sound = "129.mp3",
            sound1    = "1291.mp3",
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
