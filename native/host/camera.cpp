#include <initguid.h>
#include "camera.h"
#include <ks.h>
#include <ksmedia.h>
#include <algorithm>
#include <cwctype>

namespace {
constexpr wchar_t kFriendlyName[] = L"Câmera Virtual";

std::wstring Lower(std::wstring text) {
    std::transform(text.begin(), text.end(), text.begin(), [](wchar_t c) { return std::towlower(c); });
    return text;
}
}  // namespace

bool Camera::IsRegistered() {
    const std::wstring key = std::wstring(L"Software\\Classes\\CLSID\\") + kSourceClsidText + L"\\InprocServer32";
    wchar_t path[MAX_PATH]{};
    DWORD size = sizeof(path);
    return RegGetValueW(HKEY_LOCAL_MACHINE, key.c_str(), nullptr, RRF_RT_REG_SZ, nullptr, path, &size) == ERROR_SUCCESS &&
           GetFileAttributesW(path) != INVALID_FILE_ATTRIBUTES;
}

HRESULT Camera::Start(uint32_t width, uint32_t height, uint32_t fps, const uint8_t* nv12, size_t size,
                      const char** stage) {
    Stop();
    *stage = "formato";
    if (!IsValidFormat(width, height, fps) || size != Nv12Size(width, height)) return E_INVALIDARG;
    *stage = "quadro";
    RETURN_IF(writer_.Create(width, height));
    RETURN_IF(writer_.Write(nv12, size));

    *stage = "criar";
    HRESULT hr = MFCreateVirtualCamera(MFVirtualCameraType_SoftwareCameraSource, MFVirtualCameraLifetime_Session,
                                       MFVirtualCameraAccess_CurrentUser, kFriendlyName, kSourceClsidText,
                                       nullptr, 0, camera_.put());
    if (SUCCEEDED(hr)) hr = camera_->SetString(CAMERA_ATTR_FRAME_PATH, writer_.Path().c_str());
    if (SUCCEEDED(hr)) hr = camera_->SetUINT32(CAMERA_ATTR_WIDTH, width);
    if (SUCCEEDED(hr)) hr = camera_->SetUINT32(CAMERA_ATTR_HEIGHT, height);
    if (SUCCEEDED(hr)) hr = camera_->SetUINT32(CAMERA_ATTR_FPS, fps);
    if (SUCCEEDED(hr)) {
        *stage = "iniciar";
        hr = camera_->Start(nullptr);
    }
    if (SUCCEEDED(hr)) {
        active_ = true;
        *stage = "verificar";
        hr = CheckSource();
    }
    if (FAILED(hr)) {
        Stop();
        return hr;
    }
    Watch();
    return S_OK;
}

// Abre a fonte uma vez: detecta DLL ausente, bloqueada ou inacessível ao serviço logo no início.
HRESULT Camera::CheckSource() {
    winrt::com_ptr<IMFMediaSource> source;
    winrt::com_ptr<IMFPresentationDescriptor> descriptor;
    RETURN_IF(camera_->GetMediaSource(source.put()));
    const HRESULT hr = source->CreatePresentationDescriptor(descriptor.put());
    source->Shutdown();
    return hr;
}

void Camera::Watch() {
    wchar_t* link = nullptr;
    UINT32 length = 0;
    if (FAILED(camera_->GetAllocatedString(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, &link, &length)))
        return;
    link_ = Lower(std::wstring(link, length));
    CoTaskMemFree(link);
    CM_NOTIFY_FILTER filter{};
    filter.cbSize = sizeof(filter);
    filter.FilterType = CM_NOTIFY_FILTER_TYPE_DEVICEINTERFACE;
    filter.u.DeviceInterface.ClassGuid = KSCATEGORY_VIDEO_CAMERA;
    CM_Register_Notification(&filter, this, OnDevice, &notification_);
}

DWORD CALLBACK Camera::OnDevice(HCMNOTIFICATION, PVOID context, CM_NOTIFY_ACTION action,
                                PCM_NOTIFY_EVENT_DATA data, DWORD) {
    auto* self = static_cast<Camera*>(context);
    if (action != CM_NOTIFY_ACTION_DEVICEINTERFACEREMOVAL || !self->active_) return ERROR_SUCCESS;
    // O prefixo varia entre \\?\ e \??\; compara só o que vem depois dele.
    const std::wstring removed = Lower(data->u.DeviceInterface.SymbolicLink);
    if (removed.size() > 4 && self->link_.size() > 4 && removed.substr(4) == self->link_.substr(4))
        self->onRemoved_();
    return ERROR_SUCCESS;
}

void Camera::Stop() {
    active_ = false;
    if (notification_) CM_Unregister_Notification(notification_);
    notification_ = nullptr;
    if (camera_) {
        camera_->Remove();
        camera_->Shutdown();
        camera_ = nullptr;
    }
    writer_.Close();
}
