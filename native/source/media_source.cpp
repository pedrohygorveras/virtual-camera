#include "media_source.h"
#include "media_stream.h"

HRESULT MediaSource::Initialize(const CameraConfig& config, IMFAttributes* activateAttributes) {
    RETURN_IF(MFCreateAttributes(attributes_.put(), 4));
    if (activateAttributes) RETURN_IF(activateAttributes->CopyAllItems(attributes_.get()));

    // Perfil legado: programas sem suporte a perfis de sensor enxergam o fluxo normalmente.
    winrt::com_ptr<IMFSensorProfileCollection> profiles;
    winrt::com_ptr<IMFSensorProfile> profile;
    RETURN_IF(MFCreateSensorProfileCollection(profiles.put()));
    RETURN_IF(MFCreateSensorProfile(KSCAMERAPROFILE_Legacy, 0, nullptr, profile.put()));
    RETURN_IF(profile->AddProfileFilter(0, L"((RES==;FRT<=60,1;SUT==))"));
    RETURN_IF(profiles->AddProfile(profile.get()));
    RETURN_IF(attributes_->SetUnknown(MF_DEVICEMFT_SENSORPROFILE_COLLECTION, profiles.get()));

    RETURN_IF(MFCreateEventQueue(queue_.put()));
    auto stream = winrt::make_self<MediaStream>();
    RETURN_IF(stream->Initialize(this, config));
    stream_ = stream;

    winrt::com_ptr<IMFStreamDescriptor> descriptor;
    RETURN_IF(stream_->GetStreamDescriptor(descriptor.put()));
    IMFStreamDescriptor* list[] = {descriptor.get()};
    RETURN_IF(MFCreatePresentationDescriptor(1, list, descriptor_.put()));
    return descriptor_->SelectStream(0);
}

STDMETHODIMP MediaSource::Start(IMFPresentationDescriptor* descriptor, const GUID* timeFormat,
                                const PROPVARIANT* position) noexcept {
    if (!descriptor || !position) return E_INVALIDARG;
    if (timeFormat && *timeFormat != GUID_NULL) return MF_E_UNSUPPORTED_TIME_FORMAT;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;

    DWORD count = 0;
    RETURN_IF(descriptor->GetStreamDescriptorCount(&count));
    if (count != 1) return E_INVALIDARG;
    BOOL selected = FALSE;
    winrt::com_ptr<IMFStreamDescriptor> chosen;
    RETURN_IF(descriptor->GetStreamDescriptorByIndex(0, &selected, chosen.put()));

    if (selected) {
        winrt::com_ptr<IMFMediaTypeHandler> handler;
        winrt::com_ptr<IMFMediaType> type;
        RETURN_IF(chosen->GetMediaTypeHandler(handler.put()));
        RETURN_IF(handler->GetCurrentMediaType(type.put()));
        winrt::com_ptr<IUnknown> stream;
        RETURN_IF(stream_->QueryInterface(IID_PPV_ARGS(stream.put())));
        RETURN_IF(queue_->QueueEventParamUnk(streamAnnounced_ ? MEUpdatedStream : MENewStream,
                                             GUID_NULL, S_OK, stream.get()));
        streamAnnounced_ = true;
        RETURN_IF(stream_->Start(type.get()));
    }
    PROPVARIANT time;
    PropVariantInit(&time);
    time.vt = VT_I8;
    time.hVal.QuadPart = MFGetSystemTime();
    return queue_->QueueEventParamVar(MESourceStarted, GUID_NULL, S_OK, &time);
}

STDMETHODIMP MediaSource::Stop() noexcept {
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    RETURN_IF(stream_->StopStreaming());
    return queue_->QueueEventParamVar(MESourceStopped, GUID_NULL, S_OK, nullptr);
}

STDMETHODIMP MediaSource::Pause() noexcept { return MF_E_INVALID_STATE_TRANSITION; }

STDMETHODIMP MediaSource::Shutdown() noexcept {
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    shutdown_ = true;
    if (stream_) stream_->ShutdownStream();
    if (queue_) queue_->Shutdown();
    return S_OK;
}

STDMETHODIMP MediaSource::CreatePresentationDescriptor(IMFPresentationDescriptor** out) noexcept {
    if (!out) return E_POINTER;
    std::lock_guard guard(lock_);
    return shutdown_ ? MF_E_SHUTDOWN : descriptor_->Clone(out);
}

STDMETHODIMP MediaSource::GetCharacteristics(DWORD* out) noexcept {
    if (!out) return E_POINTER;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    *out = MFMEDIASOURCE_IS_LIVE;
    return S_OK;
}

STDMETHODIMP MediaSource::GetSourceAttributes(IMFAttributes** out) noexcept {
    if (!out) return E_POINTER;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    attributes_.copy_to(out);
    return S_OK;
}

STDMETHODIMP MediaSource::GetStreamAttributes(DWORD id, IMFAttributes** out) noexcept {
    if (!out) return E_POINTER;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    if (id != 0) return MF_E_INVALIDSTREAMNUMBER;
    *out = stream_->Attributes();
    (*out)->AddRef();
    return S_OK;
}

// Os quadros são gerados em memória comum; o Frame Server faz a cópia para a GPU se precisar.
STDMETHODIMP MediaSource::SetD3DManager(IUnknown*) noexcept { return S_OK; }

STDMETHODIMP MediaSource::GetService(REFGUID, REFIID, void** out) noexcept {
    if (out) *out = nullptr;
    return MF_E_UNSUPPORTED_SERVICE;
}

STDMETHODIMP MediaSource::SetDefaultAllocator(DWORD, IUnknown*) noexcept { return S_OK; }

STDMETHODIMP MediaSource::GetAllocatorUsage(DWORD streamId, DWORD* inputStreamId,
                                            MFSampleAllocatorUsage* usage) noexcept {
    if (!inputStreamId || !usage) return E_POINTER;
    if (streamId != 0) return MF_E_INVALIDSTREAMNUMBER;
    *inputStreamId = streamId;
    *usage = MFSampleAllocatorUsage_UsesCustomAllocator;
    return S_OK;
}

STDMETHODIMP MediaSource::BeginGetEvent(IMFAsyncCallback* c, IUnknown* s) noexcept {
    return queue_->BeginGetEvent(c, s);
}
STDMETHODIMP MediaSource::EndGetEvent(IMFAsyncResult* r, IMFMediaEvent** e) noexcept {
    return queue_->EndGetEvent(r, e);
}
STDMETHODIMP MediaSource::GetEvent(DWORD flags, IMFMediaEvent** e) noexcept {
    return queue_->GetEvent(flags, e);
}
STDMETHODIMP MediaSource::QueueEvent(MediaEventType t, REFGUID x, HRESULT s,
                                     const PROPVARIANT* v) noexcept {
    return queue_->QueueEventParamVar(t, x, s, v);
}
STDMETHODIMP MediaSource::KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG* b) noexcept {
    if (b) *b = 0;
    return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
}
STDMETHODIMP MediaSource::KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG* b) noexcept {
    if (b) *b = 0;
    return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
}
STDMETHODIMP MediaSource::KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG* b) noexcept {
    if (b) *b = 0;
    return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
}
