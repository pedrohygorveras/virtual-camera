#include "media_stream.h"
#include <new>

namespace {
HMODULE g_module = nullptr;
std::atomic<long> g_locks{0};

CameraConfig ReadConfig(IMFAttributes* attributes) {
    CameraConfig config;
    wchar_t* path = nullptr;
    UINT32 length = 0;
    if (SUCCEEDED(attributes->GetAllocatedString(CAMERA_ATTR_FRAME_PATH, &path, &length))) {
        config.framePath.assign(path, length);
        CoTaskMemFree(path);
    }
    const uint32_t width = MFGetAttributeUINT32(attributes, CAMERA_ATTR_WIDTH, 0);
    const uint32_t height = MFGetAttributeUINT32(attributes, CAMERA_ATTR_HEIGHT, 0);
    const uint32_t fps = MFGetAttributeUINT32(attributes, CAMERA_ATTR_FPS, 0);
    if (IsValidFormat(width, height, fps)) {
        config.width = width;
        config.height = height;
        config.fps = fps;
    }
    return config;
}

// O Frame Server cria este objeto pelo CLSID, grava os atributos e chama ActivateObject.
class Activator : public winrt::implements<Activator, IMFActivate> {
public:
    HRESULT Initialize() { return MFCreateAttributes(attributes_.put(), 8); }

    STDMETHODIMP ActivateObject(REFIID riid, void** out) noexcept override try {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (!source_) {
            auto source = winrt::make_self<MediaSource>();
            RETURN_IF(source->Initialize(ReadConfig(attributes_.get()), attributes_.get()));
            source_ = source;
        }
        return source_->QueryInterface(riid, out);
    } catch (...) {
        return winrt::to_hresult();
    }
    STDMETHODIMP ShutdownObject() noexcept override {
        if (source_) source_->Shutdown();
        source_ = nullptr;
        return S_OK;
    }
    STDMETHODIMP DetachObject() noexcept override {
        source_ = nullptr;
        return S_OK;
    }

