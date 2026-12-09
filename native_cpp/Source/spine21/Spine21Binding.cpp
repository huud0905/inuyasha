#include "core/Spine21Binding.h"
#include "spine21/Spine21Loader.h"

#include "axmol.h"

extern "C" {
#include "lua.h"
#include "lauxlib.h"
}

#if __has_include("tolua++.h")
#include "tolua++.h"
#define INU_SPINE_HAS_TOLUA 1
#elif __has_include("tolua/tolua++.h")
#include "tolua/tolua++.h"
#define INU_SPINE_HAS_TOLUA 1
#else
#define INU_SPINE_HAS_TOLUA 0
#endif

#if __has_include("scripting/lua-bindings/manual/LuaBasicConversions.h")
#include "scripting/lua-bindings/manual/LuaBasicConversions.h"
#define INU_SPINE_HAS_CONV 1
#elif __has_include("lua-bindings/manual/LuaBasicConversions.h")
#include "lua-bindings/manual/LuaBasicConversions.h"
#define INU_SPINE_HAS_CONV 1
#else
#define INU_SPINE_HAS_CONV 0
#endif

#include <array>
#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>

namespace inuyasha {
namespace spine21 {

namespace {

constexpr const char* kSpineClassName = "sp.SkeletonAnimation";

struct LuaNodeRefs {
    lua_State* L = nullptr;
    std::array<int, 4> nodeRefs = {LUA_NOREF, LUA_NOREF, LUA_NOREF, LUA_NOREF};
    std::unordered_map<int, std::array<int, 4>> trackRefs;

    void releaseTrack(int entryId) {
        if (!L) return;
        auto it = trackRefs.find(entryId);
        if (it == trackRefs.end()) return;
        for (int& r : it->second) {
            if (r != LUA_NOREF && r != LUA_REFNIL) {
                luaL_unref(L, LUA_REGISTRYINDEX, r);
                r = LUA_NOREF;
            }
        }
        trackRefs.erase(it);
    }

