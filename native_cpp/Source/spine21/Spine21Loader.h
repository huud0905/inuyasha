#pragma once

#include "core/Spine21Binding.h"
#include "axmol.h"

#include <array>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <type_traits>
#include <unordered_map>
#include <vector>

namespace inuyasha {
namespace spine21 {

// ============================================================================
// Spine 2.1.27 Atlas Data Structures
// ============================================================================
struct AtlasPage {
    std::string name;
    std::string texturePath;
    int width = 0;
    int height = 0;
    bool linearFilter = true;
    bool repeatX = false;
    bool repeatY = false;
    ax::Texture2D* texture = nullptr;  // Retained while AtlasPage lives

    AtlasPage() = default;
    ~AtlasPage();
    AtlasPage(const AtlasPage&) = delete;
    AtlasPage& operator=(const AtlasPage&) = delete;
    AtlasPage(AtlasPage&& other) noexcept;
    AtlasPage& operator=(AtlasPage&& other) noexcept;
};

struct AtlasRegion {
    std::string name;
    int pageIndex = -1;
    bool rotate = false;
    int x = 0;
    int y = 0;
    int width = 0;
    int height = 0;
    float u = 0.0f;
    float v = 0.0f;
    float u2 = 1.0f;
    float v2 = 1.0f;
    int originalWidth = 0;
    int originalHeight = 0;
    int offsetX = 0;
    int offsetY = 0;
    int index = -1;
};

struct Atlas {
    std::string atlasPath;
    std::vector<AtlasPage> pages;
    std::vector<AtlasRegion> regions;
    std::unordered_map<std::string, size_t> regionMap;

    const AtlasRegion* findRegion(const std::string& name) const;
    ax::Texture2D* getPageTexture(int pageIndex) const;

    static std::shared_ptr<Atlas> loadFromFile(const std::string& atlasPath);
};

// ============================================================================
// Spine 2.1.27 Skeleton Data Structures
// ============================================================================
struct Color4F {
    float r = 1.0f;
    float g = 1.0f;
    float b = 1.0f;
    float a = 1.0f;
};

struct BoneData {
    int index = 0;
    std::string name;
    int parentIndex = -1;
    float length = 0.0f;
    float x = 0.0f;
    float y = 0.0f;
    float rotation = 0.0f;
    float scaleX = 1.0f;
    float scaleY = 1.0f;
    bool flipX = false;
    bool flipY = false;
    bool inheritScale = true;
    bool inheritRotation = true;
};

struct SlotData {
    int index = 0;
    std::string name;
    int boneIndex = -1;
    Color4F color;
    std::string attachmentName;
    bool additiveBlending = false;
};

struct IkConstraintData {
    std::string name;
    std::vector<int> boneIndices;
    int targetBoneIndex = -1;
    float mix = 1.0f;
    int bendDirection = 1;
};

struct EventData {
    std::string name;
    int intValue = 0;
    float floatValue = 0.0f;
    std::string stringValue;
};

enum class AttachmentType : int {
    Region = 0,
    BoundingBox = 1,
    Mesh = 2,
    SkinnedMesh = 3
};

struct AttachmentData {
    AttachmentType type = AttachmentType::Region;
    std::string name;
    std::string path;
    Color4F color;

    // Region properties
    float x = 0.0f;
    float y = 0.0f;
    float scaleX = 1.0f;
    float scaleY = 1.0f;
    float rotation = 0.0f;
    float width = 0.0f;
    float height = 0.0f;
    std::array<float, 8> regionOffset = {0, 0, 0, 0, 0, 0, 0, 0};
    std::array<float, 8> regionUVs = {0, 0, 0, 1, 1, 1, 1, 0};

    // Atlas lookup
    int regionIndex = -1;

