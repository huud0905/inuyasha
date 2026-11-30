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
            file = "nlcc.jpg",  -- 地图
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
                tag    = "？？？",   -- 本剧情主将唯一标识
                heroID = 12012052, -- 主角
                name   = "？？？",
                pos    = DEFINE.right, -- 站左边
            },
            { -- 因为支持多个，所以这里多一层括号
                tag    = "杀生丸",   --剧情主将唯一标识
                heroID = 12012005, -- 主角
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
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "杀生丸大人，这只嵌入了四魂之玉碎片的人类手臂，能够帮助您拿起铁碎牙。",
            sound     = "424.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "还有这个巢，也会对您有所帮助……",
            sound     = "425.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "哼，你刚才说，你也是憎恨犬夜叉的仇人。",
            sound     = "426.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "这么说来，你是想利用我去杀了犬夜叉，是吗？",
            sound     = "427.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "？？？", -- 谁说话，使用"主将出现"时配置的tag
            text      = "没错。",
            sound     = "428.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "？？？",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "邪见",
                heroID = 12012006,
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
        -- 说话
        talk = {
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "你这个家伙真是太放肆了！",
            emotion = "5",
            sound     = "429.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "真有意思，那么这只手臂我就收下了。",
            sound     = "430.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "邪见", -- 谁说话，使用"主将出现"时配置的tag
            text      = "呃……？杀生丸少爷？",
            emotion = "8",
            sound     = "431.mp3",
        },
    },
    {
        heroOut = {
            {
                tag    = "邪见",
            },
        },
    },
    {
        -- 主将出现(可多个)
        heroIn = {
            {
                tag    = "奈落",
                heroID = 12012052,
                name   = "奈落",
                pos    = DEFINE.right, -- 站右边
            },
        },
    },
    {
        -- 说话
        talk = {
            tag       = "杀生丸", -- 谁说话，使用"主将出现"时配置的tag
            text      = "那么，报上你的名字来吧。",
            sound     = "432.mp3",
        },
    },
    {
        -- 说话
        talk = {
            tag       = "奈落", -- 谁说话，使用"主将出现"时配置的tag
            text      = "我叫……奈落。",
            sound     = "433.mp3",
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
