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
                tag    = "戈薇",   -- 本剧情主将唯一标识
                heroID = 12011005, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "飞天",   -- 本剧情主将唯一标识
                heroID = 12012015, -- 主角
                pos    = DEFINE.right, -- 站左边
            },
            -- {  -- 第二个
            --     ...
            -- }
        },
    },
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
                        -- 抖动
                        shake = {
                            type = DEFINE.shake1,
                        }
                    },
    {
        -- 说话
        talk = {
            tag       = "飞天", -- 谁说话，使用"主将出现"时配置的tag
            text      = "满天！！……可恶！",
            emotion = "2",
            sound     = "258.mp3",
        },
    },
    {
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "咦？！他在吃他的弟弟吗？",
            emotion = "10",
            sound     = "259.mp3",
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
                tag    = "主角",
                heroID = 0,
                pos    = DEFINE.left, -- 站右边
            },
        },
    },
    {
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "他吸收了满天身上的四魂之玉碎片！当心！",
            emotion = "2",
            sound     = "260.mp3",
            sound1    = "2601.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "飞天", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你们——绝对不可饶恕！",
            emotion = "2",
            sound     = "261.mp3",
        },
    },
    {
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "小心他的雷击波！",
            emotion = "2",
            sound     = "2611.mp3",
            sound1    = "26111.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "主角",
            },
            {
                tag    = "飞天",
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
            {
                tag    = "戈薇",
                heroID = 12011005,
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
            tag   = "戈薇",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "呀——！",
            emotion = "9",
            sound = "262.mp3",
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
            text  = "阿篱！七宝！",
            emotion = "2",
            sound = "263.mp3",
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