    // BoundingBox / Mesh / SkinnedMesh geometry
    std::vector<float> vertices;      // Local xy pairs (Region/BBox/Mesh)
    std::vector<float> regionMeshUVs; // Normalized 0..1 UVs (before atlas remap)
    std::vector<float> uvs;           // Remapped atlas UVs
    std::vector<uint16_t> triangles;
    int hullLength = 0;

    // SkinnedMesh weights: [boneCount, boneIdx, vx, vy, weight, ...]
    std::vector<int> bones;
    std::vector<float> weights;
    int worldVerticesLength = 0;
};

struct SkinData {
    std::string name;
    // Key: (slotIndex << 32) or slotIndex -> attachmentName -> AttachmentData
    std::vector<std::unordered_map<std::string, std::shared_ptr<AttachmentData>>> slotAttachments;

    std::shared_ptr<AttachmentData> getAttachment(int slotIndex, const std::string& attachmentName) const;
};

// ============================================================================
// Spine 2.1.27 Animation Timelines
// ============================================================================
enum class CurveType : uint8_t {
    Linear = 0,
    Stepped = 1,
    Bezier = 2
};

struct CurveData {
    // 19 segments per keyframe (18 x/y pairs) matching Spine 2.1 CurveTimeline
    std::vector<CurveType> types;
    std::vector<std::array<float, 18>> bezierSegments;

    void resize(size_t frameCount);
    void setLinear(size_t frameIndex);
    void setStepped(size_t frameIndex);
    void setBezier(size_t frameIndex, float cx1, float cy1, float cx2, float cy2);
    float getCurvePercent(size_t frameIndex, float percent) const;
};

struct RotateTimeline {
    int boneIndex = 0;
    std::vector<float> frames;  // [time, angle, ...] stride 2
    CurveData curves;
};

struct TranslateTimeline {
    int boneIndex = 0;
    std::vector<float> frames;  // [time, x, y, ...] stride 3
    CurveData curves;
};

struct ScaleTimeline {
    int boneIndex = 0;
    std::vector<float> frames;  // [time, sx, sy, ...] stride 3
    CurveData curves;
};

struct FlipTimeline {
    int boneIndex = 0;
    bool isX = true;
    std::vector<float> frames;  // [time, flip(0/1), ...] stride 2
};

struct ColorTimeline {
    int slotIndex = 0;
    std::vector<float> frames;  // [time, r, g, b, a, ...] stride 5
    CurveData curves;
};

struct AttachmentTimeline {
    int slotIndex = 0;
    std::vector<float> frames;  // [time, ...]
    std::vector<std::string> attachmentNames;
};

struct DrawOrderKeyframe {
    float time = 0.0f;
    std::vector<int> drawOrder;  // Full slot index order, empty => setup order
};

struct DrawOrderTimeline {
    std::vector<DrawOrderKeyframe> keyframes;
};

struct EventKeyframe {
    float time = 0.0f;
    int eventIndex = -1;
    std::string name;
    int intValue = 0;
    float floatValue = 0.0f;
    std::string stringValue;
};

struct EventTimeline {
    std::vector<EventKeyframe> keyframes;
};

struct IkConstraintTimeline {
    int ikConstraintIndex = 0;
    std::vector<float> frames;  // [time, mix, bendDirection, ...] stride 3
    CurveData curves;
};

struct FfdTimeline {
    int slotIndex = 0;
    std::string skinName;
    std::string attachmentName;
    std::vector<float> frames;                    // [time, ...]
    std::vector<std::vector<float>> frameVertices; // Full vertex array per keyframe
    CurveData curves;
};

struct AnimationData {
    std::string name;
    float duration = 0.0f;

    std::vector<RotateTimeline> rotateTimelines;
    std::vector<TranslateTimeline> translateTimelines;
    std::vector<ScaleTimeline> scaleTimelines;
    std::vector<FlipTimeline> flipTimelines;
    std::vector<ColorTimeline> colorTimelines;
    std::vector<AttachmentTimeline> attachmentTimelines;
    std::vector<IkConstraintTimeline> ikTimelines;
    std::vector<FfdTimeline> ffdTimelines;
    DrawOrderTimeline drawOrderTimeline;
    EventTimeline eventTimeline;

