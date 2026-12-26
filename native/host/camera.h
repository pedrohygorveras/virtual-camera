#pragma once
#include <mfapi.h>
#include <mfidl.h>
#include <mfvirtualcamera.h>
#include <cfgmgr32.h>
#include <winrt/base.h>
#include <atomic>
#include <functional>
#include "frame_writer.h"

// Ciclo de vida da câmera virtual no Windows.
class Camera {
public:
    explicit Camera(std::function<void()> onRemoved) : onRemoved_(std::move(onRemoved)) {}
    ~Camera() { Stop(); }

    static bool IsRegistered();
    // `stage` indica em que passo a inicialização falhou.
    HRESULT Start(uint32_t width, uint32_t height, uint32_t fps, const uint8_t* nv12, size_t size,
                  const char** stage);
    HRESULT Update(const uint8_t* nv12, size_t size) { return writer_.Write(nv12, size); }
    void Stop();

private:
    HRESULT CheckSource();
    void Watch();
    static DWORD CALLBACK OnDevice(HCMNOTIFICATION, PVOID context, CM_NOTIFY_ACTION action,
                                   PCM_NOTIFY_EVENT_DATA data, DWORD);

    std::function<void()> onRemoved_;
    FrameWriter writer_;
    winrt::com_ptr<IMFVirtualCamera> camera_;
    std::wstring link_;
    HCMNOTIFICATION notification_ = nullptr;
    std::atomic<bool> active_{false};
};
