--[[
    文件名：Guide.Talk.demo.lua
    描述：新手引导对话场景配置demo
    创建人：杨科
    创建时间：2016.05.11
-- ]]
local DEFINE = TalkView.DEF

local Talk_demo = {
    {
        color = {
            type = "blank",
        },
    },
    -- {
    --     -- 切换天气
    --     weather = {
    --         type = DEFINE.snow,
    --     },
    -- },
    {
        -- 主将出现(可多个)
        heroIn = {
           {
                tag    = "枫姥姥",
                heroID = 12011012,
                pos    = DEFINE.right, -- 站右边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "戈薇",   -- 本剧情主将唯一标识
                heroID = 12011005, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            -- {  -- 第二个
            --     ...
            -- }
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
            text      = "这……这尖耳朵的家伙还不是普通的厉害……",
            emotion = "10",
            sound     = "111.mp3",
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
            { -- 因为支持多个，所以这里多一层括号
                tag    = "主角",   -- 本剧情主将唯一标识
                heroID = 0, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
        },
    },
    {
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "唔，这妖怪还在动！看来四魂之玉还在它的体内！",
            emotion = "2",
            sound     = "112.mp3",
            sound1    = "1121.mp3",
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
            {
                tag    = "枫姥姥",
                heroID = 12011012,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "枫姥姥",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "如果不把四魂之玉拿出来，这个妖怪无论死多少次，还是可以复活！",
            sound = "113.mp3",
        },
    },
    {
        delay = {
            time = 0.3,
        },
    },
    {
        topCircle = {
            show = true,
            file = "ui/c_254.png",
            radius = 0,
            speed = 10,
            pos = cc.p(630+200, 320),
        },
    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "戈薇",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "我看到了，在那里！",
            sound = "114.mp3",
        },
    },
    {
        delay = {
            time = 1,
        },
    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "枫姥姥",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "四魂之玉只有你有资格拥有……因为你长得跟桔梗姐姐一模一样。",
            sound = "115.mp3",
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
        heroIn = {
            {
                tag    = "犬夜叉",
                heroID = 12011004,
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
                 {
                        -- 抖动
                        shake = {
                            type = DEFINE.shake1,
                        }
                    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "犬夜叉",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "小心！",
            emotion = "2",
            sound = "116.mp3",
        },
    },
    {
        delay = {
            time = 0.8,
        },
    },

    -- 结束后自动闭幕
}

return Talk_demo
