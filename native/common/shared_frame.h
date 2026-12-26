#pragma once
// Contrato do quadro compartilhado entre o camera-host (processo do usuário) e a
// fonte de mídia (carregada pelo Windows Camera Frame Server como LocalService).
#include <windows.h>
#include <cstdint>

// {6F1C2B7E-9D44-4C0A-8E53-2A7B61D0C9F4}
inline constexpr GUID CLSID_CameraVirtualSource =
    {0x6f1c2b7e, 0x9d44, 0x4c0a, {0x8e, 0x53, 0x2a, 0x7b, 0x61, 0xd0, 0xc9, 0xf4}};
inline constexpr wchar_t kSourceClsidText[] = L"{6F1C2B7E-9D44-4C0A-8E53-2A7B61D0C9F4}";

// Atributos gravados no IMFVirtualCamera e repassados pelo Windows ao IMFActivate.
// {A3D0E1B5-2F0E-4B7E-9C1A-51C7F0B8D201}
inline constexpr GUID CAMERA_ATTR_FRAME_PATH =
    {0xa3d0e1b5, 0x2f0e, 0x4b7e, {0x9c, 0x1a, 0x51, 0xc7, 0xf0, 0xb8, 0xd2, 0x01}};
inline constexpr GUID CAMERA_ATTR_WIDTH =
    {0xa3d0e1b5, 0x2f0e, 0x4b7e, {0x9c, 0x1a, 0x51, 0xc7, 0xf0, 0xb8, 0xd2, 0x02}};
inline constexpr GUID CAMERA_ATTR_HEIGHT =
    {0xa3d0e1b5, 0x2f0e, 0x4b7e, {0x9c, 0x1a, 0x51, 0xc7, 0xf0, 0xb8, 0xd2, 0x03}};
inline constexpr GUID CAMERA_ATTR_FPS =
    {0xa3d0e1b5, 0x2f0e, 0x4b7e, {0x9c, 0x1a, 0x51, 0xc7, 0xf0, 0xb8, 0xd2, 0x04}};

inline constexpr uint32_t kFrameMagic = 0x4D414356;  // "VCAM"
inline constexpr uint32_t kFrameVersion = 1;
inline constexpr uint32_t kMaxWidth = 1920;
inline constexpr uint32_t kMaxHeight = 1080;

// Dois espaços de quadro NV12: o escritor preenche o que não está em uso e só então
// publica `sequence`. O espaço atual é (sequence & 1); sequence 0 = nenhum quadro ainda.
struct SharedFrameHeader {
    uint32_t magic;
    uint32_t version;
    uint32_t width;
    uint32_t height;
    alignas(8) volatile LONG64 sequence;
    uint8_t reserved[40];
};
static_assert(sizeof(SharedFrameHeader) == 64);

constexpr size_t Nv12Size(uint32_t w, uint32_t h) { return size_t(w) * h * 3 / 2; }
constexpr size_t SharedFrameSize(uint32_t w, uint32_t h) {
    return sizeof(SharedFrameHeader) + 2 * Nv12Size(w, h);
}
constexpr bool IsValidFormat(uint32_t w, uint32_t h, uint32_t fps) {
    return w >= 160 && h >= 120 && w <= kMaxWidth && h <= kMaxHeight && w % 2 == 0 && h % 2 == 0 &&
           (fps == 15 || fps == 24 || fps == 30 || fps == 60);
}
