#pragma once
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <winrt/base.h>
#include <string>
#include "shared_frame.h"
#include "hresult.h"

// Lê o quadro publicado pelo camera-host e o mantém em um buffer do Media Foundation.
// Enquanto a imagem não muda, o mesmo buffer é reutilizado em todas as amostras.
class FrameReader {
public:
    FrameReader(std::wstring path, uint32_t width, uint32_t height);
    ~FrameReader();
    FrameReader(const FrameReader&) = delete;
    FrameReader& operator=(const FrameReader&) = delete;

    HRESULT GetBuffer(const GUID& subtype, IMFMediaBuffer** buffer);

private:
    bool TryOpen();
    void Close();
    HRESULT Refresh();
    HRESULT BuildNeutral();
    HRESULT Build(const uint8_t* nv12, const GUID& subtype, IMFMediaBuffer** out) const;

    std::wstring path_;
    uint32_t width_, height_;
    HANDLE file_ = INVALID_HANDLE_VALUE;
    HANDLE mapping_ = nullptr;
    const SharedFrameHeader* header_ = nullptr;
    ULONGLONG nextOpen_ = 0;
    LONG64 sequence_ = -1;
    GUID subtype_{};
    winrt::com_ptr<IMFMediaBuffer> nv12_, output_;
};
