#pragma once
#include <string>
#include "hresult.h"
#include "shared_frame.h"

// Dono do arquivo temporário mapeado em memória que leva o quadro atual até a DLL.
class FrameWriter {
public:
    ~FrameWriter() { Close(); }
    HRESULT Create(uint32_t width, uint32_t height);
    HRESULT Write(const uint8_t* nv12, size_t size);
    void Close();
    const std::wstring& Path() const { return path_; }

private:
    std::wstring path_;
    HANDLE file_ = INVALID_HANDLE_VALUE;
    HANDLE mapping_ = nullptr;
    SharedFrameHeader* header_ = nullptr;
};