    float findEventTime(const std::string& eventName, const std::string& strValue = "") const;
    std::string getEventString(const std::string& eventName) const;
};

struct SkeletonData {
    std::string name;
    std::string skelPath;
    std::string atlasPath;
    std::string hash;
    std::string version;
    float width = 0.0f;
    float height = 0.0f;
    float scale = 1.0f;

    std::shared_ptr<Atlas> atlas;
    std::vector<BoneData> bones;
    std::vector<SlotData> slots;
    std::vector<IkConstraintData> ikConstraints;
    std::vector<SkinData> skins;
    int defaultSkinIndex = 0;
    std::vector<EventData> events;
    std::vector<AnimationData> animations;

    std::unordered_map<std::string, int> boneIndexMap;
    std::unordered_map<std::string, int> slotIndexMap;
    std::unordered_map<std::string, int> animIndexMap;

    void buildLookupIndices();
    int findBoneIndex(const std::string& boneName) const;
    int findSlotIndex(const std::string& slotName) const;
    int findSkinIndex(const std::string& skinName) const;
    const AnimationData* findAnimation(const std::string& animName) const;
    std::shared_ptr<AttachmentData> findAttachment(int skinIndex,
                                                   int slotIndex,
                                                   const std::string& attachmentName) const;
};

// ============================================================================
// Loader & Global Cache
// ============================================================================
class SkeletonLoader {
public:
    static std::shared_ptr<SkeletonData> loadBinary(const std::string& skelPath,
                                                    const std::string& atlasPath,
                                                    float scale = 1.0f);
    static std::shared_ptr<SkeletonData> loadJson(const std::string& jsonPath,
                                                  const std::string& atlasPath,
                                                  float scale = 1.0f);
    static std::shared_ptr<SkeletonData> loadAuto(const std::string& skelPath,
                                                  const std::string& atlasPath,
                                                  float scale = 1.0f,
                                                  int fileType = static_cast<int>(SkeletonFileType::Binary));

    static std::shared_ptr<SkeletonData> getCached(const std::string& skelPath);
    static bool cacheInsert(const std::string& skelPath,
                            const std::string& atlasPath,
                            float scale = 1.0f,
                            int fileType = static_cast<int>(SkeletonFileType::Binary));
    static void cacheDelete(const std::string& skelPath);
    static void cacheClear();
};

// ============================================================================
// Runtime Skeleton & Animation State
// ============================================================================
struct Bone {
    const BoneData* data = nullptr;
    int parentIndex = -1;
    float x = 0.0f;
    float y = 0.0f;
    float rotation = 0.0f;
    float scaleX = 1.0f;
    float scaleY = 1.0f;
    bool flipX = false;
    bool flipY = false;

    // World transform matrix (Spine 2.1 convention: m00=a, m01=b, m10=c, m11=d)
    float a = 1.0f;
    float b = 0.0f;
    float c = 0.0f;
    float d = 1.0f;
    float worldX = 0.0f;
    float worldY = 0.0f;
    float worldRotation = 0.0f;
    float worldScaleX = 1.0f;
    float worldScaleY = 1.0f;
    bool worldFlipX = false;
    bool worldFlipY = false;

    void setToSetupPose();
};

struct Slot {
    const SlotData* data = nullptr;
    int boneIndex = -1;
    Color4F color;
    std::shared_ptr<AttachmentData> attachment;
    std::vector<float> attachmentVertices;  // FFD deformed vertices
    ax::Texture2D* overrideTexture = nullptr; // Retained while set

    Slot() = default;
    ~Slot();
    Slot(const Slot&) = delete;
    Slot& operator=(const Slot&) = delete;
    Slot(Slot&& other) noexcept;
    Slot& operator=(Slot&& other) noexcept;

