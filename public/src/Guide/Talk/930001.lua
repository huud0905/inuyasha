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
    -- {
    --     -- 打字机
    --     typer = {
    --         tag  = "line1",
    --         text = "      ",
    --         size = 50,     -- 字体大小
    --         y    = 420,    -- 高度(总高1136)
    --     },
    -- },
    -- {
    --     -- 延时
    --     delay = {
    --         time = 0.5, -- 时长 0.5 秒
    --     },
    -- },
    -- {
    --     -- 打字机
    --     typer = {
    --         tag  = "line2",
    --         text = "请参照 demo.lua 与本对话表现",
    --         size = 44,
    --         y    = 320,
    --     },
    -- },
    -- {
    --     -- 打字机
    --     typer = {
    --         tag  = "line3",
    --         text = "逐条学习配置功能",
    --         size = 44,
    --         y    = 250,
    --     },
    -- },
    -- {
    --     -- 延时
    --     delay = {
    --         time = 1.5,   -- 时长 1.5 秒
    --     },
    -- },
    -- {
    --     typer = { -- 删除文字
    --         tag = "__all__", -- 特殊tag,表示所有显示的字体
    --         -- 不传入text，表示删除文字
    --     },
    -- },
    -- {
    --     -- 黑幕控制
    --     curtain = {
    --         open = true,  -- 打开
    --         time = 0.5,   -- 开幕动作时长
    --     },
    -- },
    -- {
    --     -- 地图滚动
    --     mapMove = {
    --         move = true, -- 开始或者停止滚动
    --         time = 12,   -- 时长（变相控制速度）
    --     },
    -- },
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
            text      = "哈哈哈！终于解脱了！",
            emotion = "9",
            sound     = "101.mp3",
        },
    },
    {
        talk = {
            tag       = "枫姥姥", -- 谁说话，使用"主将出现"时配置的tag
            text      = "桔梗姐姐的封印之箭……消失了！",
            emotion = "9",
            sound     = "102.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "犬夜叉",
            },
            {
                tag    = "枫姥姥",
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
        talk = {  -- talk 会激活该主将
            tag   = "主角",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "四魂之玉果然在这里！什么……这只妖怪把玉吞进体内了？！",
            sound = "103.mp3",
            sound1    = "1031.mp3",
        },
    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "犬夜叉",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "嗯？一个阴阳师？！你这家伙是谁啊？！",
            emotion = "10",
            sound = "104.mp3",
        },
    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "主角",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "现在不是自我介绍的时候，赶快杀了这只强行卖肉的老妖婆啊！",
            emotion = "2",
            sound = "105.mp3",
            sound1    = "1051.mp3",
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
