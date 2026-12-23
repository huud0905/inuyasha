#include "spine21/Spine21Loader.h"
#include "core/LuaCompatBindings.h"
#include "core/OtaUpdater.h"
#include "core/Spine21Binding.h"

#include "axmol.h"
#include "rapidjson/document.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>
#include <mutex>
#include <sstream>
#include <unordered_map>

namespace inuyasha {
namespace spine21 {

namespace {

constexpr float kPi = 3.14159265358979323846f;
constexpr float kDegToRad = kPi / 180.0f;
constexpr float kRadToDeg = 180.0f / kPi;

struct SkeletonCacheEntry {
    std::string skelPath;
    std::shared_ptr<SkeletonData> data;
    bool isMissing = false;
};

uint32_t floatToKeyBits(float v) noexcept {
    if (v == 0.0f) v = 0.0f;
    uint32_t bits = 0;
    static_assert(sizeof(bits) == sizeof(v), "float size mismatch");
    std::memcpy(&bits, &v, sizeof(bits));
    return bits;
}

std::string makeSkeletonCacheKey(const std::string& skelPath,
                                 const std::string& atlasPath,
                                 float scale) {
    char buf[16];
    std::snprintf(buf, sizeof(buf), "%08x", floatToKeyBits(scale));
    std::string key;
    key.reserve(skelPath.size() + atlasPath.size() + 12);
    key.append(skelPath);
    key.push_back('\x1f');
    key.append(atlasPath);
    key.push_back('\x1f');
    key.append(buf);
    return key;
}

std::mutex g_skeletonCacheMutex;
std::unordered_map<std::string, SkeletonCacheEntry> g_skeletonCache;
std::mutex g_atlasCacheMutex;
std::unordered_map<std::string, std::shared_ptr<Atlas>> g_atlasCache;

std::string trimString(const std::string& s) {
    size_t start = s.find_first_not_of(" \t\r\n");
    if (start == std::string::npos) return "";
    size_t end = s.find_last_not_of(" \t\r\n");
    return s.substr(start, end - start + 1);
}

std::string toLowerAscii(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

std::string getDirName(const std::string& path) {
    size_t slash = path.find_last_of("/\\");
    if (slash == std::string::npos) return "";
    return path.substr(0, slash + 1);
}

bool endsWithIgnoreCase(const std::string& s, const std::string& suffix) {
    if (s.size() < suffix.size()) return false;
    std::string tail = toLowerAscii(s.substr(s.size() - suffix.size()));
    return tail == toLowerAscii(suffix);
}

bool isUnlockEffectPath(const std::string& path) {
    return endsWithIgnoreCase(path, "effect_ui_dengjikaifang.skel");
}

Color4F parseHexColor(const std::string& hex) {
    Color4F c;
    if (hex.size() < 6) return c;
    auto hexByte = [&](size_t idx) -> float {
        if (idx + 2 > hex.size()) return 1.0f;
        unsigned int v = 255;
        std::stringstream ss;
        ss << std::hex << hex.substr(idx, 2);
        ss >> v;
        return static_cast<float>(v & 0xFFu) / 255.0f;
    };
    c.r = hexByte(0);
    c.g = hexByte(2);
    c.b = hexByte(4);
    c.a = (hex.size() >= 8) ? hexByte(6) : 1.0f;
    return c;
}

// Binary reader matching Spine 2.1.27 (verified against InuYasha's 504 .skel files)
class BinaryReader {
public:
    BinaryReader(const uint8_t* data, size_t size) : m_data(data), m_size(size) {}

    bool ok() const { return !m_error; }
    bool eof() const { return m_pos >= m_size; }

    uint8_t readByte() {
        if (m_pos >= m_size) {
            m_error = true;
            return 0;
        }
        return m_data[m_pos++];
    }

    int8_t readSByte() {
        return static_cast<int8_t>(readByte());
    }

    bool readBoolean() {
        return readByte() != 0;
    }

    int16_t readShort() {
        if (m_pos + 2 > m_size) {
            m_error = true;
            return 0;
        }
        uint16_t v = (static_cast<uint16_t>(m_data[m_pos]) << 8) |
                     static_cast<uint16_t>(m_data[m_pos + 1]);
        m_pos += 2;
        return static_cast<int16_t>(v);
    }

    int32_t readInt() {
        if (m_pos + 4 > m_size) {
            m_error = true;
            return 0;
        }
        uint32_t v = (static_cast<uint32_t>(m_data[m_pos]) << 24) |
                     (static_cast<uint32_t>(m_data[m_pos + 1]) << 16) |
                     (static_cast<uint32_t>(m_data[m_pos + 2]) << 8) |
                     static_cast<uint32_t>(m_data[m_pos + 3]);
        m_pos += 4;
        return static_cast<int32_t>(v);
    }

    float readFloat() {
        int32_t bits = readInt();
        float f = 0.0f;
        std::memcpy(&f, &bits, sizeof(float));
        return f;
    }

    Color4F readColor() {
        Color4F c;
        c.r = static_cast<float>(readByte()) / 255.0f;
        c.g = static_cast<float>(readByte()) / 255.0f;
        c.b = static_cast<float>(readByte()) / 255.0f;
        c.a = static_cast<float>(readByte()) / 255.0f;
        return c;
    }

    int32_t readVarInt(bool optimizePositive) {
        uint32_t b = readByte();
        uint32_t res = b & 0x7Fu;
        if ((b & 0x80u) != 0) {
            b = readByte();
            res |= (b & 0x7Fu) << 7;
            if ((b & 0x80u) != 0) {
                b = readByte();
                res |= (b & 0x7Fu) << 14;
                if ((b & 0x80u) != 0) {
                    b = readByte();
                    res |= (b & 0x7Fu) << 21;
                    if ((b & 0x80u) != 0) {
                        b = readByte();
                        res |= (b & 0x7Fu) << 28;
                    }
                }
            }
        }
        if (optimizePositive) {
            return static_cast<int32_t>(res);
        }
        return static_cast<int32_t>((res >> 1) ^ -static_cast<int32_t>(res & 1u));
    }

    // Spine 2.1 stores UTF-16 code unit count + 1 (0 = null, 1 = "")
    bool readString(std::string& out) {
        int32_t len = readVarInt(true);
        if (len <= 0) {
            out.clear();
            return false;
        }
        if (len == 1) {
            out.clear();
            return true;
        }
        int32_t remaining = len - 1;
        size_t start = m_pos;
        while (remaining > 0) {
            if (m_pos >= m_size) {
                m_error = true;
                out.clear();
                return false;
            }
            uint8_t first = m_data[m_pos++];
            int extra = 0;
            int units = 1;
            if (first < 0x80u) {
                extra = 0;
                units = 1;
            } else if (first >= 0xC2u && first <= 0xDFu) {
                extra = 1;
                units = 1;
            } else if (first >= 0xE0u && first <= 0xEFu) {
                extra = 2;
                units = 1;
            } else if (first >= 0xF0u && first <= 0xF4u) {
                extra = 3;
                units = 2;
            } else {
                m_error = true;
                out.clear();
                return false;
            }
            if (m_pos + static_cast<size_t>(extra) > m_size || units > remaining) {
                m_error = true;
                out.clear();
                return false;
            }
            m_pos += static_cast<size_t>(extra);
            remaining -= units;
        }
        out.assign(reinterpret_cast<const char*>(m_data + start), m_pos - start);
        return true;
    }

    std::string readStringOrEmpty() {
        std::string s;
        readString(s);
        return s;
    }

    void readCurve(CurveData& curves, size_t frameIndex) {
        uint8_t type = readByte();
        if (type == 1) {
            curves.setStepped(frameIndex);
        } else if (type == 2) {
            float cx1 = readFloat();
            float cy1 = readFloat();
            float cx2 = readFloat();
            float cy2 = readFloat();
            curves.setBezier(frameIndex, cx1, cy1, cx2, cy2);
        } else {
            curves.setLinear(frameIndex);
        }
    }

    void skip(size_t n) {
        if (m_pos + n > m_size) {
            m_pos = m_size;
            m_error = true;
            return;
        }
        m_pos += n;
    }

private:
    const uint8_t* m_data = nullptr;
    size_t m_size = 0;
    size_t m_pos = 0;
    bool m_error = false;
};

int binarySearchFrame(const std::vector<float>& values, float target, int step) {
    int high = static_cast<int>(values.size()) / step - 2;
    if (high <= 0) return step;
    int low = 0;
    int current = high >> 1;
    while (true) {
        if (values[static_cast<size_t>((current + 1) * step)] <= target) {
            low = current + 1;
        } else {
            high = current;
        }
        if (low == high) return (low + 1) * step;
        current = (low + high) >> 1;
    }
}

void computeRegionGeometry(AttachmentData& att, const Atlas* atlas) {
    const AtlasRegion* region = atlas ? atlas->findRegion(att.path.empty() ? att.name : att.path) : nullptr;
    if (region) {
        auto it = atlas->regionMap.find(region->name);
        if (it != atlas->regionMap.end()) {
            att.regionIndex = static_cast<int>(it->second);
        }
        if (region->rotate) {
            att.regionUVs = {
                region->u2, region->v2,
                region->u,  region->v2,
                region->u,  region->v,
                region->u2, region->v
            };
        } else {
            att.regionUVs = {
                region->u,  region->v2,
                region->u,  region->v,
                region->u2, region->v,
                region->u2, region->v2
            };
        }
    } else {
        att.regionUVs = {0.0f, 1.0f, 0.0f, 0.0f, 1.0f, 0.0f, 1.0f, 1.0f};
    }

    float regionScaleX = (region && region->originalWidth > 0)
                             ? (att.width / static_cast<float>(region->originalWidth) * att.scaleX)
                             : att.scaleX;
    float regionScaleY = (region && region->originalHeight > 0)
                             ? (att.height / static_cast<float>(region->originalHeight) * att.scaleY)
                             : att.scaleY;

    float localX = -att.width * 0.5f * att.scaleX + (region ? static_cast<float>(region->offsetX) * regionScaleX : 0.0f);
    float localY = -att.height * 0.5f * att.scaleY + (region ? static_cast<float>(region->offsetY) * regionScaleY : 0.0f);
    float localX2 = localX + (region ? static_cast<float>(region->width) * regionScaleX : att.width * att.scaleX);
    float localY2 = localY + (region ? static_cast<float>(region->height) * regionScaleY : att.height * att.scaleY);

    const float rad = att.rotation * kDegToRad;
    const float cosR = std::cos(rad);
    const float sinR = std::sin(rad);

    const float localXCos = localX * cosR + att.x;
    const float localXSin = localX * sinR;
    const float localYCos = localY * cosR + att.y;
    const float localYSin = localY * sinR;
    const float localX2Cos = localX2 * cosR + att.x;
    const float localX2Sin = localX2 * sinR;
    const float localY2Cos = localY2 * cosR + att.y;
    const float localY2Sin = localY2 * sinR;

    // 4 corners matching Spine 2.1 order: BL, UL, UR, BR
    att.regionOffset[0] = localXCos - localYSin;
    att.regionOffset[1] = localYCos + localXSin;
    att.regionOffset[2] = localXCos - localY2Sin;
    att.regionOffset[3] = localY2Cos + localXSin;
    att.regionOffset[4] = localX2Cos - localY2Sin;
    att.regionOffset[5] = localY2Cos + localX2Sin;
    att.regionOffset[6] = localX2Cos - localYSin;
    att.regionOffset[7] = localYCos + localX2Sin;
}

void computeMeshUVs(AttachmentData& att, const Atlas* atlas) {
    const AtlasRegion* region = atlas ? atlas->findRegion(att.path.empty() ? att.name : att.path) : nullptr;
    att.uvs.resize(att.regionMeshUVs.size());
    if (!region) {
        att.uvs = att.regionMeshUVs;
        return;
    }

    auto it = atlas->regionMap.find(region->name);
    if (it != atlas->regionMap.end()) {
        att.regionIndex = static_cast<int>(it->second);
    }

    const float u = region->u;
    const float v = region->v;
    const float width = region->u2 - region->u;
    const float height = region->v2 - region->v;

    if (region->rotate) {
        for (size_t i = 0; i + 1 < att.regionMeshUVs.size(); i += 2) {
            att.uvs[i] = u + att.regionMeshUVs[i + 1] * width;
            att.uvs[i + 1] = v + height - att.regionMeshUVs[i] * height;
        }
    } else {
        for (size_t i = 0; i + 1 < att.regionMeshUVs.size(); i += 2) {
            att.uvs[i] = u + att.regionMeshUVs[i] * width;
            att.uvs[i + 1] = v + att.regionMeshUVs[i + 1] * height;
        }
    }
}

void updateAnimDuration(AnimationData& anim) {
    float dur = 0.0f;
    for (const auto& t : anim.rotateTimelines) {
        if (t.frames.size() >= 2) dur = std::max(dur, t.frames[t.frames.size() - 2]);
    }
    for (const auto& t : anim.translateTimelines) {
        if (t.frames.size() >= 3) dur = std::max(dur, t.frames[t.frames.size() - 3]);
    }
    for (const auto& t : anim.scaleTimelines) {
        if (t.frames.size() >= 3) dur = std::max(dur, t.frames[t.frames.size() - 3]);
    }
    for (const auto& t : anim.flipTimelines) {
        if (t.frames.size() >= 2) dur = std::max(dur, t.frames[t.frames.size() - 2]);
    }
    for (const auto& t : anim.colorTimelines) {
        if (t.frames.size() >= 5) dur = std::max(dur, t.frames[t.frames.size() - 5]);
    }
    for (const auto& t : anim.attachmentTimelines) {
        if (!t.frames.empty()) dur = std::max(dur, t.frames.back());
    }
    for (const auto& t : anim.ikTimelines) {
        if (t.frames.size() >= 3) dur = std::max(dur, t.frames[t.frames.size() - 3]);
    }
    for (const auto& t : anim.ffdTimelines) {
        if (!t.frames.empty()) dur = std::max(dur, t.frames.back());
    }
    if (!anim.drawOrderTimeline.keyframes.empty()) {
        dur = std::max(dur, anim.drawOrderTimeline.keyframes.back().time);
    }
    if (!anim.eventTimeline.keyframes.empty()) {
        dur = std::max(dur, anim.eventTimeline.keyframes.back().time);
    }
    anim.duration = dur;
}

}  // namespace

// ============================================================================
// Global Cache Contract Symbols (declared in Source/core/Spine21Binding.h)
// ============================================================================
bool skeletonCacheInsert(const std::string& skelPath,
                         const std::string& atlasPath,
                         float scale,
                         int fileType) {
    return SkeletonLoader::cacheInsert(skelPath, atlasPath, scale, fileType);
}

void skeletonCacheDelete(const std::string& skelPath) {
    SkeletonLoader::cacheDelete(skelPath);
}

void skeletonCacheClear() {
    SkeletonLoader::cacheClear();
}

// ============================================================================
// AtlasPage & Atlas
// ============================================================================
AtlasPage::~AtlasPage() {
    AX_SAFE_RELEASE_NULL(texture);
}

AtlasPage::AtlasPage(AtlasPage&& other) noexcept
    : name(std::move(other.name)),
      texturePath(std::move(other.texturePath)),
      width(other.width),
      height(other.height),
      linearFilter(other.linearFilter),
      repeatX(other.repeatX),
      repeatY(other.repeatY),
      texture(other.texture) {
    other.texture = nullptr;
}

AtlasPage& AtlasPage::operator=(AtlasPage&& other) noexcept {
    if (this != &other) {
        AX_SAFE_RELEASE_NULL(texture);
        name = std::move(other.name);
        texturePath = std::move(other.texturePath);
        width = other.width;
        height = other.height;
        linearFilter = other.linearFilter;
        repeatX = other.repeatX;
        repeatY = other.repeatY;
        texture = other.texture;
        other.texture = nullptr;
    }
    return *this;
}

const AtlasRegion* Atlas::findRegion(const std::string& name) const {
    auto it = regionMap.find(name);
    if (it != regionMap.end() && it->second < regions.size()) {
        return &regions[it->second];
    }
    return nullptr;
}

ax::Texture2D* Atlas::getPageTexture(int pageIndex) const {
    if (pageIndex < 0 || static_cast<size_t>(pageIndex) >= pages.size()) {
        return nullptr;
    }
    return pages[static_cast<size_t>(pageIndex)].texture;
}

std::shared_ptr<Atlas> Atlas::loadFromFile(const std::string& atlasPath) {
    auto* fileUtils = ax::FileUtils::getInstance();
    if (!fileUtils || atlasPath.empty()) return nullptr;

    {
        std::lock_guard<std::mutex> lock(g_atlasCacheMutex);
        auto it = g_atlasCache.find(atlasPath);
        if (it != g_atlasCache.end()) {
            return it->second;
        }
    }

    std::string resolvedAtlasPath = atlasPath;
    std::string text = fileUtils->getStringFromFile(resolvedAtlasPath);
    if (text.empty()) {
        std::string fast = OtaUpdater::getInstance()->resolveAssetPath(atlasPath);
        if (!fast.empty() && fast != atlasPath) {
            resolvedAtlasPath = std::move(fast);
            text = fileUtils->getStringFromFile(resolvedAtlasPath);
        }
    }
    if (text.empty()) return nullptr;

    auto atlas = std::make_shared<Atlas>();
    atlas->atlasPath = resolvedAtlasPath;
    const std::string dir = getDirName(resolvedAtlasPath);

    std::istringstream iss(text);
    std::string rawLine;
    int currentPage = -1;
    int currentRegion = -1;

    auto parseTwoInts = [](const std::string& val, int& a, int& b) {
        size_t comma = val.find(',');
        if (comma == std::string::npos) return;
        a = std::atoi(trimString(val.substr(0, comma)).c_str());
        b = std::atoi(trimString(val.substr(comma + 1)).c_str());
    };

    while (std::getline(iss, rawLine)) {
        std::string line = trimString(rawLine);
        if (line.empty()) {
            currentPage = -1;
            currentRegion = -1;
            continue;
        }

        size_t colon = line.find(':');
        if (colon == std::string::npos) {
            if (currentPage < 0) {
                AtlasPage page;
                page.name = line;
                page.texturePath = dir + line;
                if (auto* director = ax::Director::getInstance()) {
                    if (auto* tc = director->getTextureCache()) {
                        page.texture = tc->addImage(page.texturePath);
                        if (!page.texture && !dir.empty()) {
                            page.texture = tc->addImage(line);
                        }
                        if (page.texture) {
                            page.texture->retain();
                            page.width = page.texture->getPixelsWide();
                            page.height = page.texture->getPixelsHigh();
                        }
                    }
                }
                currentPage = static_cast<int>(atlas->pages.size());
                atlas->pages.push_back(std::move(page));
                currentRegion = -1;
            } else {
                AtlasRegion region;
                region.name = line;
                region.pageIndex = currentPage;
                currentRegion = static_cast<int>(atlas->regions.size());
                atlas->regionMap[region.name] = static_cast<size_t>(currentRegion);
                atlas->regions.push_back(std::move(region));
            }
            continue;
        }

        std::string key = toLowerAscii(trimString(line.substr(0, colon)));
        std::string val = trimString(line.substr(colon + 1));

        if (currentRegion < 0 && currentPage >= 0) {
            auto& page = atlas->pages[static_cast<size_t>(currentPage)];
            if (key == "size") {
                int w = 0, h = 0;
                parseTwoInts(val, w, h);
                if (w > 0 && h > 0) {
                    page.width = w;
                    page.height = h;
                }
            } else if (key == "filter") {
                page.linearFilter = (toLowerAscii(val).find("linear") != std::string::npos);
            } else if (key == "repeat") {
                std::string lv = toLowerAscii(val);
                page.repeatX = (lv == "x" || lv == "xy");
                page.repeatY = (lv == "y" || lv == "xy");
            }
        } else if (currentRegion >= 0) {
            auto& reg = atlas->regions[static_cast<size_t>(currentRegion)];
            if (key == "rotate") {
                reg.rotate = (toLowerAscii(val) == "true" || val == "90");
            } else if (key == "xy") {
                parseTwoInts(val, reg.x, reg.y);
            } else if (key == "size") {
                parseTwoInts(val, reg.width, reg.height);
                if (reg.originalWidth == 0) reg.originalWidth = reg.width;
                if (reg.originalHeight == 0) reg.originalHeight = reg.height;
            } else if (key == "orig") {
                parseTwoInts(val, reg.originalWidth, reg.originalHeight);
            } else if (key == "offset") {
                parseTwoInts(val, reg.offsetX, reg.offsetY);
            } else if (key == "index") {
                reg.index = std::atoi(val.c_str());
            }
        }
    }

    // Compute normalized UVs for every region
    for (auto& reg : atlas->regions) {
        if (reg.pageIndex < 0 || static_cast<size_t>(reg.pageIndex) >= atlas->pages.size()) continue;
        const auto& page = atlas->pages[static_cast<size_t>(reg.pageIndex)];
        const float pw = static_cast<float>(page.width > 0 ? page.width : 1);
        const float ph = static_cast<float>(page.height > 0 ? page.height : 1);
        reg.u = static_cast<float>(reg.x) / pw;
        reg.v = static_cast<float>(reg.y) / ph;
        if (reg.rotate) {
            reg.u2 = static_cast<float>(reg.x + reg.height) / pw;
            reg.v2 = static_cast<float>(reg.y + reg.width) / ph;
        } else {
            reg.u2 = static_cast<float>(reg.x + reg.width) / pw;
            reg.v2 = static_cast<float>(reg.y + reg.height) / ph;
        }
    }

    {
        std::lock_guard<std::mutex> lock(g_atlasCacheMutex);
        g_atlasCache[atlasPath] = atlas;
    }
    return atlas;
}

// ============================================================================
// SkinData, CurveData, AnimationData, SkeletonData
// ============================================================================
std::shared_ptr<AttachmentData> SkinData::getAttachment(int slotIndex,
                                                        const std::string& attachmentName) const {
    if (slotIndex < 0 || static_cast<size_t>(slotIndex) >= slotAttachments.size()) {
        return nullptr;
    }
    const auto& map = slotAttachments[static_cast<size_t>(slotIndex)];
    auto it = map.find(attachmentName);
    return (it != map.end()) ? it->second : nullptr;
}

void CurveData::resize(size_t frameCount) {
    types.assign(frameCount, CurveType::Linear);
    bezierSegments.resize(frameCount);
}

void CurveData::setLinear(size_t frameIndex) {
    if (frameIndex < types.size()) types[frameIndex] = CurveType::Linear;
}

void CurveData::setStepped(size_t frameIndex) {
    if (frameIndex < types.size()) types[frameIndex] = CurveType::Stepped;
}

void CurveData::setBezier(size_t frameIndex, float cx1, float cy1, float cx2, float cy2) {
    if (frameIndex >= types.size()) return;
    types[frameIndex] = CurveType::Bezier;

    constexpr int kSegments = 10;
    constexpr float subdiv1 = 1.0f / static_cast<float>(kSegments);
    constexpr float subdiv2 = subdiv1 * subdiv1;
    constexpr float subdiv3 = subdiv2 * subdiv1;
    constexpr float pre1 = 3.0f * subdiv1;
    constexpr float pre2 = 3.0f * subdiv2;
    constexpr float pre4 = 6.0f * subdiv2;
    constexpr float pre5 = 6.0f * subdiv3;

    const float tmp1x = -cx1 * 2.0f + cx2;
    const float tmp1y = -cy1 * 2.0f + cy2;
    const float tmp2x = (cx1 - cx2) * 3.0f + 1.0f;
    const float tmp2y = (cy1 - cy2) * 3.0f + 1.0f;

    float dfx = cx1 * pre1 + tmp1x * pre2 + tmp2x * subdiv3;
    float dfy = cy1 * pre1 + tmp1y * pre2 + tmp2y * subdiv3;
    float ddfx = tmp1x * pre4 + tmp2x * pre5;
    float ddfy = tmp1y * pre4 + tmp2y * pre5;
    const float dddfx = tmp2x * pre5;
    const float dddfy = tmp2y * pre5;

    float x = dfx;
    float y = dfy;
    auto& seg = bezierSegments[frameIndex];
    for (int i = 0; i < 18; i += 2) {
        seg[static_cast<size_t>(i)] = x;
        seg[static_cast<size_t>(i + 1)] = y;
        dfx += ddfx;
        dfy += ddfy;
        ddfx += dddfx;
        ddfy += dddfy;
        x += dfx;
        y += dfy;
    }
}

float CurveData::getCurvePercent(size_t frameIndex, float percent) const {
    if (frameIndex >= types.size()) return percent;
    const CurveType type = types[frameIndex];
    if (type == CurveType::Linear) return percent;
    if (type == CurveType::Stepped) return 0.0f;

    const auto& seg = bezierSegments[frameIndex];
    float prevX = 0.0f;
    float prevY = 0.0f;
    for (size_t i = 0; i < 18; i += 2) {
        float x = seg[i];
        float y = seg[i + 1];
        if (x >= percent) {
            return prevY + (y - prevY) * ((percent - prevX) / std::max(1e-6f, x - prevX));
        }
        prevX = x;
        prevY = y;
    }
    return prevY + (1.0f - prevY) * ((percent - prevX) / std::max(1e-6f, 1.0f - prevX));
}

float AnimationData::findEventTime(const std::string& eventName, const std::string& strValue) const {
    for (const auto& ev : eventTimeline.keyframes) {
        if (ev.name == eventName) {
            if (strValue.empty() || ev.stringValue == strValue) {
                return ev.time;
            }
        }
    }
    return -1.0f;
}

std::string AnimationData::getEventString(const std::string& eventName) const {
    for (const auto& ev : eventTimeline.keyframes) {
        if (ev.name == eventName) {
            return ev.stringValue;
        }
    }
    return "";
}

void SkeletonData::buildLookupIndices() {
    boneIndexMap.clear();
    slotIndexMap.clear();
    animIndexMap.clear();
    boneIndexMap.reserve(bones.size());
    slotIndexMap.reserve(slots.size());
    animIndexMap.reserve(animations.size());
    for (size_t i = 0; i < bones.size(); ++i) {
        if (!bones[i].name.empty()) {
            boneIndexMap.emplace(bones[i].name, static_cast<int>(i));
        }
    }
    for (size_t i = 0; i < slots.size(); ++i) {
        if (!slots[i].name.empty()) {
            slotIndexMap.emplace(slots[i].name, static_cast<int>(i));
        }
    }
    for (size_t i = 0; i < animations.size(); ++i) {
        if (!animations[i].name.empty()) {
            animIndexMap.emplace(animations[i].name, static_cast<int>(i));
        }
    }
}

int SkeletonData::findBoneIndex(const std::string& boneName) const {
    if (!boneIndexMap.empty()) {
        auto it = boneIndexMap.find(boneName);
        return (it != boneIndexMap.end()) ? it->second : -1;
    }
    for (size_t i = 0; i < bones.size(); ++i) {
        if (bones[i].name == boneName) return static_cast<int>(i);
    }
    return -1;
}

int SkeletonData::findSlotIndex(const std::string& slotName) const {
    if (!slotIndexMap.empty()) {
        auto it = slotIndexMap.find(slotName);
        return (it != slotIndexMap.end()) ? it->second : -1;
    }
    for (size_t i = 0; i < slots.size(); ++i) {
        if (slots[i].name == slotName) return static_cast<int>(i);
    }
    return -1;
}

int SkeletonData::findSkinIndex(const std::string& skinName) const {
    for (size_t i = 0; i < skins.size(); ++i) {
        if (skins[i].name == skinName) return static_cast<int>(i);
    }
    return -1;
}

const AnimationData* SkeletonData::findAnimation(const std::string& animName) const {
    if (!animIndexMap.empty()) {
        auto it = animIndexMap.find(animName);
        if (it != animIndexMap.end() && it->second >= 0 &&
            static_cast<size_t>(it->second) < animations.size()) {
            return &animations[static_cast<size_t>(it->second)];
        }
        return nullptr;
    }
    for (const auto& anim : animations) {
        if (anim.name == animName) return &anim;
    }
    return nullptr;
}

std::shared_ptr<AttachmentData> SkeletonData::findAttachment(int skinIndex,
                                                             int slotIndex,
                                                             const std::string& attachmentName) const {
    if (skinIndex >= 0 && static_cast<size_t>(skinIndex) < skins.size()) {
        if (auto att = skins[static_cast<size_t>(skinIndex)].getAttachment(slotIndex, attachmentName)) {
            return att;
        }
    }
    if (defaultSkinIndex >= 0 && static_cast<size_t>(defaultSkinIndex) < skins.size() &&
        defaultSkinIndex != skinIndex) {
        return skins[static_cast<size_t>(defaultSkinIndex)].getAttachment(slotIndex, attachmentName);
    }
    return nullptr;
}

// ============================================================================
// SkeletonLoader (Binary .skel + JSON .json + Global Cache)
// ============================================================================
std::shared_ptr<SkeletonData> SkeletonLoader::loadBinary(const std::string& skelPath,
                                                         const std::string& atlasPath,
                                                         float scale) {
    auto* fileUtils = ax::FileUtils::getInstance();
    if (!fileUtils) return nullptr;

    ax::Data raw = fileUtils->getDataFromFile(skelPath);
    if (raw.isNull() || raw.getSize() <= 0) {
        std::string fast = OtaUpdater::getInstance()->resolveAssetPath(skelPath);
        if (!fast.empty() && fast != skelPath) {
            raw = fileUtils->getDataFromFile(fast);
        }
    }
    if (raw.isNull() || raw.getSize() <= 0) {
        return nullptr;
    }

    auto atlas = Atlas::loadFromFile(atlasPath);
    if (!atlas) {
        return nullptr;
    }

    auto skel = std::make_shared<SkeletonData>();
    skel->skelPath = skelPath;
    skel->atlasPath = atlasPath;
    skel->scale = scale;
    skel->atlas = atlas;

    BinaryReader r(raw.getBytes(), static_cast<size_t>(raw.getSize()));

    // Header
    skel->hash = r.readStringOrEmpty();
    skel->version = r.readStringOrEmpty();
    skel->width = r.readFloat();
    skel->height = r.readFloat();
    const bool nonessential = r.readBoolean();

    // Bones
    const int boneCount = r.readVarInt(true);
    skel->bones.reserve(static_cast<size_t>(std::max(0, boneCount)));
    for (int i = 0; i < boneCount && r.ok(); ++i) {
        BoneData b;
        b.index = i;
        b.name = r.readStringOrEmpty();
        b.parentIndex = r.readVarInt(true) - 1;
        b.x = r.readFloat() * scale;
        b.y = r.readFloat() * scale;
        b.scaleX = r.readFloat();
        b.scaleY = r.readFloat();
        b.rotation = r.readFloat();
        b.length = r.readFloat() * scale;
        b.flipX = r.readBoolean();
        b.flipY = r.readBoolean();
        b.inheritScale = r.readBoolean();
        b.inheritRotation = r.readBoolean();
        if (nonessential) r.skip(4);
        skel->bones.push_back(std::move(b));
    }

    // IK Constraints
    const int ikCount = r.readVarInt(true);
    skel->ikConstraints.reserve(static_cast<size_t>(std::max(0, ikCount)));
    for (int i = 0; i < ikCount && r.ok(); ++i) {
        IkConstraintData ik;
        ik.name = r.readStringOrEmpty();
        const int bc = r.readVarInt(true);
        ik.boneIndices.reserve(static_cast<size_t>(std::max(0, bc)));
        for (int n = 0; n < bc; ++n) {
            ik.boneIndices.push_back(r.readVarInt(true));
        }
        ik.targetBoneIndex = r.readVarInt(true);
        ik.mix = r.readFloat();
        ik.bendDirection = static_cast<int>(r.readSByte());
        skel->ikConstraints.push_back(std::move(ik));
    }

    // Slots
    const int slotCount = r.readVarInt(true);
    skel->slots.reserve(static_cast<size_t>(std::max(0, slotCount)));
    for (int i = 0; i < slotCount && r.ok(); ++i) {
        SlotData s;
        s.index = i;
        s.name = r.readStringOrEmpty();
        s.boneIndex = r.readVarInt(true);
        s.color = r.readColor();
        s.attachmentName = r.readStringOrEmpty();
        s.additiveBlending = r.readBoolean();
        skel->slots.push_back(std::move(s));
    }

    // Helper: read single attachment
    auto readAttachment = [&](const std::string& attName) -> std::shared_ptr<AttachmentData> {
        std::string name;
        if (!r.readString(name)) name = attName;
        const uint8_t type = r.readByte();
        auto att = std::make_shared<AttachmentData>();
        att->name = name;

        if (type == 0) {  // Region
            att->type = AttachmentType::Region;
            if (!r.readString(att->path)) att->path = name;
            att->x = r.readFloat() * scale;
            att->y = r.readFloat() * scale;
            att->scaleX = r.readFloat();
            att->scaleY = r.readFloat();
            att->rotation = r.readFloat();
            att->width = r.readFloat() * scale;
            att->height = r.readFloat() * scale;
            att->color = r.readColor();
            computeRegionGeometry(*att, atlas.get());
        } else if (type == 1) {  // BoundingBox
            att->type = AttachmentType::BoundingBox;
            const int vc = r.readVarInt(true);
            att->vertices.resize(static_cast<size_t>(std::max(0, vc)));
            for (int i = 0; i < vc; ++i) {
                att->vertices[static_cast<size_t>(i)] = r.readFloat() * scale;
            }
        } else if (type == 2) {  // Mesh
            att->type = AttachmentType::Mesh;
            if (!r.readString(att->path)) att->path = name;
            const int uvsCount = r.readVarInt(true);
            att->regionMeshUVs.resize(static_cast<size_t>(std::max(0, uvsCount)));
            for (int i = 0; i < uvsCount; ++i) {
                att->regionMeshUVs[static_cast<size_t>(i)] = r.readFloat();
            }
            const int triCount = r.readVarInt(true);
            att->triangles.resize(static_cast<size_t>(std::max(0, triCount)));
            for (int i = 0; i < triCount; ++i) {
                att->triangles[static_cast<size_t>(i)] = static_cast<uint16_t>(r.readShort());
            }
            const int vertCount = r.readVarInt(true);
            att->vertices.resize(static_cast<size_t>(std::max(0, vertCount)));
            for (int i = 0; i < vertCount; ++i) {
                att->vertices[static_cast<size_t>(i)] = r.readFloat() * scale;
            }
            att->color = r.readColor();
            att->hullLength = r.readVarInt(true) * 2;
            if (nonessential) {
                const int edgeCount = r.readVarInt(true);
                for (int i = 0; i < edgeCount; ++i) r.readVarInt(true);
                att->width = r.readFloat() * scale;
                att->height = r.readFloat() * scale;
            }
            att->worldVerticesLength = vertCount;
            computeMeshUVs(*att, atlas.get());
        } else if (type == 3) {  // SkinnedMesh
            att->type = AttachmentType::SkinnedMesh;
            if (!r.readString(att->path)) att->path = name;
            const int uvsCount = r.readVarInt(true);
            att->regionMeshUVs.resize(static_cast<size_t>(std::max(0, uvsCount)));
            for (int i = 0; i < uvsCount; ++i) {
                att->regionMeshUVs[static_cast<size_t>(i)] = r.readFloat();
            }
            const int triCount = r.readVarInt(true);
            att->triangles.resize(static_cast<size_t>(std::max(0, triCount)));
            for (int i = 0; i < triCount; ++i) {
                att->triangles[static_cast<size_t>(i)] = static_cast<uint16_t>(r.readShort());
            }
            const int vertCount = r.readVarInt(true);
            int i = 0;
            while (i < vertCount && r.ok()) {
                int bc = static_cast<int>(std::floor(r.readFloat()));
                att->bones.push_back(bc);
                ++i;
                int nn = i + bc * 4;
                while (i < nn && r.ok()) {
                    att->bones.push_back(static_cast<int>(std::floor(r.readFloat())));
                    att->weights.push_back(r.readFloat() * scale);
                    att->weights.push_back(r.readFloat() * scale);
                    att->weights.push_back(r.readFloat());
                    i += 4;
                }
            }
            att->color = r.readColor();
            att->hullLength = r.readVarInt(true) * 2;
            if (nonessential) {
                const int edgeCount = r.readVarInt(true);
                for (int e = 0; e < edgeCount; ++e) r.readVarInt(true);
                att->width = r.readFloat() * scale;
                att->height = r.readFloat() * scale;
            }
            att->worldVerticesLength = uvsCount;
            computeMeshUVs(*att, atlas.get());
        }
        return att;
    };

    auto readSkin = [&](const std::string& skinName) {
        SkinData skin;
        skin.name = skinName;
        skin.slotAttachments.resize(skel->slots.size());
        const int sc = r.readVarInt(true);
        for (int i = 0; i < sc && r.ok(); ++i) {
            const int slotIndex = r.readVarInt(true);
            const int count = r.readVarInt(true);
            for (int ii = 0; ii < count && r.ok(); ++ii) {
                std::string attName = r.readStringOrEmpty();
                auto att = readAttachment(attName);
                if (att && slotIndex >= 0 && static_cast<size_t>(slotIndex) < skin.slotAttachments.size()) {
                    skin.slotAttachments[static_cast<size_t>(slotIndex)][attName] = std::move(att);
                }
            }
        }
        skel->skins.push_back(std::move(skin));
    };

    // Default skin + named skins
    readSkin("default");
    skel->defaultSkinIndex = 0;
    const int otherSkins = r.readVarInt(true);
    for (int i = 0; i < otherSkins && r.ok(); ++i) {
        readSkin(r.readStringOrEmpty());
    }

    // Events
    const int eventCount = r.readVarInt(true);
    skel->events.reserve(static_cast<size_t>(std::max(0, eventCount)));
    for (int i = 0; i < eventCount && r.ok(); ++i) {
        EventData ev;
        ev.name = r.readStringOrEmpty();
        ev.intValue = r.readVarInt(false);
        ev.floatValue = r.readFloat();
        ev.stringValue = r.readStringOrEmpty();
        skel->events.push_back(std::move(ev));
    }

    // Animations
    const int animCount = r.readVarInt(true);
    skel->animations.reserve(static_cast<size_t>(std::max(0, animCount)));
    for (int a = 0; a < animCount && r.ok(); ++a) {
        AnimationData anim;
        anim.name = r.readStringOrEmpty();

        // Slot timelines (3 = Attachment, 4 = Color)
        const int stc = r.readVarInt(true);
        for (int i = 0; i < stc && r.ok(); ++i) {
            const int slotIndex = r.readVarInt(true);
            const int tc = r.readVarInt(true);
            for (int ii = 0; ii < tc && r.ok(); ++ii) {
                const uint8_t type = r.readByte();
                const int fc = r.readVarInt(true);
                if (type == 4) {  // Color
                    ColorTimeline tl;
                    tl.slotIndex = slotIndex;
                    tl.frames.reserve(static_cast<size_t>(fc) * 5);
                    tl.curves.resize(static_cast<size_t>(std::max(0, fc - 1)));
                    for (int f = 0; f < fc; ++f) {
                        tl.frames.push_back(r.readFloat());
                        Color4F c = r.readColor();
                        tl.frames.push_back(c.r);
                        tl.frames.push_back(c.g);
                        tl.frames.push_back(c.b);
                        tl.frames.push_back(c.a);
                        if (f < fc - 1) r.readCurve(tl.curves, static_cast<size_t>(f));
                    }
                    anim.colorTimelines.push_back(std::move(tl));
                } else if (type == 3) {  // Attachment
                    AttachmentTimeline tl;
                    tl.slotIndex = slotIndex;
                    tl.frames.reserve(static_cast<size_t>(fc));
                    tl.attachmentNames.reserve(static_cast<size_t>(fc));
                    for (int f = 0; f < fc; ++f) {
                        tl.frames.push_back(r.readFloat());
                        tl.attachmentNames.push_back(r.readStringOrEmpty());
                    }
                    anim.attachmentTimelines.push_back(std::move(tl));
                }
            }
        }

        // Bone timelines (0 = Scale, 1 = Rotate, 2 = Translate, 5 = FlipX, 6 = FlipY)
        const int btc = r.readVarInt(true);
        for (int i = 0; i < btc && r.ok(); ++i) {
            const int boneIndex = r.readVarInt(true);
            const int tc = r.readVarInt(true);
            for (int ii = 0; ii < tc && r.ok(); ++ii) {
                const uint8_t type = r.readByte();
                const int fc = r.readVarInt(true);
                if (type == 1) {  // Rotate
                    RotateTimeline tl;
                    tl.boneIndex = boneIndex;
                    tl.frames.reserve(static_cast<size_t>(fc) * 2);
                    tl.curves.resize(static_cast<size_t>(std::max(0, fc - 1)));
                    for (int f = 0; f < fc; ++f) {
                        tl.frames.push_back(r.readFloat());
                        tl.frames.push_back(r.readFloat());
                        if (f < fc - 1) r.readCurve(tl.curves, static_cast<size_t>(f));
                    }
                    anim.rotateTimelines.push_back(std::move(tl));
                } else if (type == 2) {  // Translate
                    TranslateTimeline tl;
                    tl.boneIndex = boneIndex;
                    tl.frames.reserve(static_cast<size_t>(fc) * 3);
                    tl.curves.resize(static_cast<size_t>(std::max(0, fc - 1)));
                    for (int f = 0; f < fc; ++f) {
                        tl.frames.push_back(r.readFloat());
                        tl.frames.push_back(r.readFloat() * scale);
                        tl.frames.push_back(r.readFloat() * scale);
                        if (f < fc - 1) r.readCurve(tl.curves, static_cast<size_t>(f));
                    }
                    anim.translateTimelines.push_back(std::move(tl));
                } else if (type == 0) {  // Scale
                    ScaleTimeline tl;
                    tl.boneIndex = boneIndex;
                    tl.frames.reserve(static_cast<size_t>(fc) * 3);
                    tl.curves.resize(static_cast<size_t>(std::max(0, fc - 1)));
                    for (int f = 0; f < fc; ++f) {
                        tl.frames.push_back(r.readFloat());
                        tl.frames.push_back(r.readFloat());
                        tl.frames.push_back(r.readFloat());
                        if (f < fc - 1) r.readCurve(tl.curves, static_cast<size_t>(f));
                    }
                    anim.scaleTimelines.push_back(std::move(tl));
                } else if (type == 5 || type == 6) {  // FlipX / FlipY
                    FlipTimeline tl;
                    tl.boneIndex = boneIndex;
                    tl.isX = (type == 5);
                    tl.frames.reserve(static_cast<size_t>(fc) * 2);
                    for (int f = 0; f < fc; ++f) {
                        tl.frames.push_back(r.readFloat());
                        tl.frames.push_back(r.readBoolean() ? 1.0f : 0.0f);
                    }
                    anim.flipTimelines.push_back(std::move(tl));
                }
            }
        }

        // IK timelines
        const int iktc = r.readVarInt(true);
        for (int i = 0; i < iktc && r.ok(); ++i) {
            IkConstraintTimeline tl;
            tl.ikConstraintIndex = r.readVarInt(true);
            const int fc = r.readVarInt(true);
            tl.frames.reserve(static_cast<size_t>(fc) * 3);
            tl.curves.resize(static_cast<size_t>(std::max(0, fc - 1)));
            for (int f = 0; f < fc; ++f) {
                tl.frames.push_back(r.readFloat());
                tl.frames.push_back(r.readFloat());
                tl.frames.push_back(static_cast<float>(r.readSByte()));
                if (f < fc - 1) r.readCurve(tl.curves, static_cast<size_t>(f));
            }
            anim.ikTimelines.push_back(std::move(tl));
        }

        // FFD timelines
        const int ffdCount = r.readVarInt(true);
        for (int i = 0; i < ffdCount && r.ok(); ++i) {
            const int skinIndex = r.readVarInt(true);
            const int sc = r.readVarInt(true);
            for (int ii = 0; ii < sc && r.ok(); ++ii) {
                const int slotIndex = r.readVarInt(true);
                const int ac = r.readVarInt(true);
                for (int iii = 0; iii < ac && r.ok(); ++iii) {
                    const std::string attName = r.readStringOrEmpty();
                    auto att = skel->findAttachment(skinIndex, slotIndex, attName);
                    const int fc = r.readVarInt(true);

                    FfdTimeline tl;
                    tl.slotIndex = slotIndex;
                    tl.skinName = (skinIndex >= 0 && static_cast<size_t>(skinIndex) < skel->skins.size())
                                      ? skel->skins[static_cast<size_t>(skinIndex)].name
                                      : "default";
                    tl.attachmentName = attName;
                    tl.frames.reserve(static_cast<size_t>(fc));
                    tl.frameVertices.resize(static_cast<size_t>(fc));
                    tl.curves.resize(static_cast<size_t>(std::max(0, fc - 1)));

                    size_t vertLen = 0;
                    bool isMesh = false;
                    if (att) {
                        if (att->type == AttachmentType::Mesh) {
                            vertLen = att->vertices.size();
                            isMesh = true;
                        } else if (att->type == AttachmentType::SkinnedMesh) {
                            vertLen = att->weights.size() / 3 * 2;
                        }
                    }

                    for (int f = 0; f < fc && r.ok(); ++f) {
                        tl.frames.push_back(r.readFloat());
                        const int end = r.readVarInt(true);
                        std::vector<float> verts(vertLen, 0.0f);
                        if (end > 0) {
                            const int start = r.readVarInt(true);
                            const size_t needed = static_cast<size_t>(start + end);
                            if (verts.size() < needed) verts.resize(needed, 0.0f);
                            for (int v = 0; v < end; ++v) {
                                verts[static_cast<size_t>(start + v)] = r.readFloat() * scale;
                            }
                        }
                        if (isMesh && att) {
                            for (size_t v = 0; v < att->vertices.size() && v < verts.size(); ++v) {
                                verts[v] += att->vertices[v];
                            }
                        }
                        tl.frameVertices[static_cast<size_t>(f)] = std::move(verts);
                        if (f < fc - 1) r.readCurve(tl.curves, static_cast<size_t>(f));
                    }
                    anim.ffdTimelines.push_back(std::move(tl));
                }
            }
        }

        // DrawOrder timelines (offsets come BEFORE time in Spine 2.1.27 binary!)
        const int dotc = r.readVarInt(true);
        const int totalSlots = static_cast<int>(skel->slots.size());
        anim.drawOrderTimeline.keyframes.reserve(static_cast<size_t>(std::max(0, dotc)));
        for (int i = 0; i < dotc && r.ok(); ++i) {
            const int oc = r.readVarInt(true);
            std::vector<std::pair<int, int>> offsets;
            offsets.reserve(static_cast<size_t>(std::max(0, oc)));
            for (int ii = 0; ii < oc; ++ii) {
                int doSlotIdx = r.readVarInt(true);
                int doOff = r.readVarInt(true);
                if (doSlotIdx >= 0 && doSlotIdx < totalSlots) {
                    int target = doSlotIdx + doOff;
                    if (target >= 0 && target < totalSlots) {
                        offsets.emplace_back(doSlotIdx, doOff);
                    }
                }
            }
            const float doTime = r.readFloat();

            DrawOrderKeyframe kf;
            kf.time = doTime;
            if (!offsets.empty() && totalSlots > 0) {
                std::sort(offsets.begin(), offsets.end(),
                          [](const auto& a, const auto& b) { return a.first < b.first; });
                kf.drawOrder.assign(static_cast<size_t>(totalSlots), -1);
                std::vector<int> unchanged;
                unchanged.reserve(static_cast<size_t>(totalSlots));
                int origIdx = 0;
                for (const auto& [slotIdx, off] : offsets) {
                    while (origIdx < slotIdx) {
                        unchanged.push_back(origIdx++);
                    }
                    kf.drawOrder[static_cast<size_t>(slotIdx + off)] = slotIdx;
                    origIdx = slotIdx + 1;
                }
                while (origIdx < totalSlots) {
                    unchanged.push_back(origIdx++);
                }
                int uPos = static_cast<int>(unchanged.size()) - 1;
                for (int s = totalSlots - 1; s >= 0 && uPos >= 0; --s) {
                    if (kf.drawOrder[static_cast<size_t>(s)] == -1) {
                        kf.drawOrder[static_cast<size_t>(s)] = unchanged[static_cast<size_t>(uPos--)];
                    }
                }
            }
            anim.drawOrderTimeline.keyframes.push_back(std::move(kf));
        }

        // Event timelines
        const int etc = r.readVarInt(true);
        anim.eventTimeline.keyframes.reserve(static_cast<size_t>(std::max(0, etc)));
        for (int i = 0; i < etc && r.ok(); ++i) {
            EventKeyframe kf;
            kf.time = r.readFloat();
            kf.eventIndex = r.readVarInt(true);
            kf.intValue = r.readVarInt(false);
            kf.floatValue = r.readFloat();
            const bool hasStr = r.readBoolean();
            if (hasStr) {
                kf.stringValue = r.readStringOrEmpty();
            } else if (kf.eventIndex >= 0 && static_cast<size_t>(kf.eventIndex) < skel->events.size()) {
                kf.stringValue = skel->events[static_cast<size_t>(kf.eventIndex)].stringValue;
            }
            if (kf.eventIndex >= 0 && static_cast<size_t>(kf.eventIndex) < skel->events.size()) {
                kf.name = skel->events[static_cast<size_t>(kf.eventIndex)].name;
            }
            anim.eventTimeline.keyframes.push_back(std::move(kf));
        }

        updateAnimDuration(anim);
        skel->animations.push_back(std::move(anim));
    }

    if (!r.ok()) return nullptr;
    skel->buildLookupIndices();
    return skel;
}

std::shared_ptr<SkeletonData> SkeletonLoader::loadJson(const std::string& jsonPath,
                                                       const std::string& atlasPath,
                                                       float scale) {
    auto* fileUtils = ax::FileUtils::getInstance();
    if (!fileUtils) return nullptr;

    std::string content = fileUtils->getStringFromFile(jsonPath);
    if (content.empty()) {
        std::string fast = OtaUpdater::getInstance()->resolveAssetPath(jsonPath);
        if (!fast.empty() && fast != jsonPath) {
            content = fileUtils->getStringFromFile(fast);
        }
    }
    if (content.empty()) return nullptr;

    rapidjson::Document doc;
    if (doc.Parse(content.c_str(), content.size()).HasParseError() || !doc.IsObject()) {
        return nullptr;
    }

    auto atlas = Atlas::loadFromFile(atlasPath);
    if (!atlas) return nullptr;

    auto skel = std::make_shared<SkeletonData>();
    skel->skelPath = jsonPath;
    skel->atlasPath = atlasPath;
    skel->scale = scale;
    skel->atlas = atlas;

    auto getFloat = [](const rapidjson::Value& obj, const char* key, float def) -> float {
        return (obj.HasMember(key) && obj[key].IsNumber()) ? obj[key].GetFloat() : def;
    };
    auto getBool = [](const rapidjson::Value& obj, const char* key, bool def) -> bool {
        if (!obj.HasMember(key)) return def;
        if (obj[key].IsBool()) return obj[key].GetBool();
        if (obj[key].IsString()) return std::strcmp(obj[key].GetString(), "true") == 0;
        if (obj[key].IsInt()) return obj[key].GetInt() != 0;
        return def;
    };
    auto getStr = [](const rapidjson::Value& obj, const char* key, const char* def = "") -> std::string {
        return (obj.HasMember(key) && obj[key].IsString()) ? obj[key].GetString() : def;
    };

    if (doc.HasMember("skeleton") && doc["skeleton"].IsObject()) {
        const auto& s = doc["skeleton"];
        skel->hash = getStr(s, "hash");
        skel->version = getStr(s, "spine");
        skel->width = getFloat(s, "width", 0.0f);
        skel->height = getFloat(s, "height", 0.0f);
    }

    if (doc.HasMember("bones") && doc["bones"].IsArray()) {
        for (rapidjson::SizeType i = 0; i < doc["bones"].Size(); ++i) {
            const auto& bj = doc["bones"][i];
            BoneData b;
            b.index = static_cast<int>(i);
            b.name = getStr(bj, "name");
            std::string parentName = getStr(bj, "parent");
            if (!parentName.empty()) b.parentIndex = skel->findBoneIndex(parentName);
            b.length = getFloat(bj, "length", 0.0f) * scale;
            b.x = getFloat(bj, "x", 0.0f) * scale;
            b.y = getFloat(bj, "y", 0.0f) * scale;
            b.rotation = getFloat(bj, "rotation", 0.0f);
            b.scaleX = getFloat(bj, "scaleX", 1.0f);
            b.scaleY = getFloat(bj, "scaleY", 1.0f);
            b.flipX = getBool(bj, "flipX", false);
            b.flipY = getBool(bj, "flipY", false);
            b.inheritScale = getBool(bj, "inheritScale", true);
            b.inheritRotation = getBool(bj, "inheritRotation", true);
            skel->bones.push_back(std::move(b));
        }
    }

    if (doc.HasMember("slots") && doc["slots"].IsArray()) {
        for (rapidjson::SizeType i = 0; i < doc["slots"].Size(); ++i) {
            const auto& sj = doc["slots"][i];
            SlotData s;
            s.index = static_cast<int>(i);
            s.name = getStr(sj, "name");
            s.boneIndex = skel->findBoneIndex(getStr(sj, "bone"));
            if (sj.HasMember("color") && sj["color"].IsString()) {
                s.color = parseHexColor(sj["color"].GetString());
            }
            s.attachmentName = getStr(sj, "attachment");
            s.additiveBlending = getBool(sj, "additive", false) ||
                                 (toLowerAscii(getStr(sj, "blend")) == "additive");
            skel->slots.push_back(std::move(s));
        }
    }

    if (doc.HasMember("skins") && doc["skins"].IsObject()) {
        for (auto skinIt = doc["skins"].MemberBegin(); skinIt != doc["skins"].MemberEnd(); ++skinIt) {
            if (!skinIt->value.IsObject()) continue;
            SkinData skin;
            skin.name = skinIt->name.GetString();
            skin.slotAttachments.resize(skel->slots.size());
            if (skin.name == "default") {
                skel->defaultSkinIndex = static_cast<int>(skel->skins.size());
            }
            for (auto slotIt = skinIt->value.MemberBegin(); slotIt != skinIt->value.MemberEnd(); ++slotIt) {
                int slotIdx = skel->findSlotIndex(slotIt->name.GetString());
                if (slotIdx < 0 || !slotIt->value.IsObject()) continue;
                for (auto attIt = slotIt->value.MemberBegin(); attIt != slotIt->value.MemberEnd(); ++attIt) {
                    if (!attIt->value.IsObject()) continue;
                    const auto& aj = attIt->value;
                    auto att = std::make_shared<AttachmentData>();
                    att->name = getStr(aj, "name", attIt->name.GetString());
                    att->path = getStr(aj, "path", att->name.c_str());
                    std::string typeStr = toLowerAscii(getStr(aj, "type", "region"));
                    if (aj.HasMember("color") && aj["color"].IsString()) {
                        att->color = parseHexColor(aj["color"].GetString());
                    }
                    if (typeStr == "region") {
                        att->type = AttachmentType::Region;
                        att->x = getFloat(aj, "x", 0.0f) * scale;
                        att->y = getFloat(aj, "y", 0.0f) * scale;
                        att->scaleX = getFloat(aj, "scaleX", 1.0f);
                        att->scaleY = getFloat(aj, "scaleY", 1.0f);
                        att->rotation = getFloat(aj, "rotation", 0.0f);
                        att->width = getFloat(aj, "width", 32.0f) * scale;
                        att->height = getFloat(aj, "height", 32.0f) * scale;
                        computeRegionGeometry(*att, atlas.get());
                    } else if (typeStr == "mesh" && aj.HasMember("uvs") && aj.HasMember("triangles") &&
                               aj.HasMember("vertices")) {
                        att->type = AttachmentType::Mesh;
                        for (auto& v : aj["uvs"].GetArray()) att->regionMeshUVs.push_back(v.GetFloat());
                        for (auto& v : aj["triangles"].GetArray()) {
                            att->triangles.push_back(static_cast<uint16_t>(v.GetInt()));
                        }
                        for (auto& v : aj["vertices"].GetArray()) att->vertices.push_back(v.GetFloat() * scale);
                        att->worldVerticesLength = static_cast<int>(att->vertices.size());
                        computeMeshUVs(*att, atlas.get());
                    }
                    skin.slotAttachments[static_cast<size_t>(slotIdx)][attIt->name.GetString()] = std::move(att);
                }
            }
            skel->skins.push_back(std::move(skin));
        }
    }

    if (doc.HasMember("events") && doc["events"].IsObject()) {
        for (auto it = doc["events"].MemberBegin(); it != doc["events"].MemberEnd(); ++it) {
            EventData ev;
            ev.name = it->name.GetString();
            if (it->value.IsObject()) {
                if (it->value.HasMember("int") && it->value["int"].IsInt()) ev.intValue = it->value["int"].GetInt();
                ev.floatValue = getFloat(it->value, "float", 0.0f);
                ev.stringValue = getStr(it->value, "string");
            }
            skel->events.push_back(std::move(ev));
        }
    }

    if (doc.HasMember("animations") && doc["animations"].IsObject()) {
        for (auto aIt = doc["animations"].MemberBegin(); aIt != doc["animations"].MemberEnd(); ++aIt) {
            if (!aIt->value.IsObject()) continue;
            const auto& aj = aIt->value;
            AnimationData anim;
            anim.name = aIt->name.GetString();

            auto readJsonCurve = [](const rapidjson::Value& kf, CurveData& curves, size_t idx) {
                if (!kf.HasMember("curve")) {
                    curves.setLinear(idx);
                } else if (kf["curve"].IsString() && std::strcmp(kf["curve"].GetString(), "stepped") == 0) {
                    curves.setStepped(idx);
                } else if (kf["curve"].IsArray() && kf["curve"].Size() >= 4) {
                    curves.setBezier(idx, kf["curve"][0].GetFloat(), kf["curve"][1].GetFloat(),
                                     kf["curve"][2].GetFloat(), kf["curve"][3].GetFloat());
                }
            };

            if (aj.HasMember("bones") && aj["bones"].IsObject()) {
                for (auto bIt = aj["bones"].MemberBegin(); bIt != aj["bones"].MemberEnd(); ++bIt) {
                    int boneIdx = skel->findBoneIndex(bIt->name.GetString());
                    if (boneIdx < 0 || !bIt->value.IsObject()) continue;
                    const auto& bt = bIt->value;
                    if (bt.HasMember("rotate") && bt["rotate"].IsArray()) {
                        const auto& arr = bt["rotate"];
                        RotateTimeline tl;
                        tl.boneIndex = boneIdx;
                        tl.curves.resize(arr.Size() > 0 ? arr.Size() - 1 : 0);
                        for (rapidjson::SizeType f = 0; f < arr.Size(); ++f) {
                            tl.frames.push_back(getFloat(arr[f], "time", 0.0f));
                            tl.frames.push_back(getFloat(arr[f], "angle", 0.0f));
                            if (f + 1 < arr.Size()) readJsonCurve(arr[f], tl.curves, f);
                        }
                        anim.rotateTimelines.push_back(std::move(tl));
                    }
                    if (bt.HasMember("translate") && bt["translate"].IsArray()) {
                        const auto& arr = bt["translate"];
                        TranslateTimeline tl;
                        tl.boneIndex = boneIdx;
                        tl.curves.resize(arr.Size() > 0 ? arr.Size() - 1 : 0);
                        for (rapidjson::SizeType f = 0; f < arr.Size(); ++f) {
                            tl.frames.push_back(getFloat(arr[f], "time", 0.0f));
                            tl.frames.push_back(getFloat(arr[f], "x", 0.0f) * scale);
                            tl.frames.push_back(getFloat(arr[f], "y", 0.0f) * scale);
                            if (f + 1 < arr.Size()) readJsonCurve(arr[f], tl.curves, f);
                        }
                        anim.translateTimelines.push_back(std::move(tl));
                    }
                    if (bt.HasMember("scale") && bt["scale"].IsArray()) {
                        const auto& arr = bt["scale"];
                        ScaleTimeline tl;
                        tl.boneIndex = boneIdx;
                        tl.curves.resize(arr.Size() > 0 ? arr.Size() - 1 : 0);
                        for (rapidjson::SizeType f = 0; f < arr.Size(); ++f) {
                            tl.frames.push_back(getFloat(arr[f], "time", 0.0f));
                            tl.frames.push_back(getFloat(arr[f], "x", 1.0f));
                            tl.frames.push_back(getFloat(arr[f], "y", 1.0f));
                            if (f + 1 < arr.Size()) readJsonCurve(arr[f], tl.curves, f);
                        }
                        anim.scaleTimelines.push_back(std::move(tl));
                    }
                }
            }

            if (aj.HasMember("slots") && aj["slots"].IsObject()) {
                for (auto sIt = aj["slots"].MemberBegin(); sIt != aj["slots"].MemberEnd(); ++sIt) {
                    int slotIdx = skel->findSlotIndex(sIt->name.GetString());
                    if (slotIdx < 0 || !sIt->value.IsObject()) continue;
                    const auto& st = sIt->value;
                    if (st.HasMember("attachment") && st["attachment"].IsArray()) {
                        AttachmentTimeline tl;
                        tl.slotIndex = slotIdx;
                        for (const auto& kf : st["attachment"].GetArray()) {
                            tl.frames.push_back(getFloat(kf, "time", 0.0f));
                            tl.attachmentNames.push_back(getStr(kf, "name"));
                        }
                        anim.attachmentTimelines.push_back(std::move(tl));
                    }
                    if (st.HasMember("color") && st["color"].IsArray()) {
                        const auto& arr = st["color"];
                        ColorTimeline tl;
                        tl.slotIndex = slotIdx;
                        tl.curves.resize(arr.Size() > 0 ? arr.Size() - 1 : 0);
                        for (rapidjson::SizeType f = 0; f < arr.Size(); ++f) {
                            tl.frames.push_back(getFloat(arr[f], "time", 0.0f));
                            Color4F c = parseHexColor(getStr(arr[f], "color", "ffffffff"));
                            tl.frames.push_back(c.r);
                            tl.frames.push_back(c.g);
                            tl.frames.push_back(c.b);
                            tl.frames.push_back(c.a);
                            if (f + 1 < arr.Size()) readJsonCurve(arr[f], tl.curves, f);
                        }
                        anim.colorTimelines.push_back(std::move(tl));
                    }
                }
            }

            if (aj.HasMember("events") && aj["events"].IsArray()) {
                for (const auto& ej : aj["events"].GetArray()) {
                    EventKeyframe kf;
                    kf.time = getFloat(ej, "time", 0.0f);
                    kf.name = getStr(ej, "name");
                    if (ej.HasMember("int") && ej["int"].IsInt()) kf.intValue = ej["int"].GetInt();
                    kf.floatValue = getFloat(ej, "float", 0.0f);
                    kf.stringValue = getStr(ej, "string");
                    anim.eventTimeline.keyframes.push_back(std::move(kf));
                }
            }

            updateAnimDuration(anim);
            skel->animations.push_back(std::move(anim));
        }
    }

    skel->buildLookupIndices();
    return skel;
}

std::shared_ptr<SkeletonData> SkeletonLoader::loadAuto(const std::string& skelPath,
                                                       const std::string& atlasPath,
                                                       float scale,
                                                       int fileType) {
    const std::string cacheKey = makeSkeletonCacheKey(skelPath, atlasPath, scale);
    {
        std::lock_guard<std::mutex> lock(g_skeletonCacheMutex);
        auto it = g_skeletonCache.find(cacheKey);
        if (it != g_skeletonCache.end()) {
            return it->second.isMissing ? nullptr : it->second.data;
        }
    }

    const bool isJson =
        (fileType == static_cast<int>(SkeletonFileType::Json) ||
         fileType == static_cast<int>(SkeletonFileType::JsonAsync) ||
         endsWithIgnoreCase(skelPath, ".json"));

    auto data = isJson ? loadJson(skelPath, atlasPath, scale)
                       : loadBinary(skelPath, atlasPath, scale);
    if (!data && !isJson) {
        data = loadJson(skelPath, atlasPath, scale);
    }

    {
        std::lock_guard<std::mutex> lock(g_skeletonCacheMutex);
        SkeletonCacheEntry entry;
        entry.skelPath = skelPath;
        entry.data = data;
        entry.isMissing = (data == nullptr);
        g_skeletonCache[cacheKey] = std::move(entry);
    }
    return data;
}

std::shared_ptr<SkeletonData> SkeletonLoader::getCached(const std::string& skelPath) {
    std::lock_guard<std::mutex> lock(g_skeletonCacheMutex);
    for (const auto& [_, entry] : g_skeletonCache) {
        if (entry.skelPath == skelPath && !entry.isMissing && entry.data && entry.data->scale == 1.0f) {
            return entry.data;
        }
    }
    for (const auto& [_, entry] : g_skeletonCache) {
        if (entry.skelPath == skelPath && !entry.isMissing) {
            return entry.data;
        }
    }
    return nullptr;
}

bool SkeletonLoader::cacheInsert(const std::string& skelPath,
                                 const std::string& atlasPath,
                                 float scale,
                                 int fileType) {
    return loadAuto(skelPath, atlasPath, scale, fileType) != nullptr;
}

void SkeletonLoader::cacheDelete(const std::string& skelPath) {
    std::lock_guard<std::mutex> lock(g_skeletonCacheMutex);
    for (auto it = g_skeletonCache.begin(); it != g_skeletonCache.end();) {
        if (it->second.skelPath == skelPath) {
            it = g_skeletonCache.erase(it);
        } else {
            ++it;
        }
    }
}

void SkeletonLoader::cacheClear() {
    {
        std::lock_guard<std::mutex> lock(g_skeletonCacheMutex);
        g_skeletonCache.clear();
    }
    {
        std::lock_guard<std::mutex> lock(g_atlasCacheMutex);
        g_atlasCache.clear();
    }
}

// ============================================================================
// Runtime Bone & Slot
// ============================================================================
void Bone::setToSetupPose() {
    if (!data) return;
    x = data->x;
    y = data->y;
    rotation = data->rotation;
    scaleX = data->scaleX;
    scaleY = data->scaleY;
    flipX = data->flipX;
    flipY = data->flipY;
}

Slot::~Slot() {
    AX_SAFE_RELEASE_NULL(overrideTexture);
}

Slot::Slot(Slot&& other) noexcept
    : data(other.data),
      boneIndex(other.boneIndex),
      color(other.color),
      attachment(std::move(other.attachment)),
      attachmentVertices(std::move(other.attachmentVertices)),
      overrideTexture(other.overrideTexture) {
    other.overrideTexture = nullptr;
}

Slot& Slot::operator=(Slot&& other) noexcept {
    if (this != &other) {
        AX_SAFE_RELEASE_NULL(overrideTexture);
        data = other.data;
        boneIndex = other.boneIndex;
        color = other.color;
        attachment = std::move(other.attachment);
        attachmentVertices = std::move(other.attachmentVertices);
        overrideTexture = other.overrideTexture;
        other.overrideTexture = nullptr;
    }
    return *this;
}

void Slot::setOverrideTexture(ax::Texture2D* tex) {
    if (overrideTexture == tex) return;
    AX_SAFE_RETAIN(tex);
    AX_SAFE_RELEASE_NULL(overrideTexture);
    overrideTexture = tex;
}

void Slot::setToSetupPose(const SkeletonData& skelData, int skinIndex) {
    if (!data) return;
    color = data->color;
    attachmentVertices.clear();
    if (!data->attachmentName.empty()) {
        attachment = skelData.findAttachment(skinIndex, data->index, data->attachmentName);
    } else {
        attachment.reset();
    }
}

// ============================================================================
// Spine21Node Implementation
// ============================================================================
Spine21Node* Spine21Node::create(const std::string& skelFile,
                                 const std::string& atlasFile,
                                 float scale,
                                 int fileType) {
    auto data = SkeletonLoader::loadAuto(skelFile, atlasFile, scale, fileType);
    if (!data) {
        // Return an empty safe node so Lua callers don't crash on missing optional VFX
        auto* node = new (std::nothrow) Spine21Node();
        if (node && node->init()) {
            node->autorelease();
            return node;
        }
        AX_SAFE_DELETE(node);
        return nullptr;
    }
    return createWithData(std::move(data));
}

Spine21Node* Spine21Node::createWithData(std::shared_ptr<SkeletonData> data) {
    auto* node = new (std::nothrow) Spine21Node();
    if (node && node->initWithData(std::move(data))) {
        node->autorelease();
        return node;
    }
    AX_SAFE_DELETE(node);
    return nullptr;
}

Spine21Node::Spine21Node() = default;

Spine21Node::~Spine21Node() {
    if (m_cleanupCallback) {
        auto cb = std::move(m_cleanupCallback);
        cb(this);
    }
    m_trackRemovedCallback = nullptr;
    m_bindingNodes.clear();
    m_tracks.clear();
    m_trackCallbacks.clear();
    m_renderBatches.clear();
    m_ghostSnapshots.clear();
    m_retiredGhostSnapshots.clear();
    for (auto& entry : m_programStates) {
        AX_SAFE_RELEASE(entry.ps);
        AX_SAFE_RELEASE(entry.texture);
    }
    m_programStates.clear();
}

Spine21Node::ProgramStateType* Spine21Node::getOrCreateBatchProgramState(
    ax::Texture2D* texture,
    const ax::Mat4& projMat) {
    if (!texture || !texture->getBackendTexture()) return nullptr;

    CachedProgramState* found = nullptr;
    CachedProgramState* reusableFromPrevFrame = nullptr;
    for (auto& entry : m_programStates) {
        if (entry.texture == texture) {
            if (!entry.hasProj || std::memcmp(entry.lastProjMat.m, projMat.m, sizeof(projMat.m)) == 0) {
                found = &entry;
                break;
            }
            if (!reusableFromPrevFrame && entry.lastUsedFrame != m_lastDrawFrame) {
                reusableFromPrevFrame = &entry;
            }
        }
    }
    if (!found && reusableFromPrevFrame) {
        found = reusableFromPrevFrame;
    }

    if (!found) {
        auto* pm = ax::ProgramManager::getInstance();
        if (!pm) return nullptr;
#if __has_include("rhi/ProgramState.h") || __has_include("axmol/rhi/ProgramState.h")
        auto* program = pm->getBuiltinProgram(ax::rhi::ProgramType::POSITION_TEXTURE_COLOR);
#else
        auto* program = pm->getBuiltinProgram(ax::backend::ProgramType::POSITION_TEXTURE_COLOR);
#endif
        if (!program) return nullptr;
        auto* ps = new ProgramStateType(program);
#if __has_include("rhi/ProgramState.h") || __has_include("axmol/rhi/ProgramState.h")
        ps->validateSharedVertexLayout(ax::rhi::VertexLayoutKind::Sprite);
        auto mvpLoc = ps->getUniformLocation(ax::rhi::Uniform::MVP_MATRIX);
#else
        ps->validateSharedVertexLayout(ax::backend::VertexLayoutType::Sprite);
        auto mvpLoc = ps->getUniformLocation(ax::backend::Uniform::MVP_MATRIX);
#endif
        ps->setTexture(texture->getBackendTexture());
        AX_SAFE_RETAIN(texture);

        CachedProgramState entry;
        entry.ps = ps;
        entry.texture = texture;
        entry.mvpLoc = mvpLoc;
        entry.lastUsedFrame = m_lastDrawFrame;
        m_programStates.push_back(entry);
        found = &m_programStates.back();
    }

    found->lastUsedFrame = m_lastDrawFrame;
    if (found->mvpLoc &&
        (!found->hasProj || std::memcmp(found->lastProjMat.m, projMat.m, sizeof(projMat.m)) != 0)) {
        found->ps->setUniform(found->mvpLoc, projMat.m, sizeof(projMat.m));
        found->lastProjMat = projMat;
        found->hasProj = true;
    }
    return found->ps;
}

bool Spine21Node::initWithData(std::shared_ptr<SkeletonData> data) {
    if (!ax::Node::init()) return false;
    m_data = std::move(data);
    if (!m_data) return true;

    m_skinIndex = m_data->defaultSkinIndex;

    m_bones.resize(m_data->bones.size());
    for (size_t i = 0; i < m_data->bones.size(); ++i) {
        m_bones[i].data = &m_data->bones[i];
        m_bones[i].parentIndex = m_data->bones[i].parentIndex;
        m_bones[i].setToSetupPose();
    }

    m_slots.resize(m_data->slots.size());
    m_drawOrder.resize(m_data->slots.size());
    for (size_t i = 0; i < m_data->slots.size(); ++i) {
        m_slots[i].data = &m_data->slots[i];
        m_slots[i].boneIndex = m_data->slots[i].boneIndex;
        m_slots[i].setToSetupPose(*m_data, m_skinIndex);
        m_drawOrder[i] = static_cast<int>(i);
    }

    updateWorldTransform();
    scheduleUpdate();
    return true;
}

void Spine21Node::update(float dt) {
    ax::Node::update(dt);
    if (!m_data || m_paused) return;
    if (!std::isfinite(dt) || dt < 0.0f) return;

    // Clamp huge dt spikes after laptop sleep / minimize so animations never trigger event storms.
    const float clampedDt = std::min(dt, 0.25f);
    const float safeTimeScale = (std::isfinite(m_timeScale) && m_timeScale >= 0.0f) ? m_timeScale : 1.0f;

    // Keep self alive across Lua event/complete/end callbacks that may remove this node or its parent.
    this->retain();
    const float scaledDt = clampedDt * safeTimeScale;
    updateAnimationState(scaledDt);
    if (this->getReferenceCount() > 1 && m_data) {
        updateWorldTransform();
        updateBindingNodes();
    }
    this->release();
}

void Spine21Node::updateAnimationState(float dt) {
    if (!m_data || m_tracks.empty()) return;

    // Reset draw order to setup pose before applying track animations
    for (size_t i = 0; i < m_drawOrder.size(); ++i) {
        m_drawOrder[i] = static_cast<int>(i);
    }

    for (size_t t = 0; t < m_tracks.size(); ++t) {
        if (this->getReferenceCount() <= 1 || !m_data) break;
        if (!m_tracks[t]) continue;

        TrackEntry* current = m_tracks[t].get();
        if (current->next) {
            if (current->next->delay > 0.0f) {
                current->next->delay -= dt;
            }
            if (current->next->delay <= 0.0f) {
                // Transition safely: move entries out before invoking Lua End/Start callbacks
                // so re-entrant setAnimation/clearTrack/clearTracks never invalidates references.
                auto oldEntry = std::move(m_tracks[t]);
                auto nextEntry = std::move(oldEntry->next);
                const int oldEntryId = oldEntry->entryId;
                const float mixDur = getMixDuration(oldEntry->animationName, nextEntry->animationName);
                nextEntry->mixDuration = mixDur;
                nextEntry->mixTime = 0.0f;
                if (mixDur > 0.0f) {
                    nextEntry->previous = std::move(oldEntry);
                }

                TrackEntry* nextRaw = nextEntry.get();
                m_tracks[t] = std::move(nextEntry);

                SpineEventPayload endEv;
                endEv.type = SpineEventType::End;
                const TrackEntry& endedRef = (mixDur > 0.0f && nextRaw->previous) ? *nextRaw->previous : *oldEntry;
                endEv.trackIndex = endedRef.trackIndex;
                endEv.animationName = endedRef.animationName;
                endEv.loopCount = endedRef.loopCount;
                emitEvent(endedRef, endEv);
                releaseTrackCallbacks(oldEntryId);

                if (this->getReferenceCount() <= 1 || !m_data ||
                    t >= m_tracks.size() || m_tracks[t].get() != nextRaw) {
                    continue;
                }

                SpineEventPayload startEv;
                startEv.type = SpineEventType::Start;
                startEv.trackIndex = nextRaw->trackIndex;
                startEv.animationName = nextRaw->animationName;
                emitEvent(*nextRaw, startEv);

                if (this->getReferenceCount() <= 1 || !m_data ||
                    t >= m_tracks.size() || m_tracks[t].get() != nextRaw) {
                    continue;
                }
                current = nextRaw;
            }
        }

        const float entryDt = dt * current->timeScale;
        current->lastTime = current->time;
        current->time += entryDt;

        if (current->previous) {
            current->previous->lastTime = current->previous->time;
            current->previous->time += entryDt;
            current->mixTime += entryDt;
            if (current->mixTime >= current->mixDuration) {
                current->previous.reset();
            }
        }

        // Apply cross-fade previous animation first
        if (current->previous && current->previous->animation) {
            applyAnimation(*current->previous->animation,
                           current->previous->lastTime,
                           current->previous->time,
                           current->previous->loop,
                           1.0f,
                           nullptr);
        }

        float alpha = current->mix;
        if (current->previous && current->mixDuration > 0.0f) {
            alpha *= std::clamp(current->mixTime / current->mixDuration, 0.0f, 1.0f);
        }

        if (current->animation) {
            m_scratchFiredEvents.clear();
            applyAnimation(*current->animation,
                           current->lastTime,
                           current->time,
                           current->loop,
                           alpha,
                           &m_scratchFiredEvents);

            // Snapshot fired events into a local vector so re-entrant callbacks cannot invalidate m_scratchFiredEvents
            std::vector<EventKeyframe> localEvents;
            if (!m_scratchFiredEvents.empty()) {
                localEvents.swap(m_scratchFiredEvents);
            }

            for (const auto& ev : localEvents) {
                SpineEventPayload payload;
                payload.type = SpineEventType::Event;
                payload.trackIndex = current->trackIndex;
                payload.animationName = current->animationName;
                payload.loopCount = current->loopCount;
                payload.eventName = ev.name;
                payload.intValue = ev.intValue;
                payload.floatValue = ev.floatValue;
                payload.stringValue = ev.stringValue;
                emitEvent(*current, payload);
                if (this->getReferenceCount() <= 1 || !m_data ||
                    t >= m_tracks.size() || m_tracks[t].get() != current) {
                    break;
                }
            }
            if (this->getReferenceCount() <= 1 || !m_data ||
                t >= m_tracks.size() || m_tracks[t].get() != current) {
                continue;
            }

            if (current->endTime > 0.0f) {
                if (current->loop) {
                    int newCount = static_cast<int>(std::floor(current->time / current->endTime));
                    if (newCount > current->loopCount) {
                        current->loopCount = newCount;
                        SpineEventPayload comp;
                        comp.type = SpineEventType::Complete;
                        comp.trackIndex = current->trackIndex;
                        comp.animationName = current->animationName;
                        comp.loopCount = current->loopCount;
                        emitEvent(*current, comp);
                    }
                } else if (current->lastTime < current->endTime && current->time >= current->endTime) {
                    current->loopCount = 1;
                    SpineEventPayload comp;
                    comp.type = SpineEventType::Complete;
                    comp.trackIndex = current->trackIndex;
                    comp.animationName = current->animationName;
                    comp.loopCount = 1;
                    emitEvent(*current, comp);
                }
            }
        }
    }
}

void Spine21Node::applyAnimation(const AnimationData& anim,
                                 float lastTime,
                                 float time,
                                 bool loop,
                                 float alpha,
                                 std::vector<EventKeyframe>* outEvents) {
    float evalTime = time;
    float evalLastTime = lastTime;
    if (loop && anim.duration > 0.0f) {
        evalTime = std::fmod(time, anim.duration);
        if (evalTime < 0.0f) evalTime += anim.duration;
        if (evalLastTime >= 0.0f) {
            evalLastTime = std::fmod(lastTime, anim.duration);
            if (evalLastTime < 0.0f) evalLastTime += anim.duration;
        }
    }

    // Rotate timelines
    for (const auto& tl : anim.rotateTimelines) {
        if (tl.boneIndex < 0 || static_cast<size_t>(tl.boneIndex) >= m_bones.size() || tl.frames.size() < 2) {
            continue;
        }
        if (evalTime < tl.frames[0]) continue;
        Bone& bone = m_bones[static_cast<size_t>(tl.boneIndex)];
        float amount = 0.0f;
        if (evalTime >= tl.frames[tl.frames.size() - 2]) {
            amount = bone.data->rotation + tl.frames.back() - bone.rotation;
        } else {
            int frameIdx = binarySearchFrame(tl.frames, evalTime, 2);
            float prevFrameVal = tl.frames[static_cast<size_t>(frameIdx - 1)];
            float frameTime = tl.frames[static_cast<size_t>(frameIdx)];
            float prevTime = tl.frames[static_cast<size_t>(frameIdx - 2)];
            float pct = std::clamp(1.0f - (evalTime - frameTime) / std::min(-1e-6f, prevTime - frameTime), 0.0f, 1.0f);
            pct = tl.curves.getCurvePercent(static_cast<size_t>(frameIdx / 2 - 1), pct);
            float diff = tl.frames[static_cast<size_t>(frameIdx + 1)] - prevFrameVal;
            while (diff > 180.0f) diff -= 360.0f;
            while (diff < -180.0f) diff += 360.0f;
            amount = bone.data->rotation + (prevFrameVal + diff * pct) - bone.rotation;
        }
        while (amount > 180.0f) amount -= 360.0f;
        while (amount < -180.0f) amount += 360.0f;
        bone.rotation += amount * alpha;
    }

    // Translate timelines
    for (const auto& tl : anim.translateTimelines) {
        if (tl.boneIndex < 0 || static_cast<size_t>(tl.boneIndex) >= m_bones.size() || tl.frames.size() < 3) {
            continue;
        }
        if (evalTime < tl.frames[0]) continue;
        Bone& bone = m_bones[static_cast<size_t>(tl.boneIndex)];
        float x = 0.0f, y = 0.0f;
        if (evalTime >= tl.frames[tl.frames.size() - 3]) {
            x = tl.frames[tl.frames.size() - 2];
            y = tl.frames[tl.frames.size() - 1];
        } else {
            int frameIdx = binarySearchFrame(tl.frames, evalTime, 3);
            float prevX = tl.frames[static_cast<size_t>(frameIdx - 2)];
            float prevY = tl.frames[static_cast<size_t>(frameIdx - 1)];
            float frameTime = tl.frames[static_cast<size_t>(frameIdx)];
            float prevTime = tl.frames[static_cast<size_t>(frameIdx - 3)];
            float pct = std::clamp(1.0f - (evalTime - frameTime) / std::min(-1e-6f, prevTime - frameTime), 0.0f, 1.0f);
            pct = tl.curves.getCurvePercent(static_cast<size_t>(frameIdx / 3 - 1), pct);
            x = prevX + (tl.frames[static_cast<size_t>(frameIdx + 1)] - prevX) * pct;
            y = prevY + (tl.frames[static_cast<size_t>(frameIdx + 2)] - prevY) * pct;
        }
        bone.x += (bone.data->x + x - bone.x) * alpha;
        bone.y += (bone.data->y + y - bone.y) * alpha;
    }

    // Scale timelines
    for (const auto& tl : anim.scaleTimelines) {
        if (tl.boneIndex < 0 || static_cast<size_t>(tl.boneIndex) >= m_bones.size() || tl.frames.size() < 3) {
            continue;
        }
        if (evalTime < tl.frames[0]) continue;
        Bone& bone = m_bones[static_cast<size_t>(tl.boneIndex)];
        float sx = 1.0f, sy = 1.0f;
        if (evalTime >= tl.frames[tl.frames.size() - 3]) {
            sx = tl.frames[tl.frames.size() - 2];
            sy = tl.frames[tl.frames.size() - 1];
        } else {
            int frameIdx = binarySearchFrame(tl.frames, evalTime, 3);
            float prevX = tl.frames[static_cast<size_t>(frameIdx - 2)];
            float prevY = tl.frames[static_cast<size_t>(frameIdx - 1)];
            float frameTime = tl.frames[static_cast<size_t>(frameIdx)];
            float prevTime = tl.frames[static_cast<size_t>(frameIdx - 3)];
            float pct = std::clamp(1.0f - (evalTime - frameTime) / std::min(-1e-6f, prevTime - frameTime), 0.0f, 1.0f);
            pct = tl.curves.getCurvePercent(static_cast<size_t>(frameIdx / 3 - 1), pct);
            sx = prevX + (tl.frames[static_cast<size_t>(frameIdx + 1)] - prevX) * pct;
            sy = prevY + (tl.frames[static_cast<size_t>(frameIdx + 2)] - prevY) * pct;
        }
        bone.scaleX += (bone.data->scaleX * sx - bone.scaleX) * alpha;
        bone.scaleY += (bone.data->scaleY * sy - bone.scaleY) * alpha;
    }

    // Flip timelines
    for (const auto& tl : anim.flipTimelines) {
        if (tl.boneIndex < 0 || static_cast<size_t>(tl.boneIndex) >= m_bones.size() || tl.frames.size() < 2) {
            continue;
        }
        Bone& bone = m_bones[static_cast<size_t>(tl.boneIndex)];
        if (evalTime < tl.frames[0]) {
            if (tl.isX) bone.flipX = bone.data->flipX;
            else bone.flipY = bone.data->flipY;
            continue;
        }
        int idx = 0;
        if (evalTime >= tl.frames[tl.frames.size() - 2]) {
            idx = static_cast<int>(tl.frames.size()) - 2;
        } else {
            idx = binarySearchFrame(tl.frames, evalTime, 2) - 2;
        }
        bool val = tl.frames[static_cast<size_t>(idx + 1)] != 0.0f;
        if (tl.isX) bone.flipX = val;
        else bone.flipY = val;
    }

    // Color timelines
    for (const auto& tl : anim.colorTimelines) {
        if (tl.slotIndex < 0 || static_cast<size_t>(tl.slotIndex) >= m_slots.size() || tl.frames.size() < 5) {
            continue;
        }
        if (evalTime < tl.frames[0]) continue;
        Slot& slot = m_slots[static_cast<size_t>(tl.slotIndex)];
        float r = 1, g = 1, b = 1, a = 1;
        if (evalTime >= tl.frames[tl.frames.size() - 5]) {
            size_t base = tl.frames.size() - 4;
            r = tl.frames[base];
            g = tl.frames[base + 1];
            b = tl.frames[base + 2];
            a = tl.frames[base + 3];
        } else {
            int frameIdx = binarySearchFrame(tl.frames, evalTime, 5);
            float pr = tl.frames[static_cast<size_t>(frameIdx - 4)];
            float pg = tl.frames[static_cast<size_t>(frameIdx - 3)];
            float pb = tl.frames[static_cast<size_t>(frameIdx - 2)];
            float pa = tl.frames[static_cast<size_t>(frameIdx - 1)];
            float frameTime = tl.frames[static_cast<size_t>(frameIdx)];
            float prevTime = tl.frames[static_cast<size_t>(frameIdx - 5)];
            float pct = std::clamp(1.0f - (evalTime - frameTime) / std::min(-1e-6f, prevTime - frameTime), 0.0f, 1.0f);
            pct = tl.curves.getCurvePercent(static_cast<size_t>(frameIdx / 5 - 1), pct);
            r = pr + (tl.frames[static_cast<size_t>(frameIdx + 1)] - pr) * pct;
            g = pg + (tl.frames[static_cast<size_t>(frameIdx + 2)] - pg) * pct;
            b = pb + (tl.frames[static_cast<size_t>(frameIdx + 3)] - pb) * pct;
            a = pa + (tl.frames[static_cast<size_t>(frameIdx + 4)] - pa) * pct;
        }
        slot.color.r += (r - slot.color.r) * alpha;
        slot.color.g += (g - slot.color.g) * alpha;
        slot.color.b += (b - slot.color.b) * alpha;
        slot.color.a += (a - slot.color.a) * alpha;
    }

    // Attachment timelines
    for (const auto& tl : anim.attachmentTimelines) {
        if (tl.slotIndex < 0 || static_cast<size_t>(tl.slotIndex) >= m_slots.size() || tl.frames.empty()) {
            continue;
        }
        if (evalTime < tl.frames[0]) continue;
        int idx = 0;
        if (evalTime >= tl.frames.back()) {
            idx = static_cast<int>(tl.frames.size()) - 1;
        } else {
            idx = binarySearchFrame(tl.frames, evalTime, 1) - 1;
        }
        Slot& slot = m_slots[static_cast<size_t>(tl.slotIndex)];
        const std::string& attName = tl.attachmentNames[static_cast<size_t>(idx)];
        if (attName.empty()) {
            slot.attachment.reset();
        } else {
            slot.attachment = m_data->findAttachment(m_skinIndex, tl.slotIndex, attName);
        }
        slot.attachmentVertices.clear();
    }

    // FFD timelines
    for (const auto& tl : anim.ffdTimelines) {
        if (tl.slotIndex < 0 || static_cast<size_t>(tl.slotIndex) >= m_slots.size() || tl.frames.empty()) {
            continue;
        }
        Slot& slot = m_slots[static_cast<size_t>(tl.slotIndex)];
        if (!slot.attachment || slot.attachment->name != tl.attachmentName) continue;
        if (evalTime < tl.frames[0]) continue;

        if (evalTime >= tl.frames.back()) {
            const auto& lastVerts = tl.frameVertices.back();
            slot.attachmentVertices.resize(lastVerts.size());
            for (size_t i = 0; i < lastVerts.size(); ++i) {
                slot.attachmentVertices[i] += (lastVerts[i] - slot.attachmentVertices[i]) * alpha;
            }
        } else {
            int frameIdx = binarySearchFrame(tl.frames, evalTime, 1);
            const auto& prevVerts = tl.frameVertices[static_cast<size_t>(frameIdx - 1)];
            const auto& nextVerts = tl.frameVertices[static_cast<size_t>(frameIdx)];
            float frameTime = tl.frames[static_cast<size_t>(frameIdx)];
            float prevTime = tl.frames[static_cast<size_t>(frameIdx - 1)];
            float pct = std::clamp(1.0f - (evalTime - frameTime) / std::min(-1e-6f, prevTime - frameTime), 0.0f, 1.0f);
            pct = tl.curves.getCurvePercent(static_cast<size_t>(frameIdx - 1), pct);
            const size_t n = std::min(prevVerts.size(), nextVerts.size());
            slot.attachmentVertices.resize(n);
            for (size_t i = 0; i < n; ++i) {
                float v = prevVerts[i] + (nextVerts[i] - prevVerts[i]) * pct;
                slot.attachmentVertices[i] += (v - slot.attachmentVertices[i]) * alpha;
            }
        }
    }

    // DrawOrder timeline
    if (!anim.drawOrderTimeline.keyframes.empty()) {
        const auto& kfs = anim.drawOrderTimeline.keyframes;
        if (evalTime >= kfs[0].time) {
            size_t selected = 0;
            for (size_t i = 0; i < kfs.size(); ++i) {
                if (evalTime >= kfs[i].time) selected = i;
                else break;
            }
            if (!kfs[selected].drawOrder.empty() && kfs[selected].drawOrder.size() == m_drawOrder.size()) {
                m_drawOrder = kfs[selected].drawOrder;
            }
        }
    }

    // Event timeline
    if (outEvents && !anim.eventTimeline.keyframes.empty()) {
        for (const auto& ev : anim.eventTimeline.keyframes) {
            bool triggered = false;
            if (evalLastTime < 0.0f) {
                triggered = (ev.time <= evalTime);
            } else if (evalTime >= evalLastTime) {
                triggered = (ev.time > evalLastTime && ev.time <= evalTime);
            } else {
                // Wrapped around loop boundary
                triggered = (ev.time > evalLastTime || ev.time <= evalTime);
            }
            if (triggered) {
                outEvents->push_back(ev);
            }
        }
    }
}

void Spine21Node::updateWorldTransform() {
    for (auto& bone : m_bones) {
        if (bone.parentIndex >= 0 && static_cast<size_t>(bone.parentIndex) < m_bones.size()) {
            const Bone& parent = m_bones[static_cast<size_t>(bone.parentIndex)];
            bone.worldX = bone.x * parent.a + bone.y * parent.b + parent.worldX;
            bone.worldY = bone.x * parent.c + bone.y * parent.d + parent.worldY;
            if (bone.data->inheritScale) {
                bone.worldScaleX = parent.worldScaleX * bone.scaleX;
                bone.worldScaleY = parent.worldScaleY * bone.scaleY;
            } else {
                bone.worldScaleX = bone.scaleX;
                bone.worldScaleY = bone.scaleY;
            }
            bone.worldRotation = bone.data->inheritRotation ? (parent.worldRotation + bone.rotation) : bone.rotation;
            bone.worldFlipX = parent.worldFlipX != bone.flipX;
            bone.worldFlipY = parent.worldFlipY != bone.flipY;
        } else {
            bone.worldX = m_flipX ? -bone.x : bone.x;
            bone.worldY = m_flipY ? -bone.y : bone.y;
            bone.worldScaleX = bone.scaleX;
            bone.worldScaleY = bone.scaleY;
            bone.worldRotation = bone.rotation;
            bone.worldFlipX = m_flipX != bone.flipX;
            bone.worldFlipY = m_flipY != bone.flipY;
        }

        const float rad = bone.worldRotation * kDegToRad;
        const float cosR = std::cos(rad);
        const float sinR = std::sin(rad);
        if (bone.worldFlipX) {
            bone.a = -cosR * bone.worldScaleX;
            bone.b = sinR * bone.worldScaleY;
        } else {
            bone.a = cosR * bone.worldScaleX;
            bone.b = -sinR * bone.worldScaleY;
        }
        if (bone.worldFlipY) {
            bone.c = -sinR * bone.worldScaleX;
            bone.d = -cosR * bone.worldScaleY;
        } else {
            bone.c = sinR * bone.worldScaleX;
            bone.d = cosR * bone.worldScaleY;
        }
    }
}

void Spine21Node::updateBindingNodes() {
    for (auto it = m_bindingNodes.begin(); it != m_bindingNodes.end(); ) {
        if (!it->node || it->node->getParent() != this) {
            it = m_bindingNodes.erase(it);
            continue;
        }
        if (it->boneIndex >= 0 && static_cast<size_t>(it->boneIndex) < m_bones.size()) {
            const Bone& bone = m_bones[static_cast<size_t>(it->boneIndex)];
            it->node->setPosition(bone.worldX, bone.worldY);
            it->node->setRotation(-bone.worldRotation);
            it->node->setScaleX(bone.worldScaleX * (bone.worldFlipX ? -1.0f : 1.0f));
            it->node->setScaleY(bone.worldScaleY * (bone.worldFlipY ? -1.0f : 1.0f));
        }
        ++it;
    }
}

void Spine21Node::computeSlotVertices(const Slot& slot,
                                      const AttachmentData& att,
                                      std::vector<float>& outXY) const {
    outXY.clear();
    if (att.type == AttachmentType::Region) {
        if (slot.boneIndex < 0 || static_cast<size_t>(slot.boneIndex) >= m_bones.size()) return;
        const Bone& bone = m_bones[static_cast<size_t>(slot.boneIndex)];
        outXY.resize(8);
        for (int i = 0; i < 8; i += 2) {
            float vx = att.regionOffset[static_cast<size_t>(i)];
            float vy = att.regionOffset[static_cast<size_t>(i + 1)];
            outXY[static_cast<size_t>(i)] = vx * bone.a + vy * bone.b + bone.worldX;
            outXY[static_cast<size_t>(i + 1)] = vx * bone.c + vy * bone.d + bone.worldY;
        }
    } else if (att.type == AttachmentType::Mesh) {
        if (slot.boneIndex < 0 || static_cast<size_t>(slot.boneIndex) >= m_bones.size()) return;
        const Bone& bone = m_bones[static_cast<size_t>(slot.boneIndex)];
        const auto& verts = (!slot.attachmentVertices.empty() && slot.attachmentVertices.size() == att.vertices.size())
                                ? slot.attachmentVertices
                                : att.vertices;
        outXY.resize(verts.size());
        for (size_t i = 0; i + 1 < verts.size(); i += 2) {
            float vx = verts[i];
            float vy = verts[i + 1];
            outXY[i] = vx * bone.a + vy * bone.b + bone.worldX;
            outXY[i + 1] = vx * bone.c + vy * bone.d + bone.worldY;
        }
    } else if (att.type == AttachmentType::SkinnedMesh) {
        if (att.worldVerticesLength > 0) {
            outXY.reserve(static_cast<size_t>(att.worldVerticesLength));
        }
        const bool hasFfd = !slot.attachmentVertices.empty();
        size_t v = 0;
        size_t b = 0;
        size_t f = 0;
        while (v < att.bones.size()) {
            int nn = att.bones[v++];
            float wx = 0.0f;
            float wy = 0.0f;
            for (int k = 0; k < nn && v < att.bones.size() && b + 2 < att.weights.size(); ++k) {
                int boneIdx = att.bones[v++];
                float vx = att.weights[b++];
                float vy = att.weights[b++];
                float weight = att.weights[b++];
                if (hasFfd && f + 1 < slot.attachmentVertices.size()) {
                    vx += slot.attachmentVertices[f];
                    vy += slot.attachmentVertices[f + 1];
                }
                f += 2;
                if (boneIdx >= 0 && static_cast<size_t>(boneIdx) < m_bones.size()) {
                    const Bone& bone = m_bones[static_cast<size_t>(boneIdx)];
                    wx += (vx * bone.a + vy * bone.b + bone.worldX) * weight;
                    wy += (vx * bone.c + vy * bone.d + bone.worldY) * weight;
                }
            }
            outXY.push_back(wx);
            outXY.push_back(wy);
        }
    }
}

void Spine21Node::draw(ax::Renderer* renderer, const ax::Mat4& transform, uint32_t flags) {
    if (!m_data || !renderer) return;

    auto* director = ax::Director::getInstance();
    if (!director) return;
    const auto& projMat = director->getMatrix(ax::MATRIX_STACK_TYPE::MATRIX_STACK_PROJECTION);
    const uint32_t frameId = director->getTotalFrames();
    if (frameId != m_lastDrawFrame) {
        m_lastDrawFrame = frameId;
        m_frameBatchCursor = 0;
        m_retiredGhostSnapshots.clear();
    }

    const int gfxTier = inuyasha::getNativeGraphicsQualityTier();
    const bool allowGhost = m_ghostEnabled && (gfxTier > 0);
    const int effectiveMaxGhostFrames = (gfxTier == 1) ? std::min(m_maxGhostFrames, 2) : m_maxGhostFrames;

    const auto dispColor = getDisplayedColor();
    const float nodeR = static_cast<float>(dispColor.r) / 255.0f;
    const float nodeG = static_cast<float>(dispColor.g) / 255.0f;
    const float nodeB = static_cast<float>(dispColor.b) / 255.0f;
    const float nodeA = static_cast<float>(getDisplayedOpacity()) / 255.0f;
    const bool skipAdditive = isUnlockEffectPath(m_data->skelPath);

    // Retire expired ghost snapshots into m_retiredGhostSnapshots so deferred Renderer never sees freed commands
    if (allowGhost && !m_ghostSnapshots.empty()) {
        while (static_cast<int>(m_ghostSnapshots.size()) > std::max(1, effectiveMaxGhostFrames)) {
            m_retiredGhostSnapshots.push_back(std::move(m_ghostSnapshots.front()));
            m_ghostSnapshots.erase(m_ghostSnapshots.begin());
        }
    }

    // Draw ghost trail behind active skeleton
    if (allowGhost && !m_ghostSnapshots.empty() && m_frameBatchCursor == 0) {
        const size_t ghostCount = m_ghostSnapshots.size();
        for (size_t gi = 0; gi < ghostCount; ++gi) {
            auto& snap = m_ghostSnapshots[gi];
            const float fade = static_cast<float>(gi + 1) / static_cast<float>(ghostCount + 1);
            for (auto& batch : snap->batches) {
                if (!batch.texture || batch.vertices.empty() || batch.indices.empty()) continue;
                auto* ps = getOrCreateBatchProgramState(batch.texture, projMat);
                if (!ps) continue;
                for (auto& vert : batch.vertices) {
                    vert.colors.r = m_ghostColor[0];
                    vert.colors.g = m_ghostColor[1];
                    vert.colors.b = m_ghostColor[2];
                    vert.colors.a = static_cast<uint8_t>(static_cast<float>(m_ghostColor[3]) * fade * nodeA);
                }
                batch.triangles.verts = batch.vertices.data();
                batch.triangles.vertCount = static_cast<int>(batch.vertices.size());
                batch.triangles.indices = batch.indices.data();
                batch.triangles.indexCount = static_cast<int>(batch.indices.size());
                batch.command.getPipelineDescriptor().programState = ps;
                batch.command.init(_globalZOrder, batch.texture, batch.blendFunc, batch.triangles,
                                   snap->modelTransform, flags);
                renderer->addCommand(&batch.command);
            }
        }
    }

    const size_t batchStart = m_frameBatchCursor;
    size_t batchEnd = batchStart;

    for (int slotIdx : m_drawOrder) {
        if (slotIdx < 0 || static_cast<size_t>(slotIdx) >= m_slots.size()) continue;
        const Slot& slot = m_slots[static_cast<size_t>(slotIdx)];
        if (!slot.attachment) continue;
        const AttachmentData& att = *slot.attachment;
        if (att.type == AttachmentType::BoundingBox) continue;

        ax::Texture2D* tex = slot.overrideTexture;
        if (!tex && m_data->atlas && att.regionIndex >= 0 &&
            static_cast<size_t>(att.regionIndex) < m_data->atlas->regions.size()) {
            tex = m_data->atlas->getPageTexture(m_data->atlas->regions[static_cast<size_t>(att.regionIndex)].pageIndex);
        }
        if (!tex) continue;

        computeSlotVertices(slot, att, m_scratchWorldXY);
        const size_t vertCount = m_scratchWorldXY.size() / 2;
        if (vertCount == 0) continue;

        const float a = std::clamp(nodeA * slot.color.a * att.color.a, 0.0f, 1.0f);
        if (a <= 0.001f) continue;

        float r = std::clamp(nodeR * slot.color.r * att.color.r, 0.0f, 1.0f);
        float g = std::clamp(nodeG * slot.color.g * att.color.g, 0.0f, 1.0f);
        float b = std::clamp(nodeB * slot.color.b * att.color.b, 0.0f, 1.0f);
        if (m_gray) {
            float lum = 0.299f * r + 0.587f * g + 0.114f * b;
            r = g = b = lum;
        }
        // Match blend factors and vertex RGB to premultiplied textures to avoid double-applying alpha.
        const bool premul = m_premultipliedAlpha || (!m_customBlend && tex->hasPremultipliedAlpha());
        const float mul = premul ? a : 1.0f;
        const uint8_t cr = static_cast<uint8_t>(r * mul * 255.0f);
        const uint8_t cg = static_cast<uint8_t>(g * mul * 255.0f);
        const uint8_t cb = static_cast<uint8_t>(b * mul * 255.0f);
        const uint8_t ca = static_cast<uint8_t>(a * 255.0f);

        ax::BlendFunc bf = premul ? ax::BlendFunc::ALPHA_PREMULTIPLIED
                                  : ax::BlendFunc::ALPHA_NON_PREMULTIPLIED;
        if (m_customBlend) {
            bf = m_blendFunc;
        } else if (slot.data && slot.data->additiveBlending && !skipAdditive) {
            bf = premul ? ax::BlendFunc{ax::BlendFunc::ALPHA_PREMULTIPLIED.src, ax::BlendFunc::ADDITIVE.dst}
                        : ax::BlendFunc::ADDITIVE;
        }

        // Batch adjacent slots sharing identical texture & blendFunc (reuse pooled batches safely per-pass)
        SlotRenderBatch* batch = nullptr;
        if (batchEnd > batchStart &&
            m_renderBatches[batchEnd - 1]->texture == tex &&
            m_renderBatches[batchEnd - 1]->blendFunc == bf &&
            m_renderBatches[batchEnd - 1]->vertices.size() + vertCount < 65000) {
            batch = m_renderBatches[batchEnd - 1].get();
        } else {
            if (batchEnd < m_renderBatches.size()) {
                batch = m_renderBatches[batchEnd].get();
                batch->vertices.clear();
                batch->indices.clear();
            } else {
                auto nb = std::make_unique<SlotRenderBatch>();
                batch = nb.get();
                m_renderBatches.push_back(std::move(nb));
            }
            batch->texture = tex;
            batch->blendFunc = bf;
            ++batchEnd;
        }

        const uint16_t baseVert = static_cast<uint16_t>(batch->vertices.size());
        const bool useFullUV = (slot.overrideTexture != nullptr);

        if (att.type == AttachmentType::Region && vertCount == 4) {
            static constexpr float kFullUV[8] = {0.0f, 1.0f, 0.0f, 0.0f, 1.0f, 0.0f, 1.0f, 1.0f};
            const float* uvs = useFullUV ? kFullUV : att.regionUVs.data();
            for (size_t i = 0; i < 4; ++i) {
                VertexType v{};
                v.vertices = ax::Vec3(m_scratchWorldXY[i * 2], m_scratchWorldXY[i * 2 + 1], 0.0f);
                v.texCoords = ax::Tex2F(uvs[i * 2], uvs[i * 2 + 1]);
                v.colors.r = cr;
                v.colors.g = cg;
                v.colors.b = cb;
                v.colors.a = ca;
                batch->vertices.push_back(v);
            }
            static constexpr uint16_t kQuadIdx[6] = {0, 1, 2, 0, 2, 3};
            for (uint16_t idx : kQuadIdx) {
                batch->indices.push_back(static_cast<uint16_t>(baseVert + idx));
            }
        } else {
            const auto& uvs = useFullUV ? att.regionMeshUVs : att.uvs;
            for (size_t i = 0; i < vertCount; ++i) {
                VertexType v{};
                v.vertices = ax::Vec3(m_scratchWorldXY[i * 2], m_scratchWorldXY[i * 2 + 1], 0.0f);
                float u = (i * 2 + 1 < uvs.size()) ? uvs[i * 2] : 0.0f;
                float tv = (i * 2 + 1 < uvs.size()) ? uvs[i * 2 + 1] : 0.0f;
                v.texCoords = ax::Tex2F(u, tv);
                v.colors.r = cr;
                v.colors.g = cg;
                v.colors.b = cb;
                v.colors.a = ca;
                batch->vertices.push_back(v);
            }
            for (uint16_t idx : att.triangles) {
                if (idx < vertCount) {
                    batch->indices.push_back(static_cast<uint16_t>(baseVert + idx));
                }
            }
        }
    }

    m_frameBatchCursor = batchEnd;

    for (size_t bi = batchStart; bi < batchEnd; ++bi) {
        auto& batch = *m_renderBatches[bi];
        if (!batch.texture || batch.vertices.empty() || batch.indices.empty()) continue;
        auto* ps = getOrCreateBatchProgramState(batch.texture, projMat);
        if (!ps) continue;
        batch.triangles.verts = batch.vertices.data();
        batch.triangles.vertCount = static_cast<int>(batch.vertices.size());
        batch.triangles.indices = batch.indices.data();
        batch.triangles.indexCount = static_cast<int>(batch.indices.size());
        batch.command.getPipelineDescriptor().programState = ps;
        batch.command.init(_globalZOrder, batch.texture, batch.blendFunc, batch.triangles, transform, flags);
        renderer->addCommand(&batch.command);
    }

    if (allowGhost && batchStart == 0) {
        captureGhostSnapshot(transform, batchStart, batchEnd);
    }

    if (m_debugBones || m_debugSlots || m_debugBBox) {
        drawDebugOverlay();
    }
}

void Spine21Node::captureGhostSnapshot(const ax::Mat4& transform, size_t batchStart, size_t batchEnd) {
    ++m_ghostFrameCounter;
    if (m_ghostFrameCounter < std::max(1, m_ghostStepFrames)) return;
    m_ghostFrameCounter = 0;
    if (batchEnd <= batchStart) return;

    auto snap = std::make_unique<GhostSnapshot>();
    snap->modelTransform = transform;
    snap->batches.reserve(batchEnd - batchStart);
    for (size_t bi = batchStart; bi < batchEnd; ++bi) {
        const auto& src = m_renderBatches[bi];
        GhostSnapshot::Batch b;
        b.texture = src->texture;
        b.blendFunc = src->blendFunc;
        b.vertices = src->vertices;
        b.indices = src->indices;
        snap->batches.push_back(std::move(b));
    }
    m_ghostSnapshots.push_back(std::move(snap));
}

void Spine21Node::drawDebugOverlay() {
    if (!m_debugDrawNode) {
        m_debugDrawNode = ax::DrawNode::create();
        addChild(m_debugDrawNode, 9999);
    }
    m_debugDrawNode->clear();
    if (m_debugBones) {
        for (const auto& bone : m_bones) {
            float len = bone.data ? bone.data->length : 0.0f;
            float x2 = bone.worldX + len * bone.a;
            float y2 = bone.worldY + len * bone.c;
            m_debugDrawNode->drawLine(ax::Vec2(bone.worldX, bone.worldY), ax::Vec2(x2, y2),
                                      ax::Color4F::RED);
            m_debugDrawNode->drawDot(ax::Vec2(bone.worldX, bone.worldY), 3.0f, ax::Color4F::GREEN);
        }
    }
    if (m_debugBBox) {
        ax::Rect box = getBoundingBox();
        m_debugDrawNode->drawRect(ax::Vec2(box.getMinX(), box.getMinY()),
                                  ax::Vec2(box.getMaxX(), box.getMaxY()), ax::Color4F::YELLOW);
    }
}

ax::Rect Spine21Node::getBoundingBox() const {
    if (!m_data) return ax::Rect::ZERO;
    float minX = std::numeric_limits<float>::max();
    float minY = std::numeric_limits<float>::max();
    float maxX = std::numeric_limits<float>::lowest();
    float maxY = std::numeric_limits<float>::lowest();
    bool any = false;

    for (const auto& slot : m_slots) {
        if (!slot.attachment) continue;
        if (slot.attachment->type == AttachmentType::BoundingBox) continue;
        computeSlotVertices(slot, *slot.attachment, m_scratchWorldXY);
        for (size_t i = 0; i + 1 < m_scratchWorldXY.size(); i += 2) {
            minX = std::min(minX, m_scratchWorldXY[i]);
            minY = std::min(minY, m_scratchWorldXY[i + 1]);
            maxX = std::max(maxX, m_scratchWorldXY[i]);
            maxY = std::max(maxY, m_scratchWorldXY[i + 1]);
            any = true;
        }
    }

    if (!any) {
        return ax::Rect(0.0f, 0.0f, m_data->width * m_data->scale, m_data->height * m_data->scale);
    }

    ax::Rect localRect(minX, minY, maxX - minX, maxY - minY);
    return ax::RectApplyAffineTransform(localRect, getNodeToParentAffineTransform());
}

TrackEntry* Spine21Node::setAnimation(int trackIndex, const std::string& name, bool loop) {
    if (!m_data || trackIndex < 0) return nullptr;
    const AnimationData* anim = m_data->findAnimation(name);
    if (!anim) return nullptr;

    this->retain();
    if (static_cast<size_t>(trackIndex) >= m_tracks.size()) {
        m_tracks.resize(static_cast<size_t>(trackIndex) + 1);
    }

    auto entry = std::make_unique<TrackEntry>();
    entry->trackIndex = trackIndex;
    entry->entryId = m_nextEntryId++;
    entry->animation = anim;
    entry->animationName = name;
    entry->loop = loop;
    entry->endTime = anim->duration;

    std::unique_ptr<TrackEntry> prev = std::move(m_tracks[static_cast<size_t>(trackIndex)]);
    if (prev) {
        const int prevId = prev->entryId;
        SpineEventPayload endEv;
        endEv.type = SpineEventType::End;
        endEv.trackIndex = prev->trackIndex;
        endEv.animationName = prev->animationName;
        endEv.loopCount = prev->loopCount;
        emitEvent(*prev, endEv);
        releaseTrackCallbacks(prevId);

        if (this->getReferenceCount() <= 1 || !m_data) {
            this->release();
            return nullptr;
        }

        float mixDur = getMixDuration(prev->animationName, name);
        if (mixDur > 0.0f) {
            entry->mixDuration = mixDur;
            entry->previous = std::move(prev);
        }
    }

    if (static_cast<size_t>(trackIndex) >= m_tracks.size()) {
        m_tracks.resize(static_cast<size_t>(trackIndex) + 1);
    }
    TrackEntry* raw = entry.get();
    m_tracks[static_cast<size_t>(trackIndex)] = std::move(entry);

    SpineEventPayload startEv;
    startEv.type = SpineEventType::Start;
    startEv.trackIndex = raw->trackIndex;
    startEv.animationName = raw->animationName;
    emitEvent(*raw, startEv);

    TrackEntry* ret = nullptr;
    if (this->getReferenceCount() > 1 &&
        static_cast<size_t>(trackIndex) < m_tracks.size() &&
        m_tracks[static_cast<size_t>(trackIndex)].get() == raw) {
        ret = raw;
    }
    this->release();
    return ret;
}

TrackEntry* Spine21Node::addAnimation(int trackIndex, const std::string& name, bool loop, float delay) {
    if (!m_data || trackIndex < 0) return nullptr;
    const AnimationData* anim = m_data->findAnimation(name);
    if (!anim) return nullptr;

    if (static_cast<size_t>(trackIndex) >= m_tracks.size()) {
        m_tracks.resize(static_cast<size_t>(trackIndex) + 1);
    }

    TrackEntry* existing = m_tracks[static_cast<size_t>(trackIndex)].get();
    if (!existing) {
        auto* entry = setAnimation(trackIndex, name, loop);
        if (entry) entry->delay = std::max(0.0f, delay);
        return entry;
    }

    while (existing->next) {
        existing = existing->next.get();
    }

    auto entry = std::make_unique<TrackEntry>();
    entry->trackIndex = trackIndex;
    entry->entryId = m_nextEntryId++;
    entry->animation = anim;
    entry->animationName = name;
    entry->loop = loop;
    entry->endTime = anim->duration;

    if (delay <= 0.0f) {
        float mixDur = getMixDuration(existing->animationName, name);
        delay += std::max(0.0f, existing->endTime - mixDur);
    }
    entry->delay = std::max(0.0f, delay);

    TrackEntry* raw = entry.get();
    existing->next = std::move(entry);
    return raw;
}

void Spine21Node::clearTrack(int trackIndex) {
    if (trackIndex < 0 || static_cast<size_t>(trackIndex) >= m_tracks.size()) return;
    auto prev = std::move(m_tracks[static_cast<size_t>(trackIndex)]);
    if (!prev) return;

    this->retain();
    const int prevId = prev->entryId;
    SpineEventPayload endEv;
    endEv.type = SpineEventType::End;
    endEv.trackIndex = prev->trackIndex;
    endEv.animationName = prev->animationName;
    endEv.loopCount = prev->loopCount;
    emitEvent(*prev, endEv);
    releaseTrackCallbacks(prevId);
    this->release();
}

void Spine21Node::clearTracks() {
    if (m_tracks.empty()) return;
    this->retain();
    std::vector<std::unique_ptr<TrackEntry>> oldTracks;
    oldTracks.swap(m_tracks);
    for (auto& prev : oldTracks) {
        if (!prev) continue;
        const int prevId = prev->entryId;
        SpineEventPayload endEv;
        endEv.type = SpineEventType::End;
        endEv.trackIndex = prev->trackIndex;
        endEv.animationName = prev->animationName;
        endEv.loopCount = prev->loopCount;
        emitEvent(*prev, endEv);
        releaseTrackCallbacks(prevId);
        if (this->getReferenceCount() <= 1) break;
    }
    this->release();
}

TrackEntry* Spine21Node::getCurrent(int trackIndex) const {
    if (trackIndex < 0 || static_cast<size_t>(trackIndex) >= m_tracks.size()) return nullptr;
    return m_tracks[static_cast<size_t>(trackIndex)].get();
}

void Spine21Node::setMix(const std::string& fromAnim, const std::string& toAnim, float duration) {
    m_mixMap[fromAnim + "\x1f" + toAnim] = std::max(0.0f, duration);
}

float Spine21Node::getMixDuration(const std::string& fromAnim, const std::string& toAnim) const {
    auto it = m_mixMap.find(fromAnim + "\x1f" + toAnim);
    return (it != m_mixMap.end()) ? it->second : 0.0f;
}

bool Spine21Node::setSkin(const std::string& skinName) {
    if (!m_data) return false;
    int idx = m_data->findSkinIndex(skinName);
    if (idx < 0) return false;
    m_skinIndex = idx;
    setSlotsToSetupPose();
    return true;
}

void Spine21Node::setToSetupPose() {
    setBonesToSetupPose();
    setSlotsToSetupPose();
}

void Spine21Node::setSlotsToSetupPose() {
    if (!m_data) return;
    for (size_t i = 0; i < m_slots.size(); ++i) {
        m_slots[i].setToSetupPose(*m_data, m_skinIndex);
        m_drawOrder[i] = static_cast<int>(i);
    }
}

void Spine21Node::setBonesToSetupPose() {
    for (auto& bone : m_bones) {
        bone.setToSetupPose();
    }
    updateWorldTransform();
}

void Spine21Node::setAttachmentTexture(const std::string& slotName, const std::string& texturePath) {
    if (!m_data) return;
    int slotIdx = m_data->findSlotIndex(slotName);
    if (slotIdx < 0 || static_cast<size_t>(slotIdx) >= m_slots.size()) return;
    if (texturePath.empty()) {
        m_slots[static_cast<size_t>(slotIdx)].setOverrideTexture(nullptr);
        return;
    }
    if (auto* director = ax::Director::getInstance()) {
        if (auto* tc = director->getTextureCache()) {
            if (auto* tex = tc->addImage(texturePath)) {
                m_slots[static_cast<size_t>(slotIdx)].setOverrideTexture(tex);
            }
        }
    }
}

void Spine21Node::setBlendFunc(const ax::BlendFunc& blendFunc) {
    m_blendFunc = blendFunc;
    m_customBlend = true;
}

void Spine21Node::enableGhost(int maxGhostFrame, int stepFrame) {
    m_ghostEnabled = true;
    m_maxGhostFrames = std::max(1, maxGhostFrame);
    m_ghostStepFrames = std::max(1, stepFrame);
    m_ghostFrameCounter = 0;
}

void Spine21Node::disableGhost() {
    m_ghostEnabled = false;
    for (auto& snap : m_ghostSnapshots) {
        m_retiredGhostSnapshots.push_back(std::move(snap));
    }
    m_ghostSnapshots.clear();
}

void Spine21Node::setGhostColor(uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    m_ghostColor = {r, g, b, a};
}

const Bone* Spine21Node::findBone(const std::string& boneName) const {
    if (!m_data) return nullptr;
    int idx = m_data->findBoneIndex(boneName);
    return (idx >= 0 && static_cast<size_t>(idx) < m_bones.size()) ? &m_bones[static_cast<size_t>(idx)] : nullptr;
}

ax::Vec2 Spine21Node::getBonePosition(const std::string& boneName) const {
    if (const Bone* b = findBone(boneName)) {
        return ax::Vec2(b->worldX, b->worldY);
    }
    return ax::Vec2::ZERO;
}

ax::Vec2 Spine21Node::getPositionInSkeleton(const std::string& boneName) const {
    return getBonePosition(boneName);
}

ax::Vec2 Spine21Node::getSlotWorldPosition(const std::string& slotName) const {
    if (!m_data) return ax::Vec2::ZERO;
    int slotIdx = m_data->findSlotIndex(slotName);
    if (slotIdx < 0 || static_cast<size_t>(slotIdx) >= m_slots.size()) return ax::Vec2::ZERO;
    int boneIdx = m_slots[static_cast<size_t>(slotIdx)].boneIndex;
    if (boneIdx < 0 || static_cast<size_t>(boneIdx) >= m_bones.size()) return ax::Vec2::ZERO;
    const Bone& bone = m_bones[static_cast<size_t>(boneIdx)];
    return convertToWorldSpace(ax::Vec2(bone.worldX, bone.worldY));
}

float Spine21Node::findEventTime(const std::string& animationName,
                                 const std::string& eventName,
                                 const std::string& strValue) const {
    if (!m_data) return -1.0f;
    if (const AnimationData* anim = m_data->findAnimation(animationName)) {
        return anim->findEventTime(eventName, strValue);
    }
    return -1.0f;
}

std::string Spine21Node::getEventString(const std::string& animationName,
                                        const std::string& eventName) const {
    if (!m_data) return "";
    if (const AnimationData* anim = m_data->findAnimation(animationName)) {
        return anim->getEventString(eventName);
    }
    return "";
}

ax::Node* Spine21Node::getBindingNode(const std::string& boneName, int zOrder) {
    for (auto it = m_bindingNodes.begin(); it != m_bindingNodes.end(); ) {
        if (!it->node || it->node->getParent() != this) {
            it = m_bindingNodes.erase(it);
            continue;
        }
        if (it->boneName == boneName) {
            it->node->setLocalZOrder(zOrder);
            return it->node;
        }
        ++it;
    }
    auto* child = ax::Node::create();
    addChild(child, zOrder);
    BindingNodeEntry entry;
    entry.boneName = boneName;
    entry.boneIndex = m_data ? m_data->findBoneIndex(boneName) : -1;
    AX_SAFE_RETAIN(child);
    entry.node = child;
    m_bindingNodes.push_back(std::move(entry));
    updateBindingNodes();
    return child;
}

void Spine21Node::releaseBindingNode(const std::string& boneName) {
    for (auto it = m_bindingNodes.begin(); it != m_bindingNodes.end();) {
        if (it->boneName == boneName) {
            if (it->node && it->node->getParent() == this) {
                it->node->removeFromParent();
            }
            it = m_bindingNodes.erase(it);
        } else {
            ++it;
        }
    }
}

void Spine21Node::releaseBindingNodeByIndex(int index) {
    if (index < 0 || static_cast<size_t>(index) >= m_bindingNodes.size()) return;
    auto& entry = m_bindingNodes[static_cast<size_t>(index)];
    if (entry.node && entry.node->getParent() == this) {
        entry.node->removeFromParent();
    }
    m_bindingNodes.erase(m_bindingNodes.begin() + index);
}

void Spine21Node::setEventCallback(SpineEventType type, EventCallback cb) {
    const size_t idx = static_cast<size_t>(type);
    if (idx < m_nodeCallbacks.size()) {
        m_nodeCallbacks[idx] = std::move(cb);
    }
}

void Spine21Node::clearEventCallback(SpineEventType type) {
    const size_t idx = static_cast<size_t>(type);
    if (idx < m_nodeCallbacks.size()) {
        m_nodeCallbacks[idx] = nullptr;
    }
}

void Spine21Node::setTrackEventCallback(int entryId, SpineEventType type, EventCallback cb) {
    const size_t idx = static_cast<size_t>(type);
    if (idx < 4) {
        m_trackCallbacks[entryId][idx] = std::move(cb);
    }
}

void Spine21Node::releaseTrackCallbacks(int entryId) {
    m_trackCallbacks.erase(entryId);
    if (m_trackRemovedCallback) {
        auto cb = m_trackRemovedCallback;
        cb(this, entryId);
    }
}

void Spine21Node::emitEvent(const TrackEntry& entry, const SpineEventPayload& payload) {
    const size_t idx = static_cast<size_t>(payload.type);
    if (idx >= 4) return;

    EventCallback trackCb;
    auto tIt = m_trackCallbacks.find(entry.entryId);
    if (tIt != m_trackCallbacks.end() && tIt->second[idx]) {
        trackCb = tIt->second[idx];
    }
    EventCallback nodeCb = m_nodeCallbacks[idx];

    if (trackCb) {
        trackCb(payload);
    }
    if (nodeCb) {
        nodeCb(payload);
    }
}

}  // namespace spine21
}  // namespace inuyasha