    void setOverrideTexture(ax::Texture2D* tex);
    void setToSetupPose(const SkeletonData& skelData, int skinIndex);
};

struct SpineEventPayload {
    SpineEventType type = SpineEventType::Event;
    int trackIndex = 0;
    std::string animationName;
    int loopCount = 0;
    std::string eventName;
    int intValue = 0;
    float floatValue = 0.0f;
    std::string stringValue;
};

struct TrackEntry {
    int trackIndex = 0;
    int entryId = 0;
    const AnimationData* animation = nullptr;
    std::string animationName;
    bool loop = false;
    float delay = 0.0f;
    float time = 0.0f;
    float lastTime = -1.0f;
    float endTime = 0.0f;
    float timeScale = 1.0f;
    float mixTime = 0.0f;
    float mixDuration = 0.0f;
    float mix = 1.0f;
    int loopCount = 0;
    std::unique_ptr<TrackEntry> previous;
    std::unique_ptr<TrackEntry> next;
};

// ============================================================================
// Axmol 2.x Spine 2.1.27 Renderer & Animation Node
// ============================================================================
class Spine21Node : public ax::Node {
public:
    using EventCallback = std::function<void(const SpineEventPayload&)>;
    using CleanupCallback = std::function<void(Spine21Node*)>;
    using TrackRemovedCallback = std::function<void(Spine21Node*, int)>;

    static Spine21Node* create(const std::string& skelFile,
                               const std::string& atlasFile,
                               float scale = 1.0f,
                               int fileType = static_cast<int>(SkeletonFileType::Binary));
    static Spine21Node* createWithData(std::shared_ptr<SkeletonData> data);

    Spine21Node();
    ~Spine21Node() override;

    bool initWithData(std::shared_ptr<SkeletonData> data);

    // ax::Node overrides
    void update(float dt) override;
    void draw(ax::Renderer* renderer, const ax::Mat4& transform, uint32_t flags) override;
    ax::Rect getBoundingBox() const override;

    // Animation Track API
    TrackEntry* setAnimation(int trackIndex, const std::string& name, bool loop);
    TrackEntry* addAnimation(int trackIndex, const std::string& name, bool loop, float delay = 0.0f);
    void clearTrack(int trackIndex);
    void clearTracks();
    TrackEntry* getCurrent(int trackIndex) const;
    void setMix(const std::string& fromAnim, const std::string& toAnim, float duration);

    // Skeleton / Pose / Skin API
    bool setSkin(const std::string& skinName);
    void setToSetupPose();
    void setSlotsToSetupPose();
    void setBonesToSetupPose();
    void setAttachmentTexture(const std::string& slotName, const std::string& texturePath);

    // Playback controls
    void setTimeScale(float scale) { m_timeScale = scale; }
    float getTimeScale() const { return m_timeScale; }
    void setPause(bool paused) { m_paused = paused; }
    bool isPaused() const { return m_paused; }

    // Rendering controls
    void setBlendFunc(const ax::BlendFunc& blendFunc);
    const ax::BlendFunc& getBlendFunc() const { return m_blendFunc; }
    void setOpacityModifyRGB(bool value) { m_premultipliedAlpha = value; }
    bool isOpacityModifyRGB() const { return m_premultipliedAlpha; }
    void setGray(bool gray) { m_gray = gray; }
    bool isGray() const { return m_gray; }

    // Debug visualization
    void setDebugBonesEnabled(bool enabled) { m_debugBones = enabled; }
    bool getDebugBonesEnabled() const { return m_debugBones; }
    void setDebugSlotsEnabled(bool enabled) { m_debugSlots = enabled; }
    bool getDebugSlotsEnabled() const { return m_debugSlots; }
    void setDebugBBoxEnabled(bool enabled) { m_debugBBox = enabled; }
    bool getDebugBBoxEnabled() const { return m_debugBBox; }

