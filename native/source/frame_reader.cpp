#include "frame_reader.h"
#include <cstring>

FrameReader::FrameReader(std::wstring path, uint32_t width, uint32_t height)
    : path_(std::move(path)), width_(width), height_(height) {}

FrameReader::~FrameReader() { Close(); }

void FrameReader::Close() {
    if (header_) UnmapViewOfFile(header_);
    if (mapping_) CloseHandle(mapping_);
    if (file_ != INVALID_HANDLE_VALUE) CloseHandle(file_);
    header_ = nullptr;
    mapping_ = nullptr;
    file_ = INVALID_HANDLE_VALUE;
}

bool FrameReader::TryOpen() {
    if (header_) return true;
    if (path_.empty() || GetTickCount64() < nextOpen_) return false;
    nextOpen_ = GetTickCount64() + 500;  // evita tentar abrir o arquivo a cada quadro

    file_ = CreateFileW(path_.c_str(), GENERIC_READ,
                        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
                        OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file_ == INVALID_HANDLE_VALUE) return false;

    LARGE_INTEGER size{};
    if (GetFileSizeEx(file_, &size) &&
        static_cast<uint64_t>(size.QuadPart) >= SharedFrameSize(width_, height_)) {
        mapping_ = CreateFileMappingW(file_, nullptr, PAGE_READONLY, 0, 0, nullptr);
        if (mapping_) {
            header_ = static_cast<const SharedFrameHeader*>(
                MapViewOfFile(mapping_, FILE_MAP_READ, 0, 0, SharedFrameSize(width_, height_)));
        }
    }
    if (!header_ || header_->magic != kFrameMagic || header_->version != kFrameVersion ||
        header_->width != width_ || header_->height != height_) {
        Close();
        return false;
    }
    return true;
}

HRESULT FrameReader::BuildNeutral() {
    winrt::com_ptr<IMFMediaBuffer> buffer;
    const DWORD size = static_cast<DWORD>(Nv12Size(width_, height_));
    RETURN_IF(MFCreateMemoryBuffer(size, buffer.put()));
    BYTE* data = nullptr;
    RETURN_IF(buffer->Lock(&data, nullptr, nullptr));
    const size_t luma = size_t(width_) * height_;
    memset(data, 0x1E, luma);  // cinza escuro
    memset(data + luma, 0x80, luma / 2);
    buffer->Unlock();
    RETURN_IF(buffer->SetCurrentLength(size));
    nv12_ = buffer;
    sequence_ = 0;
    output_ = nullptr;
    return S_OK;
}

HRESULT FrameReader::Refresh() {
    const LONG64 published = TryOpen() ? ReadAcquire64(&header_->sequence) : 0;
    if (nv12_ && published == sequence_) return S_OK;
    // Sem quadro publicado: mantém o último válido ou mostra a imagem neutra.
    if (published == 0) return nv12_ ? S_OK : BuildNeutral();

    const size_t size = Nv12Size(width_, height_);
    winrt::com_ptr<IMFMediaBuffer> buffer;
    RETURN_IF(MFCreateMemoryBuffer(static_cast<DWORD>(size), buffer.put()));
    BYTE* data = nullptr;
    RETURN_IF(buffer->Lock(&data, nullptr, nullptr));
    LONG64 current = published;
    bool consistent = false;
    for (int attempt = 0; attempt < 4 && !consistent; ++attempt) {
        const auto* slots = reinterpret_cast<const uint8_t*>(header_ + 1);
        memcpy(data, slots + (current & 1) * size, size);
        MemoryBarrier();
        // O espaço copiado só volta a ser escrito depois que a sequência avança.
        const LONG64 after = ReadAcquire64(&header_->sequence);
        consistent = after == current;
        if (!consistent) current = after;
    }
    buffer->Unlock();
    if (!consistent && nv12_) return S_OK;  // tenta de novo no próximo quadro
    RETURN_IF(buffer->SetCurrentLength(static_cast<DWORD>(size)));
    nv12_ = buffer;
    sequence_ = consistent ? current : -1;
    output_ = nullptr;
    return S_OK;
}

HRESULT FrameReader::Build(const uint8_t* nv12, const GUID& subtype, IMFMediaBuffer** out) const {
    if (subtype != MFVideoFormat_YUY2) return MF_E_INVALIDMEDIATYPE;
    winrt::com_ptr<IMFMediaBuffer> buffer;
    const DWORD size = width_ * height_ * 2;
    RETURN_IF(MFCreateMemoryBuffer(size, buffer.put()));
    BYTE* data = nullptr;
    RETURN_IF(buffer->Lock(&data, nullptr, nullptr));
    const uint8_t* uv = nv12 + size_t(width_) * height_;
    for (uint32_t y = 0; y < height_; ++y) {
        const uint8_t* lumaRow = nv12 + size_t(y) * width_;
        const uint8_t* chromaRow = uv + size_t(y / 2) * width_;
        for (uint32_t x = 0; x < width_; x += 2) {
            *data++ = lumaRow[x];
            *data++ = chromaRow[x];
            *data++ = lumaRow[x + 1];
            *data++ = chromaRow[x + 1];
        }
    }
    buffer->Unlock();
    RETURN_IF(buffer->SetCurrentLength(size));
    *out = buffer.detach();
    return S_OK;
}

HRESULT FrameReader::GetBuffer(const GUID& subtype, IMFMediaBuffer** buffer) {
    RETURN_IF(Refresh());
    if (subtype == MFVideoFormat_NV12) {
        nv12_.copy_to(buffer);
        return S_OK;
    }
    if (!output_ || subtype_ != subtype) {
        output_ = nullptr;
        BYTE* data = nullptr;
        RETURN_IF(nv12_->Lock(&data, nullptr, nullptr));
        const HRESULT hr = Build(data, subtype, output_.put());
        nv12_->Unlock();
        RETURN_IF(hr);
        subtype_ = subtype;
    }
    output_.copy_to(buffer);
    return S_OK;
}