    // IMFAttributes: tudo delegado ao objeto do Media Foundation.
    STDMETHODIMP GetItem(REFGUID k, PROPVARIANT* v) noexcept override { return attributes_->GetItem(k, v); }
    STDMETHODIMP GetItemType(REFGUID k, MF_ATTRIBUTE_TYPE* t) noexcept override { return attributes_->GetItemType(k, t); }
    STDMETHODIMP CompareItem(REFGUID k, REFPROPVARIANT v, BOOL* r) noexcept override { return attributes_->CompareItem(k, v, r); }
    STDMETHODIMP Compare(IMFAttributes* a, MF_ATTRIBUTES_MATCH_TYPE t, BOOL* r) noexcept override { return attributes_->Compare(a, t, r); }
    STDMETHODIMP GetUINT32(REFGUID k, UINT32* v) noexcept override { return attributes_->GetUINT32(k, v); }
    STDMETHODIMP GetUINT64(REFGUID k, UINT64* v) noexcept override { return attributes_->GetUINT64(k, v); }
    STDMETHODIMP GetDouble(REFGUID k, double* v) noexcept override { return attributes_->GetDouble(k, v); }
    STDMETHODIMP GetGUID(REFGUID k, GUID* v) noexcept override { return attributes_->GetGUID(k, v); }
    STDMETHODIMP GetStringLength(REFGUID k, UINT32* n) noexcept override { return attributes_->GetStringLength(k, n); }
    STDMETHODIMP GetString(REFGUID k, LPWSTR v, UINT32 c, UINT32* n) noexcept override { return attributes_->GetString(k, v, c, n); }
    STDMETHODIMP GetAllocatedString(REFGUID k, LPWSTR* v, UINT32* n) noexcept override { return attributes_->GetAllocatedString(k, v, n); }
    STDMETHODIMP GetBlobSize(REFGUID k, UINT32* n) noexcept override { return attributes_->GetBlobSize(k, n); }
    STDMETHODIMP GetBlob(REFGUID k, UINT8* b, UINT32 c, UINT32* n) noexcept override { return attributes_->GetBlob(k, b, c, n); }
    STDMETHODIMP GetAllocatedBlob(REFGUID k, UINT8** b, UINT32* n) noexcept override { return attributes_->GetAllocatedBlob(k, b, n); }
    STDMETHODIMP GetUnknown(REFGUID k, REFIID i, LPVOID* v) noexcept override { return attributes_->GetUnknown(k, i, v); }
    STDMETHODIMP SetItem(REFGUID k, REFPROPVARIANT v) noexcept override { return attributes_->SetItem(k, v); }
    STDMETHODIMP DeleteItem(REFGUID k) noexcept override { return attributes_->DeleteItem(k); }
    STDMETHODIMP DeleteAllItems() noexcept override { return attributes_->DeleteAllItems(); }
    STDMETHODIMP SetUINT32(REFGUID k, UINT32 v) noexcept override { return attributes_->SetUINT32(k, v); }
    STDMETHODIMP SetUINT64(REFGUID k, UINT64 v) noexcept override { return attributes_->SetUINT64(k, v); }
    STDMETHODIMP SetDouble(REFGUID k, double v) noexcept override { return attributes_->SetDouble(k, v); }
    STDMETHODIMP SetGUID(REFGUID k, REFGUID v) noexcept override { return attributes_->SetGUID(k, v); }
    STDMETHODIMP SetString(REFGUID k, LPCWSTR v) noexcept override { return attributes_->SetString(k, v); }
    STDMETHODIMP SetBlob(REFGUID k, const UINT8* b, UINT32 n) noexcept override { return attributes_->SetBlob(k, b, n); }
    STDMETHODIMP SetUnknown(REFGUID k, IUnknown* v) noexcept override { return attributes_->SetUnknown(k, v); }
    STDMETHODIMP LockStore() noexcept override { return attributes_->LockStore(); }
    STDMETHODIMP UnlockStore() noexcept override { return attributes_->UnlockStore(); }
    STDMETHODIMP GetCount(UINT32* n) noexcept override { return attributes_->GetCount(n); }
    STDMETHODIMP GetItemByIndex(UINT32 i, GUID* k, PROPVARIANT* v) noexcept override { return attributes_->GetItemByIndex(i, k, v); }
    STDMETHODIMP CopyAllItems(IMFAttributes* d) noexcept override { return attributes_->CopyAllItems(d); }

private:
    winrt::com_ptr<IMFAttributes> attributes_;
    winrt::com_ptr<MediaSource> source_;
};

class Factory : public winrt::implements<Factory, IClassFactory> {
public:
    STDMETHODIMP CreateInstance(IUnknown* outer, REFIID riid, void** out) noexcept override try {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (outer) return CLASS_E_NOAGGREGATION;
        auto activator = winrt::make_self<Activator>();
        RETURN_IF(activator->Initialize());
        return activator->QueryInterface(riid, out);
    } catch (...) {
        return winrt::to_hresult();
    }
    STDMETHODIMP LockServer(BOOL lock) noexcept override {
        lock ? ++g_locks : --g_locks;
        return S_OK;
    }
};

std::wstring ClassKey() { return std::wstring(L"Software\\Classes\\CLSID\\") + kSourceClsidText; }

HRESULT SetValue(const std::wstring& key, const wchar_t* name, const std::wstring& value) {
    return HRESULT_FROM_WIN32(RegSetKeyValueW(HKEY_LOCAL_MACHINE, key.c_str(), name, REG_SZ, value.c_str(),
                                              static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t))));
}
}  // namespace

BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        g_module = module;
        DisableThreadLibraryCalls(module);
    }
    return TRUE;
}

STDAPI DllGetClassObject(REFCLSID clsid, REFIID riid, void** out) try {
    if (!out) return E_POINTER;
    *out = nullptr;
    if (clsid != CLSID_CameraVirtualSource) return CLASS_E_CLASSNOTAVAILABLE;
    return winrt::make_self<Factory>()->QueryInterface(riid, out);
} catch (...) {
    return winrt::to_hresult();
}

STDAPI DllCanUnloadNow() {
    return winrt::get_module_lock() == 0 && g_locks == 0 ? S_OK : S_FALSE;
}

// O registro fica em HKLM porque o Frame Server roda como LocalService e não lê o HKCU do usuário.
STDAPI DllRegisterServer() {
    wchar_t path[MAX_PATH];
    const DWORD length = GetModuleFileNameW(g_module, path, MAX_PATH);
    if (length == 0 || length == MAX_PATH) return E_FAIL;
    RETURN_IF(SetValue(ClassKey(), nullptr, L"Câmera Virtual"));
    RETURN_IF(SetValue(ClassKey() + L"\\InprocServer32", nullptr, path));
    return SetValue(ClassKey() + L"\\InprocServer32", L"ThreadingModel", L"Both");
}

STDAPI DllUnregisterServer() {
    const LSTATUS status = RegDeleteTreeW(HKEY_LOCAL_MACHINE, ClassKey().c_str());
    return status == ERROR_FILE_NOT_FOUND ? S_OK : HRESULT_FROM_WIN32(status);
}
