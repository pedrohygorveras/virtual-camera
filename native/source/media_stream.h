#pragma once
#include "media_source.h"
#include "frame_reader.h"
#include <condition_variable>
#include <deque>
#include <thread>

class MediaStream : public winrt::implements<MediaStream, IMFMediaStream2, IKsControl> {
public:
    ~MediaStream();
    HRESULT Initialize(IMFMediaSource* parent, const CameraConfig& config);
    HRESULT Start(IMFMediaType* type);
    HRESULT StopStreaming();
    void ShutdownStream();
    IMFAttributes* Attributes() const { return attributes_.get(); }

    STDMETHODIMP BeginGetEvent(IMFAsyncCallback* callback, IUnknown* state) noexcept override;
    STDMETHODIMP EndGetEvent(IMFAsyncResult* result, IMFMediaEvent** event) noexcept override;
    STDMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** event) noexcept override;
    STDMETHODIMP QueueEvent(MediaEventType type, REFGUID extended, HRESULT status,
                            const PROPVARIANT* value) noexcept override;
    STDMETHODIMP GetMediaSource(IMFMediaSource** out) noexcept override;
    STDMETHODIMP GetStreamDescriptor(IMFStreamDescriptor** out) noexcept override;
    STDMETHODIMP RequestSample(IUnknown* token) noexcept override;
    STDMETHODIMP SetStreamState(MF_STREAM_STATE state) noexcept override;
    STDMETHODIMP GetStreamState(MF_STREAM_STATE* state) noexcept override;
    STDMETHODIMP KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG* bytes) noexcept override;
    STDMETHODIMP KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG* bytes) noexcept override;
    STDMETHODIMP KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG* bytes) noexcept override;

private:
    void StopWorker();
    void Run();
    HRESULT Deliver(IUnknown* token, LONGLONG time);

    std::mutex lock_;         // protege estado e fila de pedidos
    std::mutex controlLock_;  // serializa iniciar/parar
    std::condition_variable wake_;
    std::deque<winrt::com_ptr<IUnknown>> requests_;
    std::thread worker_;
    bool running_ = false;
    bool shutdown_ = false;
    MF_STREAM_STATE state_ = MF_STREAM_STATE_STOPPED;
    uint32_t fps_ = 30;
    GUID subtype_ = MFVideoFormat_NV12;
    std::unique_ptr<FrameReader> reader_;
    winrt::com_ptr<IMFMediaSource> parent_;
    winrt::com_ptr<IMFMediaEventQueue> queue_;
    winrt::com_ptr<IMFAttributes> attributes_;
    winrt::com_ptr<IMFStreamDescriptor> descriptor_;
};
