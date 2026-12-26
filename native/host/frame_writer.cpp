#include "frame_writer.h"
#include <objbase.h>
#include <winrt/base.h>
#include <sddl.h>
#include <cstring>
#include <vector>

namespace {
// Só o usuário atual (escrita) e as contas de serviço da câmera (leitura) abrem o arquivo.
HRESULT BuildSecurity(PSECURITY_DESCRIPTOR* descriptor) {
    winrt::handle token;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, token.put()))
        return HRESULT_FROM_WIN32(GetLastError());
    DWORD size = 0;
    GetTokenInformation(token.get(), TokenUser, nullptr, 0, &size);
    std::vector<BYTE> data(size);
    if (!GetTokenInformation(token.get(), TokenUser, data.data(), size, &size))
        return HRESULT_FROM_WIN32(GetLastError());
    wchar_t* sid = nullptr;
    if (!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(data.data())->User.Sid, &sid))
        return HRESULT_FROM_WIN32(GetLastError());
    const std::wstring sddl =
        L"D:P(A;;FA;;;" + std::wstring(sid) + L")(A;;FR;;;LS)(A;;FR;;;SY)";
    LocalFree(sid);
    return ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1,
                                                                descriptor, nullptr)
               ? S_OK
               : HRESULT_FROM_WIN32(GetLastError());
}
}  // namespace

HRESULT FrameWriter::Create(uint32_t width, uint32_t height) {
    Close();
    wchar_t folder[MAX_PATH + 1];
    if (!GetTempPathW(ARRAYSIZE(folder), folder)) return HRESULT_FROM_WIN32(GetLastError());
    GUID id;
    RETURN_IF(CoCreateGuid(&id));
    path_ = std::wstring(folder) + L"camera-virtual-" + std::wstring(winrt::to_hstring(id)) + L".frame";

    PSECURITY_DESCRIPTOR descriptor = nullptr;
    RETURN_IF(BuildSecurity(&descriptor));
    SECURITY_ATTRIBUTES attributes{sizeof(attributes), descriptor, FALSE};
    // TEMPORARY mantém o conteúdo em cache; DELETE_ON_CLOSE apaga até se o processo travar.
    file_ = CreateFileW(path_.c_str(), GENERIC_READ | GENERIC_WRITE | DELETE,
                        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, &attributes,
                        CREATE_NEW, FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
    const DWORD error = GetLastError();
    LocalFree(descriptor);
    if (file_ == INVALID_HANDLE_VALUE) return HRESULT_FROM_WIN32(error);

    const size_t size = SharedFrameSize(width, height);
    mapping_ = CreateFileMappingW(file_, nullptr, PAGE_READWRITE, 0, static_cast<DWORD>(size), nullptr);
    if (mapping_) header_ = static_cast<SharedFrameHeader*>(MapViewOfFile(mapping_, FILE_MAP_WRITE, 0, 0, size));
    if (!header_) {
        const HRESULT hr = HRESULT_FROM_WIN32(GetLastError());
        Close();
        return hr;
    }
    header_->version = kFrameVersion;
    header_->width = width;
    header_->height = height;
    header_->sequence = 0;
    MemoryBarrier();
    header_->magic = kFrameMagic;
    return S_OK;
}

HRESULT FrameWriter::Write(const uint8_t* nv12, size_t size) {
    if (!header_) return E_NOT_VALID_STATE;
    const size_t expected = Nv12Size(header_->width, header_->height);
    if (size != expected) return E_INVALIDARG;
    const LONG64 next = header_->sequence + 1;
    memcpy(reinterpret_cast<uint8_t*>(header_ + 1) + (next & 1) * expected, nv12, expected);
    WriteRelease64(&header_->sequence, next);
    return S_OK;
}

void FrameWriter::Close() {
    if (header_) UnmapViewOfFile(header_);
    if (mapping_) CloseHandle(mapping_);
    if (file_ != INVALID_HANDLE_VALUE) CloseHandle(file_);
    header_ = nullptr;
    mapping_ = nullptr;
    file_ = INVALID_HANDLE_VALUE;
}
