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
            file = "nfjl.jpg",  -- 地图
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
                tag    = "逆发结罗",   -- 本剧情主将唯一标识
                heroID = 12011022, -- 主角
                pos    = DEFINE.right, -- 站左边
            },
            -- {  -- 第二个
            --     ...
            -- }
        },
    },
    {
        -- 打字机
        typer = {
            tag  = "line1",
            text = "众人沿着发光的发丝一路前行……",
            size = 35,     -- 字体大小
            y    = 350,    -- 高度(总高1136)
        },
    },
    {
        -- 延时
        delay = {
            time = 1.5,   -- 时长 1.5 秒
        },
    },
    {
        typer = { -- 删除文字
            tag = "__all__", -- 特殊tag,表示所有显示的字体
            -- 不传入text，表示删除文字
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
            text      = "那个发球……这里就是结罗的巢穴！",
            emotion = "8",
            sound     = "148.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "逆发结罗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "哎呀，看来我抓到漂亮的猎物了~你就是犬夜叉吧？",
            sound     = "149.mp3",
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
            text      = "你就是那个什么逆发结罗吧！",
            emotion = "2",
            sound     = "150.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "逆发结罗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我早就听过你的传闻，有个叫犬夜叉的半妖，现在却变成了刚转生的女巫的手下，帮她守护四魂之玉。",
            sound     = "151.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "居然说我是这个笨女人的手下！开什么玩笑！",
            emotion = "10",
            sound     = "152.mp3",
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
            tag       = "逆发结罗", -- 谁说话，使用"主将出现"时配置的tag
            text      = "还有你，一个蹩脚的阴阳师，居然让珍贵的四魂之玉裂成了碎片，真是白痴。",
            sound     = "153.mp3",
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
            tag   = "主角",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "可恶！",
            emotion = "3",
            sound = "154.mp3",
            sound1    = "1541.mp3",
        },
    },
    {
        talk = {  -- talk 会激活该主将
            tag   = "逆发结罗",
            -- 对话中用 "?=@" 表示玩家名称
            text  = "哼，不管怎样，先解决掉你们，然后再慢慢收集这些四魂之玉的碎片吧！",
            emotion = "9",
            sound = "155.mp3",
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
