#pragma once

#include <string>

struct lua_State;

namespace inuyasha {
namespace spine21 {

/**
 * Spine 2.1.27 binary (.skel) + atlas (.atlas) runtime & Lua binding contract.
 * Implementation owned by @codex-fanout in:
 *   - Source/spine21/Spine21Loader.h/.cpp
 *   - Source/spine21/Spine21Binding.cpp
 *
 * Axmol 2.x ships Spine 3.8+/4.x by default, which CANNOT parse InuYasha's
 * Spine 2.1.27 binary `.skel` files. This module provides a dedicated Spine 2.1.27
 * binary/atlas parser, animation state evaluator (including DrawOrderTimeline,
 * additiveBlending, MeshAttachment, SkinnedMeshAttachment, EventTimeline),
 * Axmol mesh renderer node, and Lua `sp.SkeletonAnimation` binding.
 */

enum class SpineEventType : int {
    Start = 0,
    End = 1,
    Complete = 2,
    Event = 3
};

enum class SkeletonFileType : int {
    Json = 1,
    Binary = 2,
    JsonAsync = 3,
    BinaryAsync = 4,
    BinarySingleton = 5
};

// Skeleton data cache helpers matching InuYasha's global Lua functions:
//   skeletonCache_insert(skelPath, atlasPath, scale, fileType)
//   skeletonCache_delete(skelPath)
//   skeletonCache_clear()
bool skeletonCacheInsert(const std::string& skelPath,
                         const std::string& atlasPath,
                         float scale = 1.0f,
                         int fileType = static_cast<int>(SkeletonFileType::Binary));
void skeletonCacheDelete(const std::string& skelPath);
void skeletonCacheClear();

/**
 * Registers the Spine 2.1.27 Lua bindings into `L`:
 *
 * Tables / Types:
 *   - `sp.SkeletonAnimation` & `sp.SkeletonRenderer` (ax::Node subclass):
 *       create(skelFile, atlasFile [, scale [, fileType]])
 *       createWithFile(skelFile, atlasFile [, scale [, fileType]])
 *       setAnimation(trackIndex, name, loop) -> TrackEntry
 *       addAnimation(trackIndex, name, loop [, delay]) -> TrackEntry
 *       clearTrack(trackIndex), clearTracks(), getCurrent(trackIndex)
 *       setMix(fromAnim, toAnim, duration)
 *       setSkin(skinName) -> bool
 *       setToSetupPose(), setSlotsToSetupPose(), setBonesToSetupPose()
 *       setTimeScale(scale), getTimeScale()
 *       setPause(paused), isPaused()
 *       setBlendFunc(src, dst), getBlendFunc()
 *       setOpacityModifyRGB(v), isOpacityModifyRGB()
 *       setDebugBonesEnabled(v), getDebugBonesEnabled()
 *       setDebugSlotsEnabled(v), getDebugSlotsEnabled()
 *       setDebugBBoxEnabled(v)
 *       setAttachmentTexture(slotName, texturePath)
 *       getBindingNode(boneName, zOrder) -> ax::Node*
 *       releaseBindingNode(idxOrName)
 *       findBone(name), getBonePosition(name), getPositionInSkeleton(name), getSlotWorldPosition(name)
 *       findEventTime(animationName, eventName [, strValue]) -> number
 *       getEventString(animationName, eventName) -> string
 *       getBoundingBox() -> cc.rect
 *       enableGhost([maxGhostFrame [, stepFrame]]), disableGhost(), setGhostColor(c4b), setBlur(bool)
 *       setGray(bool)
 *       registerSpineEventHandler(fn, eventType), unregisterSpineEventHandler(eventType)
 *       setStartListener(fn), setEndListener(fn), setCompleteListener(fn), setEventListener(fn)
 *       setTrackStartListener(entry, fn), setTrackEndListener(entry, fn)
 *       setTrackCompleteListener(entry, fn), setTrackEventListener(entry, fn)
 *   - `sp.EventType` (ANIMATION_START=0, ANIMATION_END=1, ANIMATION_COMPLETE=2, ANIMATION_EVENT=3)
 *   - Global `skeletonCache_insert`, `skeletonCache_delete`, `skeletonCache_clear`
 */
int registerSpine21Lua(lua_State* L);
void shutdownSpine21Lua();

}  // namespace spine21
}  // namespace inuyasha
