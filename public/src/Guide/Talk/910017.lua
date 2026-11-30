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
            file = "chcz.jpg",  -- 地图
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
        -- 打字机
        typer = {
            tag  = "line1",
            text = "击退杀生丸后，众人继续踏上旅程……",
            size = 35,     -- 字体大小
            y    = 420,    -- 高度(总高1136)
        },
    },
    {
        -- 延时
        delay = {
            time = 0.5, -- 时长 0.5 秒
        },
    },
    {
        -- 打字机
        typer = {
            tag  = "line2",
            text = "几天后……",
            size = 35,
            y    = 320,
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
            tag       = "犬夜叉", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这个泡面真是好吃……对了，你们怎么不吃呢？",
            sound     = "214.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "在这种到处都是骸骨的战乱之地，你居然还吃得下饭！",
            emotion = "3",
            sound     = "215.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "犬夜叉",
            },
            {
                tag    = "戈薇",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "冥加",
                heroID = 12011010,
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
            text      = "是啊，至少也该找条小溪或者花草旁边慢慢享受午餐吧！",
            sound     = "216.mp3",
            sound1    = "2161.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "冥加", -- 谁说话，使用"主将出现"时配置的tag
            text      = "说起来，戈薇的故乡还真是有很多方便的东西，光是什么脚踏车就足够让我惊讶的。 ",
            sound     = "217.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "主角",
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
                tag    = "七宝",
                heroID = 12012054,
                pos    = DEFINE.right, -- 站右边
            },
            {
                tag    = "戈薇",
                heroID = 12011005,
                pos    = DEFINE.left, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "戈薇", -- 谁说话，使用"主将出现"时配置的tag
            text      = "嗯？怎么了，天怎么突然变黑了？",
            emotion = "10",
            sound     = "218.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "七宝", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你们呀……身上有四魂之玉吧……",
            sound     = "219.mp3",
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
        -- 说话
        talk = {
            tag       = "主角", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这是什么玩意啊……  ",
            emotion = "4",
            sound     = "220.mp3",
            sound1    = "2201.mp3",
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
