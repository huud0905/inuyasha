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
            file = "xg.jpg",  -- 地图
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
                tag    = "杀生丸",   -- 本剧情主将唯一标识
                heroID = 12012005, -- 主角
                pos    = DEFINE.left, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "邪见",   -- 本剧情主将唯一标识
                heroID = 12012006, -- 主角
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
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "杀生丸少爷，犬夜叉那小子好像昏过去了。",
            emotion = "6",
            sound     = "463.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我劝你不要靠近他。",
            sound     = "464.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "（虽然这家伙受了重伤，但我只要靠近一步，他就会拼命反击。而且他身旁那个阴阳师……）",
            sound     = "465.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "邪见，我们回去吧。既然我现在不能再碰铁碎牙，留在这里也没用了。",
            sound     = "466.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "遵命，少爷。",
            emotion = "8",
            sound     = "467.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "邪见",
            },
            {
                tag    = "杀生丸",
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
            text      = "呼……终于让杀生丸知难而退了……",
            emotion = "2",
            sound     = "468.mp3",
            sound1    = "4681.mp3",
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
