#pragma once
#include <initguid.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfvirtualcamera.h>
#include <ks.h>
#include <ksproxy.h>
#include <ksmedia.h>
#include <winrt/base.h>
#include <atomic>
#include <mutex>
#include <string>
#include "hresult.h"
#include "shared_frame.h"

// O C++/WinRT só responde pelas interfaces listadas; aqui entram também as interfaces-base.
template <>
inline bool winrt::is_guid_of<IMFMediaSourceEx>(guid const& id) noexcept {
    return is_guid_of<IMFMediaSourceEx, IMFMediaSource, IMFMediaEventGenerator>(id);
}
template <>
inline bool winrt::is_guid_of<IMFMediaStream2>(guid const& id) noexcept {
    return is_guid_of<IMFMediaStream2, IMFMediaStream, IMFMediaEventGenerator>(id);
}
template <>
inline bool winrt::is_guid_of<IMFActivate>(guid const& id) noexcept {
    return is_guid_of<IMFActivate, IMFAttributes>(id);
}

struct CameraConfig {
    std::wstring framePath;
    uint32_t width = 1280;
    uint32_t height = 720;
    uint32_t fps = 30;
};

class MediaStream;

class MediaSource : public winrt::implements<MediaSource, IMFMediaSourceEx, IMFGetService, IKsControl,
                                             IMFSampleAllocatorControl> {
public:
    HRESULT Initialize(const CameraConfig& config, IMFAttributes* activateAttributes);

    // IMFMediaEventGenerator
    STDMETHODIMP BeginGetEvent(IMFAsyncCallback* callback, IUnknown* state) noexcept override;
    STDMETHODIMP EndGetEvent(IMFAsyncResult* result, IMFMediaEvent** event) noexcept override;
    STDMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** event) noexcept override;
    STDMETHODIMP QueueEvent(MediaEventType type, REFGUID extended, HRESULT status,
                            const PROPVARIANT* value) noexcept override;
    // IMFMediaSource
    STDMETHODIMP CreatePresentationDescriptor(IMFPresentationDescriptor** out) noexcept override;
    STDMETHODIMP GetCharacteristics(DWORD* out) noexcept override;
    STDMETHODIMP Pause() noexcept override;
    STDMETHODIMP Shutdown() noexcept override;
    STDMETHODIMP Start(IMFPresentationDescriptor* descriptor, const GUID* timeFormat,
                       const PROPVARIANT* position) noexcept override;
    STDMETHODIMP Stop() noexcept override;
    // IMFMediaSourceEx
    STDMETHODIMP GetSourceAttributes(IMFAttributes** out) noexcept override;
    STDMETHODIMP GetStreamAttributes(DWORD id, IMFAttributes** out) noexcept override;
    STDMETHODIMP SetD3DManager(IUnknown* manager) noexcept override;
    // IMFGetService
    STDMETHODIMP GetService(REFGUID service, REFIID riid, void** out) noexcept override;
    // IKsControl
    STDMETHODIMP KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG* bytes) noexcept override;
    STDMETHODIMP KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG* bytes) noexcept override;
    STDMETHODIMP KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG* bytes) noexcept override;
    // IMFSampleAllocatorControl
    STDMETHODIMP SetDefaultAllocator(DWORD streamId, IUnknown* allocator) noexcept override;
    STDMETHODIMP GetAllocatorUsage(DWORD streamId, DWORD* inputStreamId,
                                   MFSampleAllocatorUsage* usage) noexcept override;

private:
    std::mutex lock_;
    bool shutdown_ = false;
    bool streamAnnounced_ = false;
    winrt::com_ptr<IMFMediaEventQueue> queue_;
    winrt::com_ptr<IMFAttributes> attributes_;
    winrt::com_ptr<IMFPresentationDescriptor> descriptor_;
    winrt::com_ptr<MediaStream> stream_;
};