    // Ghost / Blur effects
    void enableGhost(int maxGhostFrame = 6, int stepFrame = 2);
    void disableGhost();
    void setGhostColor(uint8_t r, uint8_t g, uint8_t b, uint8_t a);
    void setBlur(bool enabled) { m_blur = enabled; }
    bool isBlur() const { return m_blur; }

    // Bone / Slot / Event Queries
    const Bone* findBone(const std::string& boneName) const;
    ax::Vec2 getBonePosition(const std::string& boneName) const;
    ax::Vec2 getPositionInSkeleton(const std::string& boneName) const;
    ax::Vec2 getSlotWorldPosition(const std::string& slotName) const;
    float findEventTime(const std::string& animationName,
                        const std::string& eventName,
                        const std::string& strValue = "") const;
    std::string getEventString(const std::string& animationName,
                               const std::string& eventName) const;

    // Bone-attached child nodes
    ax::Node* getBindingNode(const std::string& boneName, int zOrder = 0);
    void releaseBindingNode(const std::string& boneName);
    void releaseBindingNodeByIndex(int index);

    // Event listeners (node-level & track-entry-level)
    void setEventCallback(SpineEventType type, EventCallback cb);
    void clearEventCallback(SpineEventType type);
    void setTrackEventCallback(int entryId, SpineEventType type, EventCallback cb);
    void setCleanupCallback(CleanupCallback cb) { m_cleanupCallback = std::move(cb); }
    void setTrackRemovedCallback(TrackRemovedCallback cb) { m_trackRemovedCallback = std::move(cb); }

    // Moqikaka .event file state helpers (used by BattleFigureNode.lua / BattleDefine.lua)
    bool loadEvent(const std::string& path) {
        m_eventPath = path;
        return !m_eventPath.empty();
    }
    void clearEvent() { m_eventPath.clear(); }
    bool eventLoaded() const { return !m_eventPath.empty(); }

    const std::shared_ptr<SkeletonData>& getSkeletonData() const { return m_data; }

private:
    using VertexType = std::remove_pointer_t<decltype(ax::TrianglesCommand::Triangles::verts)>;
    using ProgramStateType =
        std::remove_pointer_t<decltype(ax::TrianglesCommand().getPipelineDescriptor().programState)>;

    ProgramStateType* getOrCreateBatchProgramState(ax::Texture2D* texture, const ax::Mat4& projMat);

    struct SlotRenderBatch {
        ax::Texture2D* texture = nullptr;
        ax::BlendFunc blendFunc = ax::BlendFunc::ALPHA_NON_PREMULTIPLIED;
        std::vector<VertexType> vertices;
        std::vector<uint16_t> indices;
        ax::TrianglesCommand::Triangles triangles{};
        ax::TrianglesCommand command;
    };

    struct GhostSnapshot {
        ax::Mat4 modelTransform;
        struct Batch {
            ax::Texture2D* texture = nullptr;
            ax::BlendFunc blendFunc = ax::BlendFunc::ALPHA_NON_PREMULTIPLIED;
            std::vector<VertexType> vertices;
            std::vector<uint16_t> indices;
            ax::TrianglesCommand::Triangles triangles{};
            ax::TrianglesCommand command;
        };
        std::vector<Batch> batches;
    };

    struct BindingNodeEntry {
        std::string boneName;
        int boneIndex = -1;
        ax::Node* node = nullptr;  // Retained while tracked so external removeFromParent never causes UAF