    void releaseAll() {
        if (!L) return;
        for (int& r : nodeRefs) {
            if (r != LUA_NOREF && r != LUA_REFNIL) {
                luaL_unref(L, LUA_REGISTRYINDEX, r);
                r = LUA_NOREF;
            }
        }
        for (auto& [id, arr] : trackRefs) {
            for (int& r : arr) {
                if (r != LUA_NOREF && r != LUA_REFNIL) {
                    luaL_unref(L, LUA_REGISTRYINDEX, r);
                    r = LUA_NOREF;
                }
            }
        }
        trackRefs.clear();
        L = nullptr;
    }
};

std::unordered_map<Spine21Node*, std::shared_ptr<LuaNodeRefs>> g_nodeRefs;
bool g_spineLuaAlive = false;

std::shared_ptr<LuaNodeRefs> getOrCreateNodeRefs(lua_State* L, Spine21Node* node) {
    auto it = g_nodeRefs.find(node);
    if (it != g_nodeRefs.end()) return it->second;

    lua_State* mainL = L;
#ifdef LUA_RIDX_MAINTHREAD
    if (L) {
        lua_rawgeti(L, LUA_REGISTRYINDEX, LUA_RIDX_MAINTHREAD);
        lua_State* resolved = lua_tothread(L, -1);
        lua_pop(L, 1);
        if (resolved) mainL = resolved;
    }
#endif
    auto refs = std::make_shared<LuaNodeRefs>();
    refs->L = mainL;
    g_nodeRefs[node] = refs;
    node->setCleanupCallback([](Spine21Node* dead) {
        auto deadIt = g_nodeRefs.find(dead);
        if (deadIt != g_nodeRefs.end()) {
            if (g_spineLuaAlive && deadIt->second) {
                deadIt->second->releaseAll();
            } else if (deadIt->second) {
                deadIt->second->L = nullptr;
                deadIt->second->trackRefs.clear();
            }
            g_nodeRefs.erase(deadIt);
        }
    });
    node->setTrackRemovedCallback([](Spine21Node* owner, int entryId) {
        if (!g_spineLuaAlive) return;
        auto itOwner = g_nodeRefs.find(owner);
        if (itOwner != g_nodeRefs.end() && itOwner->second) {
            itOwner->second->releaseTrack(entryId);
        }
    });
    return refs;
}

Spine21Node* checkSpineNode(lua_State* L, int idx = 1) {
#if INU_SPINE_HAS_TOLUA
    if (lua_type(L, idx) != LUA_TUSERDATA) return nullptr;
    tolua_Error err{};
    if (!tolua_isusertype(L, idx, kSpineClassName, 0, &err)) {
        return nullptr;
    }
    return static_cast<Spine21Node*>(tolua_tousertype(L, idx, nullptr));
#else
    auto** pp = static_cast<Spine21Node**>(lua_touserdata(L, idx));
    return pp ? *pp : nullptr;
#endif
}

void pushSpineNode(lua_State* L, Spine21Node* node) {
    if (!node) {
        lua_pushnil(L);
        return;
    }
#if INU_SPINE_HAS_CONV
    object_to_luaval<Spine21Node>(L, kSpineClassName, node);
#elif INU_SPINE_HAS_TOLUA
    tolua_pushusertype(L, static_cast<void*>(node), kSpineClassName);
#else
    auto** pp = static_cast<Spine21Node**>(lua_newuserdata(L, sizeof(Spine21Node*)));
    *pp = node;
    luaL_getmetatable(L, kSpineClassName);
    lua_setmetatable(L, -2);
#endif
}

void pushAxNode(lua_State* L, ax::Node* node) {
    if (!node) {
        lua_pushnil(L);
        return;
    }
#if INU_SPINE_HAS_CONV
    object_to_luaval<ax::Node>(L, "ax.Node", node);
#elif INU_SPINE_HAS_TOLUA
    tolua_pushusertype(L, static_cast<void*>(node), "ax.Node");
#else
    lua_pushlightuserdata(L, node);
#endif
}

void pushTrackEntryTable(lua_State* L, const TrackEntry* entry) {
    if (!entry) {
        lua_pushnil(L);
        return;
    }
    lua_newtable(L);
    lua_pushinteger(L, entry->entryId);
    lua_setfield(L, -2, "entryId");
    lua_pushinteger(L, entry->trackIndex);
    lua_setfield(L, -2, "trackIndex");
    lua_pushlstring(L, entry->animationName.data(), entry->animationName.size());
    lua_setfield(L, -2, "animation");
    lua_pushboolean(L, entry->loop ? 1 : 0);
    lua_setfield(L, -2, "loop");
    lua_pushnumber(L, entry->time);
    lua_setfield(L, -2, "time");
    lua_pushnumber(L, entry->endTime);
    lua_setfield(L, -2, "endTime");
}

void pushEventTable(lua_State* L, const SpineEventPayload& ev) {
    lua_newtable(L);
    const char* typeName = "event";
    switch (ev.type) {
        case SpineEventType::Start: typeName = "start"; break;
        case SpineEventType::End: typeName = "end"; break;
        case SpineEventType::Complete: typeName = "complete"; break;
        case SpineEventType::Event: typeName = "event"; break;
    }
    lua_pushstring(L, typeName);
    lua_setfield(L, -2, "type");
    lua_pushinteger(L, ev.trackIndex);
    lua_setfield(L, -2, "trackIndex");
    lua_pushlstring(L, ev.animationName.data(), ev.animationName.size());
    lua_setfield(L, -2, "animation");
    lua_pushlstring(L, ev.animationName.data(), ev.animationName.size());
    lua_setfield(L, -2, "animationName");
    lua_pushinteger(L, ev.loopCount);
    lua_setfield(L, -2, "loopCount");

    if (ev.type == SpineEventType::Event) {
        lua_newtable(L);
        lua_pushlstring(L, ev.eventName.data(), ev.eventName.size());
        lua_setfield(L, -2, "name");
        lua_pushinteger(L, ev.intValue);
        lua_setfield(L, -2, "intValue");
        lua_pushnumber(L, ev.floatValue);
        lua_setfield(L, -2, "floatValue");
        lua_pushlstring(L, ev.stringValue.data(), ev.stringValue.size());
        lua_setfield(L, -2, "stringValue");
        lua_pushvalue(L, -1);
        lua_setfield(L, -3, "event");
        lua_setfield(L, -2, "eventData");
    }
}

void bindNodeEventHandler(lua_State* L, Spine21Node* node, SpineEventType type, int fnArgIdx) {
    auto refs = getOrCreateNodeRefs(L, node);
    const size_t idx = static_cast<size_t>(type);
    if (refs->nodeRefs[idx] != LUA_NOREF) {
        luaL_unref(L, LUA_REGISTRYINDEX, refs->nodeRefs[idx]);
        refs->nodeRefs[idx] = LUA_NOREF;
    }

    if (!lua_isfunction(L, fnArgIdx)) {
        node->clearEventCallback(type);
        return;
    }

    lua_pushvalue(L, fnArgIdx);
    const int ref = luaL_ref(L, LUA_REGISTRYINDEX);
    refs->nodeRefs[idx] = ref;

    node->setEventCallback(type, [refs, idx](const SpineEventPayload& ev) {
        if (!g_spineLuaAlive || !refs->L || refs->nodeRefs[idx] == LUA_NOREF) return;
        lua_State* state = refs->L;
        lua_rawgeti(state, LUA_REGISTRYINDEX, refs->nodeRefs[idx]);
        if (lua_isfunction(state, -1)) {
            pushEventTable(state, ev);
            if (lua_pcall(state, 1, 0, 0) != 0) {
                const char* err = lua_tostring(state, -1);
                AXLOGE("[Spine21Binding] Lua event callback error: {}", err ? err : "(unknown)");
                lua_pop(state, 1);
            }
        } else {
            lua_pop(state, 1);
        }
    });
}

void bindTrackEventHandler(lua_State* L, Spine21Node* node, SpineEventType type, int entryArgIdx, int fnArgIdx) {
    int entryId = 0;
    if (lua_istable(L, entryArgIdx)) {
        lua_getfield(L, entryArgIdx, "entryId");
        entryId = static_cast<int>(lua_tointeger(L, -1));
        lua_pop(L, 1);
    } else if (lua_isnumber(L, entryArgIdx)) {
        entryId = static_cast<int>(lua_tointeger(L, entryArgIdx));
    }
    if (entryId <= 0) return;

    auto refs = getOrCreateNodeRefs(L, node);
    auto [itEntry, inserted] = refs->trackRefs.emplace(
        entryId, std::array<int, 4>{LUA_NOREF, LUA_NOREF, LUA_NOREF, LUA_NOREF});
    (void)inserted;
    auto& arr = itEntry->second;

    const size_t idx = static_cast<size_t>(type);
    if (arr[idx] != LUA_NOREF && arr[idx] != LUA_REFNIL) {
        luaL_unref(L, LUA_REGISTRYINDEX, arr[idx]);
        arr[idx] = LUA_NOREF;
    }

    if (!lua_isfunction(L, fnArgIdx)) {
        node->setTrackEventCallback(entryId, type, nullptr);
        return;
    }

    lua_pushvalue(L, fnArgIdx);
    const int ref = luaL_ref(L, LUA_REGISTRYINDEX);
    arr[idx] = ref;

    node->setTrackEventCallback(entryId, type, [refs, entryId, idx](const SpineEventPayload& ev) {
        if (!g_spineLuaAlive || !refs->L) return;
        auto it = refs->trackRefs.find(entryId);
        if (it == refs->trackRefs.end() || it->second[idx] == LUA_NOREF) return;
        lua_State* state = refs->L;
        lua_rawgeti(state, LUA_REGISTRYINDEX, it->second[idx]);
        if (lua_isfunction(state, -1)) {
            pushEventTable(state, ev);
            if (lua_pcall(state, 1, 0, 0) != 0) {
                const char* err = lua_tostring(state, -1);
                AXLOGE("[Spine21Binding] Lua event callback error: {}", err ? err : "(unknown)");
                lua_pop(state, 1);
            }
        } else {
            lua_pop(state, 1);
        }
    });
}

// ============================================================================
// Lua C Function Implementations for sp.SkeletonAnimation / sp.SkeletonRenderer
// ============================================================================
int l_spine_create(lua_State* L) {
    // Support both sp.SkeletonAnimation:create(...) and sp.SkeletonAnimation.create(...)
    int argOffset = (lua_istable(L, 1) || lua_isuserdata(L, 1)) ? 1 : 0;
    const char* skelFile = luaL_optstring(L, 1 + argOffset, "");
    const char* atlasFile = luaL_optstring(L, 2 + argOffset, "");
    float scale = static_cast<float>(luaL_optnumber(L, 3 + argOffset, 1.0));
    int fileType = static_cast<int>(luaL_optinteger(L, 4 + argOffset, static_cast<int>(SkeletonFileType::Binary)));

    Spine21Node* node = Spine21Node::create(skelFile, atlasFile, scale, fileType);
    pushSpineNode(L, node);
    return 1;
}

int l_spine_setAnimation(lua_State* L) {
    Spine21Node* self = checkSpineNode(L);
    if (!self) { lua_pushnil(L); return 1; }
    int track = static_cast<int>(luaL_optinteger(L, 2, 0));
    const char* name = luaL_optstring(L, 3, "");
    bool loop = lua_toboolean(L, 4) != 0;
    pushTrackEntryTable(L, self->setAnimation(track, name, loop));
    return 1;
}

int l_spine_addAnimation(lua_State* L) {
    Spine21Node* self = checkSpineNode(L);
    if (!self) { lua_pushnil(L); return 1; }
    int track = static_cast<int>(luaL_optinteger(L, 2, 0));
    const char* name = luaL_optstring(L, 3, "");
    bool loop = lua_toboolean(L, 4) != 0;
    float delay = static_cast<float>(luaL_optnumber(L, 5, 0.0));
    pushTrackEntryTable(L, self->addAnimation(track, name, loop, delay));
    return 1;
}

int l_spine_clearTrack(lua_State* L) {
    if (auto* self = checkSpineNode(L)) {
        self->clearTrack(static_cast<int>(luaL_optinteger(L, 2, 0)));
    }
    return 0;
}

int l_spine_clearTracks(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->clearTracks();
    return 0;
}

int l_spine_getCurrent(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) { lua_pushnil(L); return 1; }
    pushTrackEntryTable(L, self->getCurrent(static_cast<int>(luaL_optinteger(L, 2, 0))));
    return 1;
}

int l_spine_setMix(lua_State* L) {
    if (auto* self = checkSpineNode(L)) {
        self->setMix(luaL_optstring(L, 2, ""), luaL_optstring(L, 3, ""),
                     static_cast<float>(luaL_optnumber(L, 4, 0.0)));
    }
    return 0;
}

int l_spine_setSkin(lua_State* L) {
    auto* self = checkSpineNode(L);
    bool ok = self ? self->setSkin(luaL_optstring(L, 2, "")) : false;
    lua_pushboolean(L, ok ? 1 : 0);
    return 1;
}

int l_spine_setToSetupPose(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setToSetupPose();
    return 0;
}

int l_spine_setSlotsToSetupPose(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setSlotsToSetupPose();
    return 0;
}

int l_spine_setBonesToSetupPose(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setBonesToSetupPose();
    return 0;
}

int l_spine_setTimeScale(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setTimeScale(static_cast<float>(luaL_optnumber(L, 2, 1.0)));
    return 0;
}

int l_spine_getTimeScale(lua_State* L) {
    auto* self = checkSpineNode(L);
    lua_pushnumber(L, self ? self->getTimeScale() : 1.0f);
    return 1;
}

int l_spine_setPause(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setPause(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_isPaused(lua_State* L) {
    auto* self = checkSpineNode(L);
    lua_pushboolean(L, (self && self->isPaused()) ? 1 : 0);
    return 1;
}

int l_spine_setBlendFunc(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) return 0;
    int src = 0;
    int dst = 0;
    if (lua_istable(L, 2)) {
        lua_getfield(L, 2, "src");
        src = static_cast<int>(lua_tointeger(L, -1));
        lua_pop(L, 1);
        lua_getfield(L, 2, "dst");
        dst = static_cast<int>(lua_tointeger(L, -1));
        lua_pop(L, 1);
    } else {
        src = static_cast<int>(luaL_optinteger(L, 2, 0x0302));
        dst = static_cast<int>(luaL_optinteger(L, 3, 0x0303));
    }
    ax::BlendFunc bf = ax::BlendFunc::ALPHA_NON_PREMULTIPLIED;
    if (dst == 1 /* GL_ONE */) {
        bf = ax::BlendFunc::ADDITIVE;
    } else if (src == 1 /* GL_ONE */ && dst == 0x0303 /* GL_ONE_MINUS_SRC_ALPHA */) {
        bf = ax::BlendFunc::ALPHA_PREMULTIPLIED;
    }
    self->setBlendFunc(bf);
    return 0;
}

int l_spine_getBlendFunc(lua_State* L) {
    auto* self = checkSpineNode(L);
    ax::BlendFunc bf = self ? self->getBlendFunc() : ax::BlendFunc::ALPHA_NON_PREMULTIPLIED;
    lua_newtable(L);
    lua_pushinteger(L, static_cast<lua_Integer>(bf.src));
    lua_setfield(L, -2, "src");
    lua_pushinteger(L, static_cast<lua_Integer>(bf.dst));
    lua_setfield(L, -2, "dst");
    return 1;
}

int l_spine_setOpacityModifyRGB(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setOpacityModifyRGB(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_isOpacityModifyRGB(lua_State* L) {
    auto* self = checkSpineNode(L);
    lua_pushboolean(L, (self && self->isOpacityModifyRGB()) ? 1 : 0);
    return 1;
}

int l_spine_setDebugBonesEnabled(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setDebugBonesEnabled(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_getDebugBonesEnabled(lua_State* L) {
    auto* self = checkSpineNode(L);
    lua_pushboolean(L, (self && self->getDebugBonesEnabled()) ? 1 : 0);
    return 1;
}

int l_spine_setDebugSlotsEnabled(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setDebugSlotsEnabled(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_getDebugSlotsEnabled(lua_State* L) {
    auto* self = checkSpineNode(L);
    lua_pushboolean(L, (self && self->getDebugSlotsEnabled()) ? 1 : 0);
    return 1;
}

int l_spine_setDebugBBoxEnabled(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setDebugBBoxEnabled(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_setAttachmentTexture(lua_State* L) {
    if (auto* self = checkSpineNode(L)) {
        self->setAttachmentTexture(luaL_optstring(L, 2, ""), luaL_optstring(L, 3, ""));
    }
    return 0;
}

int l_spine_getBindingNode(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) { lua_pushnil(L); return 1; }
    const char* boneName = luaL_optstring(L, 2, "");
    int zOrder = static_cast<int>(luaL_optinteger(L, 3, 0));
    pushAxNode(L, self->getBindingNode(boneName, zOrder));
    return 1;
}

int l_spine_releaseBindingNode(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) return 0;
    if (lua_type(L, 2) == LUA_TNUMBER) {
        self->releaseBindingNodeByIndex(static_cast<int>(lua_tointeger(L, 2)));
    } else if (lua_isstring(L, 2)) {
        self->releaseBindingNode(lua_tostring(L, 2));
    }
    return 0;
}

int l_spine_findBone(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) { lua_pushnil(L); return 1; }
    const Bone* b = self->findBone(luaL_optstring(L, 2, ""));
    if (!b) { lua_pushnil(L); return 1; }
    lua_newtable(L);
    lua_pushnumber(L, b->x); lua_setfield(L, -2, "x");
    lua_pushnumber(L, b->y); lua_setfield(L, -2, "y");
    lua_pushnumber(L, b->worldX); lua_setfield(L, -2, "worldX");
    lua_pushnumber(L, b->worldY); lua_setfield(L, -2, "worldY");
    lua_pushnumber(L, b->rotation); lua_setfield(L, -2, "rotation");
    lua_pushnumber(L, b->scaleX); lua_setfield(L, -2, "scaleX");
    lua_pushnumber(L, b->scaleY); lua_setfield(L, -2, "scaleY");
    lua_pushnumber(L, b->worldRotation); lua_setfield(L, -2, "worldRotation");
    lua_pushnumber(L, b->worldScaleX); lua_setfield(L, -2, "worldScaleX");
    lua_pushnumber(L, b->worldScaleY); lua_setfield(L, -2, "worldScaleY");
    return 1;
}

void pushVec2Table(lua_State* L, const ax::Vec2& v) {
    lua_newtable(L);
    lua_pushnumber(L, v.x);
    lua_setfield(L, -2, "x");
    lua_pushnumber(L, v.y);
    lua_setfield(L, -2, "y");
}

int l_spine_getBonePosition(lua_State* L) {
    auto* self = checkSpineNode(L);
    ax::Vec2 p = self ? self->getBonePosition(luaL_optstring(L, 2, "")) : ax::Vec2::ZERO;
    pushVec2Table(L, p);
    return 1;
}

int l_spine_getPositionInSkeleton(lua_State* L) {
    auto* self = checkSpineNode(L);
    ax::Vec2 p = self ? self->getPositionInSkeleton(luaL_optstring(L, 2, "")) : ax::Vec2::ZERO;
    pushVec2Table(L, p);
    return 1;
}

int l_spine_getSlotWorldPosition(lua_State* L) {
    auto* self = checkSpineNode(L);
    ax::Vec2 p = self ? self->getSlotWorldPosition(luaL_optstring(L, 2, "")) : ax::Vec2::ZERO;
    pushVec2Table(L, p);
    return 1;
}

int l_spine_findEventTime(lua_State* L) {
    auto* self = checkSpineNode(L);
    float t = self ? self->findEventTime(luaL_optstring(L, 2, ""), luaL_optstring(L, 3, ""),
                                         luaL_optstring(L, 4, ""))
                   : -1.0f;
    lua_pushnumber(L, t);
    return 1;
}

int l_spine_getEventString(lua_State* L) {
    auto* self = checkSpineNode(L);
    std::string s = self ? self->getEventString(luaL_optstring(L, 2, ""), luaL_optstring(L, 3, "")) : "";
    lua_pushlstring(L, s.data(), s.size());
    return 1;
}

int l_spine_getBoundingBox(lua_State* L) {
    auto* self = checkSpineNode(L);
    ax::Rect r = self ? self->getBoundingBox() : ax::Rect::ZERO;
    lua_newtable(L);
    lua_pushnumber(L, r.origin.x); lua_setfield(L, -2, "x");
    lua_pushnumber(L, r.origin.y); lua_setfield(L, -2, "y");
    lua_pushnumber(L, r.size.width); lua_setfield(L, -2, "width");
    lua_pushnumber(L, r.size.height); lua_setfield(L, -2, "height");
    return 1;
}

int l_spine_enableGhost(lua_State* L) {
    if (auto* self = checkSpineNode(L)) {
        int maxF = static_cast<int>(luaL_optinteger(L, 2, 6));
        int stepF = static_cast<int>(luaL_optinteger(L, 3, 2));
        self->enableGhost(maxF, stepF);
    }
    return 0;
}

int l_spine_disableGhost(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->disableGhost();
    return 0;
}

int l_spine_setGhostColor(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) return 0;
    uint8_t r = 128, g = 180, b = 255, a = 140;
    if (lua_istable(L, 2)) {
        lua_getfield(L, 2, "r"); if (lua_isnumber(L, -1)) r = static_cast<uint8_t>(lua_tointeger(L, -1)); lua_pop(L, 1);
        lua_getfield(L, 2, "g"); if (lua_isnumber(L, -1)) g = static_cast<uint8_t>(lua_tointeger(L, -1)); lua_pop(L, 1);
        lua_getfield(L, 2, "b"); if (lua_isnumber(L, -1)) b = static_cast<uint8_t>(lua_tointeger(L, -1)); lua_pop(L, 1);
        lua_getfield(L, 2, "a"); if (lua_isnumber(L, -1)) a = static_cast<uint8_t>(lua_tointeger(L, -1)); lua_pop(L, 1);
    } else {
        r = static_cast<uint8_t>(luaL_optinteger(L, 2, 128));
        g = static_cast<uint8_t>(luaL_optinteger(L, 3, 180));
        b = static_cast<uint8_t>(luaL_optinteger(L, 4, 255));
        a = static_cast<uint8_t>(luaL_optinteger(L, 5, 140));
    }
    self->setGhostColor(r, g, b, a);
    return 0;
}

int l_spine_setBlur(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setBlur(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_setGray(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->setGray(lua_toboolean(L, 2) != 0);
    return 0;
}

int l_spine_loadEvent(lua_State* L) {
    auto* self = checkSpineNode(L);
    const char* path = luaL_optstring(L, 2, "");
    const bool ok = self ? self->loadEvent(path ? path : "") : false;
    lua_pushboolean(L, ok ? 1 : 0);
    return 1;
}

int l_spine_clearEvent(lua_State* L) {
    if (auto* self = checkSpineNode(L)) self->clearEvent();
    return 0;
}

int l_spine_eventLoaded(lua_State* L) {
    auto* self = checkSpineNode(L);
    lua_pushboolean(L, (self && self->eventLoaded()) ? 1 : 0);
    return 1;
}

int l_spine_registerSpineEventHandler(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) return 0;
    int evType = static_cast<int>(luaL_optinteger(L, 3, 0));
    if (evType >= 0 && evType <= 3) {
        bindNodeEventHandler(L, self, static_cast<SpineEventType>(evType), 2);
    }
    return 0;
}

int l_spine_unregisterSpineEventHandler(lua_State* L) {
    auto* self = checkSpineNode(L);
    if (!self) return 0;
    int evType = static_cast<int>(luaL_optinteger(L, 2, 0));
    if (evType >= 0 && evType <= 3) {
        auto refs = getOrCreateNodeRefs(L, self);
        const size_t idx = static_cast<size_t>(evType);
        if (refs->nodeRefs[idx] != LUA_NOREF) {
            luaL_unref(L, LUA_REGISTRYINDEX, refs->nodeRefs[idx]);
            refs->nodeRefs[idx] = LUA_NOREF;
        }
        self->clearEventCallback(static_cast<SpineEventType>(evType));
    }
    return 0;
}

int l_spine_setStartListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindNodeEventHandler(L, self, SpineEventType::Start, 2);
    return 0;
}
int l_spine_setEndListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindNodeEventHandler(L, self, SpineEventType::End, 2);
    return 0;
}
int l_spine_setCompleteListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindNodeEventHandler(L, self, SpineEventType::Complete, 2);
    return 0;
}
int l_spine_setEventListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindNodeEventHandler(L, self, SpineEventType::Event, 2);
    return 0;
}

int l_spine_setTrackStartListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindTrackEventHandler(L, self, SpineEventType::Start, 2, 3);
    return 0;
}
int l_spine_setTrackEndListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindTrackEventHandler(L, self, SpineEventType::End, 2, 3);
    return 0;
}
int l_spine_setTrackCompleteListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindTrackEventHandler(L, self, SpineEventType::Complete, 2, 3);
    return 0;
}
int l_spine_setTrackEventListener(lua_State* L) {
    if (auto* self = checkSpineNode(L)) bindTrackEventHandler(L, self, SpineEventType::Event, 2, 3);
    return 0;
}

// Global skeleton cache functions
int l_skeletonCache_insert(lua_State* L) {
    const char* skelPath = luaL_optstring(L, 1, "");
    const char* atlasPath = luaL_optstring(L, 2, "");
    float scale = static_cast<float>(luaL_optnumber(L, 3, 1.0));
    int fileType = static_cast<int>(luaL_optinteger(L, 4, static_cast<int>(SkeletonFileType::Binary)));
    lua_pushboolean(L, skeletonCacheInsert(skelPath, atlasPath, scale, fileType) ? 1 : 0);
    return 1;
}

int l_skeletonCache_delete(lua_State* L) {
    skeletonCacheDelete(luaL_optstring(L, 1, ""));
    return 0;
}

int l_skeletonCache_clear(lua_State* /*L*/) {
    skeletonCacheClear();
    return 0;
}

static const luaL_Reg kSpineMethods[] = {
    {"create", l_spine_create},
    {"createWithFile", l_spine_create},
    {"setAnimation", l_spine_setAnimation},
    {"addAnimation", l_spine_addAnimation},
    {"clearTrack", l_spine_clearTrack},
    {"clearTracks", l_spine_clearTracks},
    {"getCurrent", l_spine_getCurrent},
    {"setMix", l_spine_setMix},
    {"setSkin", l_spine_setSkin},
    {"setToSetupPose", l_spine_setToSetupPose},
    {"setSlotsToSetupPose", l_spine_setSlotsToSetupPose},
    {"setBonesToSetupPose", l_spine_setBonesToSetupPose},
    {"setTimeScale", l_spine_setTimeScale},
    {"getTimeScale", l_spine_getTimeScale},
    {"setPause", l_spine_setPause},
    {"isPaused", l_spine_isPaused},
    {"setBlendFunc", l_spine_setBlendFunc},
    {"getBlendFunc", l_spine_getBlendFunc},
    {"setOpacityModifyRGB", l_spine_setOpacityModifyRGB},
    {"isOpacityModifyRGB", l_spine_isOpacityModifyRGB},
    {"setDebugBonesEnabled", l_spine_setDebugBonesEnabled},
    {"getDebugBonesEnabled", l_spine_getDebugBonesEnabled},
    {"setDebugSlotsEnabled", l_spine_setDebugSlotsEnabled},
    {"getDebugSlotsEnabled", l_spine_getDebugSlotsEnabled},
    {"setDebugBBoxEnabled", l_spine_setDebugBBoxEnabled},
    {"setAttachmentTexture", l_spine_setAttachmentTexture},
    {"getBindingNode", l_spine_getBindingNode},
    {"releaseBindingNode", l_spine_releaseBindingNode},
    {"findBone", l_spine_findBone},
    {"getBonePosition", l_spine_getBonePosition},
    {"getPositionInSkeleton", l_spine_getPositionInSkeleton},
    {"getSlotWorldPosition", l_spine_getSlotWorldPosition},
    {"findEventTime", l_spine_findEventTime},
    {"getEventString", l_spine_getEventString},
    {"getBoundingBox", l_spine_getBoundingBox},
    {"enableGhost", l_spine_enableGhost},
    {"disableGhost", l_spine_disableGhost},
    {"setGhostColor", l_spine_setGhostColor},
    {"setBlur", l_spine_setBlur},
    {"setGray", l_spine_setGray},
    {"loadEvent", l_spine_loadEvent},
    {"clearEvent", l_spine_clearEvent},
    {"eventLoaded", l_spine_eventLoaded},
    {"registerSpineEventHandler", l_spine_registerSpineEventHandler},
    {"unregisterSpineEventHandler", l_spine_unregisterSpineEventHandler},
    {"setStartListener", l_spine_setStartListener},
    {"setEndListener", l_spine_setEndListener},
    {"setCompleteListener", l_spine_setCompleteListener},
    {"setEventListener", l_spine_setEventListener},
    {"setTrackStartListener", l_spine_setTrackStartListener},
    {"setTrackEndListener", l_spine_setTrackEndListener},
    {"setTrackCompleteListener", l_spine_setTrackCompleteListener},
    {"setTrackEventListener", l_spine_setTrackEventListener},
    {nullptr, nullptr}
};

}  // namespace

