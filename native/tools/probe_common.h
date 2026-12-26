#pragma once
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfreadwrite.h>
#include <winrt/base.h>
#include <cstdio>
#include <vector>
#include "hresult.h"

struct Reading {
    GUID subtype{};
    UINT32 width = 0, height = 0;
    int frames = 0;
    int changed = 0;  // quadros diferentes do anterior: mostra a fluidez real de uma animação
    double fps = 0;
    std::vector<uint8_t> last;
};

// Lê `frames` quadros no subtipo pedido e mede a taxa entre o primeiro e o último.
inline HRESULT ReadFrames(IMFMediaSource* source, const GUID& subtype, int frames, Reading& out) {
    winrt::com_ptr<IMFSourceReader> reader;
    winrt::com_ptr<IMFAttributes> options;
    RETURN_IF(MFCreateAttributes(options.put(), 1));
    RETURN_IF(options->SetUINT32(MF_SOURCE_READER_DISCONNECT_MEDIASOURCE_ON_SHUTDOWN, TRUE));
    RETURN_IF(MFCreateSourceReaderFromMediaSource(source, options.get(), reader.put()));
    constexpr DWORD kStream = static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM);
    winrt::com_ptr<IMFMediaType> type;
    HRESULT found = MF_E_INVALIDMEDIATYPE;
    for (DWORD i = 0; SUCCEEDED(reader->GetNativeMediaType(kStream, i, type.put())); ++i) {
        GUID current{};
        type->GetGUID(MF_MT_SUBTYPE, &current);
        if (current == subtype) {
            found = S_OK;
            break;
        }
        type = nullptr;
    }
    RETURN_IF(found);
    RETURN_IF(reader->SetCurrentMediaType(kStream, nullptr, type.get()));
    out.subtype = subtype;
    RETURN_IF(MFGetAttributeSize(type.get(), MF_MT_FRAME_SIZE, &out.width, &out.height));
    LARGE_INTEGER frequency, first{}, last{};
    QueryPerformanceFrequency(&frequency);
    out.frames = 0;
    out.changed = 0;
    uint64_t previous = 0;
    for (int empty = 0; out.frames < frames;) {
        DWORD flags = 0;
        winrt::com_ptr<IMFSample> sample;
        RETURN_IF(reader->ReadSample(kStream, 0, nullptr, &flags, nullptr, sample.put()));
        if (flags & MF_SOURCE_READERF_ERROR) return E_FAIL;
        if (!sample) {
            if (++empty > 100) return MF_E_NO_SAMPLE_TIMESTAMP;
            continue;
        }
        QueryPerformanceCounter(&last);
        if (out.frames++ == 0) first = last;
        winrt::com_ptr<IMFMediaBuffer> buffer;
        RETURN_IF(sample->ConvertToContiguousBuffer(buffer.put()));
        BYTE* data = nullptr;
        DWORD size = 0;
        RETURN_IF(buffer->Lock(&data, nullptr, &size));
        uint64_t hash = 14695981039346656037ull;
        for (DWORD i = 0; i < size; i += 13) hash = (hash ^ data[i]) * 1099511628211ull;
        if (out.frames > 1 && hash != previous) ++out.changed;
        previous = hash;
        if (out.frames == frames) out.last.assign(data, data + size);
        buffer->Unlock();
    }
    if (frames > 1) out.fps = (frames - 1) * double(frequency.QuadPart) / double(last.QuadPart - first.QuadPart);
    return S_OK;
}