        BindingNodeEntry() = default;
        ~BindingNodeEntry() { AX_SAFE_RELEASE_NULL(node); }
        BindingNodeEntry(const BindingNodeEntry&) = delete;
        BindingNodeEntry& operator=(const BindingNodeEntry&) = delete;
        BindingNodeEntry(BindingNodeEntry&& other) noexcept
            : boneName(std::move(other.boneName)), boneIndex(other.boneIndex), node(other.node) {
            other.node = nullptr;
        }
        BindingNodeEntry& operator=(BindingNodeEntry&& other) noexcept {
            if (this != &other) {
                AX_SAFE_RELEASE_NULL(node);
                boneName = std::move(other.boneName);
                boneIndex = other.boneIndex;
                node = other.node;
                other.node = nullptr;
            }
            return *this;
        }
    };

    void updateAnimationState(float dt);
    void applyAnimation(const AnimationData& anim,
                        float lastTime,
                        float time,
                        bool loop,
                        float alpha,
                        std::vector<EventKeyframe>* outEvents);
    void updateWorldTransform();
    void updateBindingNodes();
    void computeSlotVertices(const Slot& slot,
                             const AttachmentData& att,
                             std::vector<float>& outXY) const;
    void emitEvent(const TrackEntry& entry, const SpineEventPayload& payload);
    void releaseTrackCallbacks(int entryId);
    float getMixDuration(const std::string& fromAnim, const std::string& toAnim) const;
    void captureGhostSnapshot(const ax::Mat4& transform, size_t batchStart, size_t batchEnd);
    void drawDebugOverlay();

    struct CachedProgramState {
        ProgramStateType* ps = nullptr;
        ax::Texture2D* texture = nullptr;
#if __has_include("rhi/ProgramState.h") || __has_include("axmol/rhi/ProgramState.h")
        ax::rhi::UniformLocation mvpLoc{};
#else
        ax::backend::UniformLocation mvpLoc{};
#endif
        ax::Mat4 lastProjMat{};
        bool hasProj = false;
        uint32_t lastUsedFrame = 0;
    };

    std::shared_ptr<SkeletonData> m_data;
    int m_skinIndex = 0;
    bool m_flipX = false;
    bool m_flipY = false;

    std::vector<Bone> m_bones;
    std::vector<Slot> m_slots;
    std::vector<int> m_drawOrder;
    std::vector<std::unique_ptr<TrackEntry>> m_tracks;
    std::unordered_map<std::string, float> m_mixMap;
    int m_nextEntryId = 1;

    float m_timeScale = 1.0f;
    bool m_paused = false;
    bool m_premultipliedAlpha = false;
    bool m_customBlend = false;
    ax::BlendFunc m_blendFunc = ax::BlendFunc::ALPHA_NON_PREMULTIPLIED;
    bool m_gray = false;
    bool m_blur = false;

    bool m_debugBones = false;
    bool m_debugSlots = false;
    bool m_debugBBox = false;
    ax::DrawNode* m_debugDrawNode = nullptr;

    bool m_ghostEnabled = false;
    int m_maxGhostFrames = 6;
    int m_ghostStepFrames = 2;
    int m_ghostFrameCounter = 0;
    std::array<uint8_t, 4> m_ghostColor = {128, 180, 255, 140};
    std::vector<std::unique_ptr<GhostSnapshot>> m_ghostSnapshots;
    std::vector<std::unique_ptr<GhostSnapshot>> m_retiredGhostSnapshots;

    std::vector<BindingNodeEntry> m_bindingNodes;
    std::vector<std::unique_ptr<SlotRenderBatch>> m_renderBatches;
    std::vector<CachedProgramState> m_programStates;
    mutable std::vector<float> m_scratchWorldXY;
    std::vector<EventKeyframe> m_scratchFiredEvents;
    uint32_t m_lastDrawFrame = 0;
    size_t m_frameBatchCursor = 0;
    std::string m_eventPath;

    std::array<EventCallback, 4> m_nodeCallbacks;
    std::unordered_map<int, std::array<EventCallback, 4>> m_trackCallbacks;
    CleanupCallback m_cleanupCallback;
    TrackRemovedCallback m_trackRemovedCallback;
};

}  // namespace spine21
}  // namespace inuyasha