void shutdownSpine21Lua() {
    g_spineLuaAlive = false;
    for (auto& [node, refs] : g_nodeRefs) {
        if (refs) {
            refs->L = nullptr;
            refs->trackRefs.clear();
        }
    }
    g_nodeRefs.clear();
}

int registerSpine21Lua(lua_State* L) {
    if (!L) return 0;
    g_spineLuaAlive = true;

#if INU_SPINE_HAS_TOLUA
    // Determine registered base Node class name in Axmol 2.x ("ax.Node" or "cc.Node")
    const char* baseNodeType = "";
    luaL_getmetatable(L, "ax.Node");
    if (lua_istable(L, -1)) {
        baseNodeType = "ax.Node";
    }
    lua_pop(L, 1);
    if (baseNodeType[0] == '\0') {
        luaL_getmetatable(L, "cc.Node");
        if (lua_istable(L, -1)) {
            baseNodeType = "cc.Node";
        }
        lua_pop(L, 1);
    }

    tolua_open(L);
    lua_getglobal(L, "_G");
    if (lua_istable(L, -1)) {
        tolua_usertype(L, kSpineClassName);
        tolua_module(L, "sp", 0);
        tolua_beginmodule(L, "sp");
        tolua_cclass(L, "SkeletonAnimation", kSpineClassName, baseNodeType, nullptr);
        tolua_beginmodule(L, "SkeletonAnimation");
        for (const luaL_Reg* r = kSpineMethods; r->name != nullptr; ++r) {
            tolua_function(L, r->name, r->func);
        }
        tolua_endmodule(L);
        tolua_endmodule(L);
    }
    lua_pop(L, 1);

    // Ensure _G.sp.SkeletonAnimation and _G.sp.SkeletonRenderer point directly to the registered metatable
    lua_getglobal(L, "sp");
    if (!lua_istable(L, -1)) {
        lua_pop(L, 1);
        lua_newtable(L);
        lua_pushvalue(L, -1);
        lua_setglobal(L, "sp");
    }
    luaL_getmetatable(L, kSpineClassName);
    if (lua_istable(L, -1)) {
        lua_pushvalue(L, -1);
        lua_setfield(L, -3, "SkeletonAnimation");
        lua_setfield(L, -2, "SkeletonRenderer");
    } else {
        lua_pop(L, 1);
    }
    lua_pop(L, 1);
#else
    luaL_newmetatable(L, kSpineClassName);
    lua_pushvalue(L, -1);
    lua_setfield(L, -2, "__index");
    for (const luaL_Reg* r = kSpineMethods; r->name != nullptr; ++r) {
        lua_pushcfunction(L, r->func);
        lua_setfield(L, -2, r->name);
    }
    lua_getglobal(L, "sp");
    if (!lua_istable(L, -1)) {
        lua_pop(L, 1);
        lua_newtable(L);
        lua_pushvalue(L, -1);
        lua_setglobal(L, "sp");
    }
    lua_pushvalue(L, -2);
    lua_setfield(L, -2, "SkeletonAnimation");
    lua_pushvalue(L, -2);
    lua_setfield(L, -2, "SkeletonRenderer");
    lua_pop(L, 2);
#endif

    // Register sp.EventType constants
    lua_getglobal(L, "sp");
    if (!lua_istable(L, -1)) {
        lua_pop(L, 1);
        lua_newtable(L);
        lua_pushvalue(L, -1);
        lua_setglobal(L, "sp");
    }
    lua_newtable(L);
    lua_pushinteger(L, static_cast<lua_Integer>(SpineEventType::Start));
    lua_setfield(L, -2, "ANIMATION_START");
    lua_pushinteger(L, static_cast<lua_Integer>(SpineEventType::End));
    lua_setfield(L, -2, "ANIMATION_END");
    lua_pushinteger(L, static_cast<lua_Integer>(SpineEventType::Complete));
    lua_setfield(L, -2, "ANIMATION_COMPLETE");
    lua_pushinteger(L, static_cast<lua_Integer>(SpineEventType::Event));
    lua_setfield(L, -2, "ANIMATION_EVENT");
    lua_setfield(L, -2, "EventType");
    lua_pop(L, 1);

    // Register global skeleton cache helpers
    lua_pushcfunction(L, l_skeletonCache_insert);
    lua_setglobal(L, "skeletonCache_insert");
    lua_pushcfunction(L, l_skeletonCache_delete);
    lua_setglobal(L, "skeletonCache_delete");
    lua_pushcfunction(L, l_skeletonCache_clear);
    lua_setglobal(L, "skeletonCache_clear");

    return 0;
}

}  // namespace spine21
}  // namespace inuyasha
