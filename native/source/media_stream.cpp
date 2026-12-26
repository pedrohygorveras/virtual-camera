#include "media_stream.h"

namespace {
HRESULT CreateType(const GUID& subtype, const CameraConfig& c, IMFMediaType** out) {
    winrt::com_ptr<IMFMediaType> type;
    const bool nv12 = subtype == MFVideoFormat_NV12;
    const uint32_t stride = nv12 ? c.width : c.width * 2;
    const uint32_t size = nv12 ? c.width * c.height * 3 / 2 : c.width * c.height * 2;
    RETURN_IF(MFCreateMediaType(type.put()));
    RETURN_IF(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video));
    RETURN_IF(type->SetGUID(MF_MT_SUBTYPE, subtype));
    RETURN_IF(type->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive));
    RETURN_IF(type->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE));
    RETURN_IF(type->SetUINT32(MF_MT_FIXED_SIZE_SAMPLES, TRUE));
    RETURN_IF(type->SetUINT32(MF_MT_DEFAULT_STRIDE, stride));
    RETURN_IF(type->SetUINT32(MF_MT_SAMPLE_SIZE, size));
    RETURN_IF(type->SetUINT32(MF_MT_AVG_BITRATE, size * 8 * c.fps));
    // BT.601 em faixa limitada: é o que os programas supõem de uma webcam comum.
    RETURN_IF(type->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT601));
    RETURN_IF(type->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235));
    RETURN_IF(MFSetAttributeSize(type.get(), MF_MT_FRAME_SIZE, c.width, c.height));
    RETURN_IF(MFSetAttributeRatio(type.get(), MF_MT_FRAME_RATE, c.fps, 1));
    RETURN_IF(MFSetAttributeRatio(type.get(), MF_MT_FRAME_RATE_RANGE_MIN, c.fps, 1));
    RETURN_IF(MFSetAttributeRatio(type.get(), MF_MT_FRAME_RATE_RANGE_MAX, c.fps, 1));
    RETURN_IF(MFSetAttributeRatio(type.get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1));
    *out = type.detach();
    return S_OK;
}
}  // namespace

MediaStream::~MediaStream() { StopWorker(); }

HRESULT MediaStream::Initialize(IMFMediaSource* parent, const CameraConfig& config) {
    parent_.copy_from(parent);
    fps_ = config.fps;
    reader_ = std::make_unique<FrameReader>(config.framePath, config.width, config.height);
    RETURN_IF(MFCreateEventQueue(queue_.put()));

    RETURN_IF(MFCreateAttributes(attributes_.put(), 4));
    RETURN_IF(attributes_->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE));
    RETURN_IF(attributes_->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0));
    RETURN_IF(attributes_->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, 1));
    RETURN_IF(attributes_->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES,
                                     MFFrameSourceTypes_Color));

    winrt::com_ptr<IMFMediaType> nv12, yuy2;
    RETURN_IF(CreateType(MFVideoFormat_NV12, config, nv12.put()));
    RETURN_IF(CreateType(MFVideoFormat_YUY2, config, yuy2.put()));
    IMFMediaType* types[] = {nv12.get(), yuy2.get()};
    RETURN_IF(MFCreateStreamDescriptor(0, ARRAYSIZE(types), types, descriptor_.put()));
    RETURN_IF(attributes_->CopyAllItems(descriptor_.get()));
    winrt::com_ptr<IMFMediaTypeHandler> handler;
    RETURN_IF(descriptor_->GetMediaTypeHandler(handler.put()));
    return handler->SetCurrentMediaType(types[0]);
}

HRESULT MediaStream::Start(IMFMediaType* type) {
    std::lock_guard control(controlLock_);
    StopWorker();
    GUID subtype = MFVideoFormat_NV12;
    if (type) RETURN_IF(type->GetGUID(MF_MT_SUBTYPE, &subtype));
    if (subtype != MFVideoFormat_NV12 && subtype != MFVideoFormat_YUY2)
        return MF_E_INVALIDMEDIATYPE;
    {
        std::lock_guard guard(lock_);
        if (shutdown_) return MF_E_SHUTDOWN;
        subtype_ = subtype;
        requests_.clear();
        running_ = true;
        state_ = MF_STREAM_STATE_RUNNING;
    }
    try {
        worker_ = std::thread([this] { Run(); });
    } catch (...) {
        std::lock_guard guard(lock_);
        running_ = false;
        state_ = MF_STREAM_STATE_STOPPED;
        return E_OUTOFMEMORY;
    }
    return queue_->QueueEventParamVar(MEStreamStarted, GUID_NULL, S_OK, nullptr);
}

void MediaStream::StopWorker() {
    {
        std::lock_guard guard(lock_);
        running_ = false;
        requests_.clear();
    }
    wake_.notify_all();
    if (worker_.joinable()) worker_.join();
}

HRESULT MediaStream::StopStreaming() {
    std::lock_guard control(controlLock_);
    StopWorker();
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    state_ = MF_STREAM_STATE_STOPPED;
    return queue_->QueueEventParamVar(MEStreamStopped, GUID_NULL, S_OK, nullptr);
}

void MediaStream::ShutdownStream() {
    std::lock_guard control(controlLock_);
    StopWorker();
    std::lock_guard guard(lock_);
    shutdown_ = true;
    if (queue_) queue_->Shutdown();
    parent_ = nullptr;
}

// Entrega um quadro por intervalo. A thread só existe durante a transmissão e dorme
// entre um quadro e outro.
void MediaStream::Run() {
    winrt::handle timer(CreateWaitableTimerExW(
        nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS));
    if (!timer) timer.attach(CreateWaitableTimerExW(nullptr, nullptr, 0, TIMER_ALL_ACCESS));

    const LONGLONG interval = 10'000'000 / fps_;
    LONGLONG due = MFGetSystemTime();
    for (;;) {
        winrt::com_ptr<IUnknown> token;
        {
            std::unique_lock guard(lock_);
            wake_.wait(guard, [this] { return !running_ || !requests_.empty(); });
            if (!running_) return;
            token = std::move(requests_.front());
            requests_.pop_front();
        }
        const LONGLONG now = MFGetSystemTime();
        if (due > now && timer) {
            LARGE_INTEGER wait{};
            wait.QuadPart = now - due;  // negativo = relativo
            if (SetWaitableTimer(timer.get(), &wait, 0, nullptr, nullptr, FALSE))
                WaitForSingleObject(timer.get(), 200);
        } else if (now - due > interval) {
            due = now;  // o consumidor atrasou: não acumula quadros para compensar
        }
        due += interval;

        const HRESULT hr = Deliver(token.get(), MFGetSystemTime());
        if (FAILED(hr)) {
            if (hr != MF_E_SHUTDOWN) queue_->QueueEventParamVar(MEError, GUID_NULL, hr, nullptr);
            return;
        }
    }
}

HRESULT MediaStream::Deliver(IUnknown* token, LONGLONG time) {
    winrt::com_ptr<IMFMediaBuffer> buffer;
    winrt::com_ptr<IMFSample> sample;
    RETURN_IF(reader_->GetBuffer(subtype_, buffer.put()));
    RETURN_IF(MFCreateSample(sample.put()));
    RETURN_IF(sample->AddBuffer(buffer.get()));
    RETURN_IF(sample->SetSampleTime(time));
    RETURN_IF(sample->SetSampleDuration(10'000'000 / fps_));
    if (token) RETURN_IF(sample->SetUnknown(MFSampleExtension_Token, token));
    return queue_->QueueEventParamUnk(MEMediaSample, GUID_NULL, S_OK, sample.get());
}

STDMETHODIMP MediaStream::RequestSample(IUnknown* token) noexcept {
    try {
        std::lock_guard guard(lock_);
        if (shutdown_) return MF_E_SHUTDOWN;
        if (!running_) return MF_E_INVALIDREQUEST;
        winrt::com_ptr<IUnknown> item;
        item.copy_from(token);
        requests_.push_back(std::move(item));
    } catch (...) {
        return E_OUTOFMEMORY;
    }
    wake_.notify_one();
    return S_OK;
}

STDMETHODIMP MediaStream::SetStreamState(MF_STREAM_STATE state) noexcept {
    MF_STREAM_STATE current;
    RETURN_IF(GetStreamState(&current));
    if (state == current) return S_OK;
    switch (state) {
        case MF_STREAM_STATE_RUNNING: {
            winrt::com_ptr<IMFMediaTypeHandler> handler;
            winrt::com_ptr<IMFMediaType> type;
            RETURN_IF(descriptor_->GetMediaTypeHandler(handler.put()));
            RETURN_IF(handler->GetCurrentMediaType(type.put()));
            return Start(type.get());
        }
        case MF_STREAM_STATE_STOPPED:
            return StopStreaming();
        default:
            return MF_E_INVALID_STATE_TRANSITION;  // câmera ao vivo não pausa
    }
}

STDMETHODIMP MediaStream::GetStreamState(MF_STREAM_STATE* state) noexcept {
    if (!state) return E_POINTER;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    *state = state_;
    return S_OK;
}

STDMETHODIMP MediaStream::GetMediaSource(IMFMediaSource** out) noexcept {
    if (!out) return E_POINTER;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    parent_.copy_to(out);
    return S_OK;
}

STDMETHODIMP MediaStream::GetStreamDescriptor(IMFStreamDescriptor** out) noexcept {
    if (!out) return E_POINTER;
    std::lock_guard guard(lock_);
    if (shutdown_) return MF_E_SHUTDOWN;
    descriptor_.copy_to(out);
    return S_OK;
}

STDMETHODIMP MediaStream::BeginGetEvent(IMFAsyncCallback* c, IUnknown* s) noexcept {
    return queue_->BeginGetEvent(c, s);
}
STDMETHODIMP MediaStream::EndGetEvent(IMFAsyncResult* r, IMFMediaEvent** e) noexcept {
    return queue_->EndGetEvent(r, e);
}
STDMETHODIMP MediaStream::GetEvent(DWORD flags, IMFMediaEvent** e) noexcept {
    return queue_->GetEvent(flags, e);
}
STDMETHODIMP MediaStream::QueueEvent(MediaEventType t, REFGUID x, HRESULT s,
                                     const PROPVARIANT* v) noexcept {
    return queue_->QueueEventParamVar(t, x, s, v);
}

// Nenhum controle de hardware (foco, exposição etc.) é oferecido.
STDMETHODIMP MediaStream::KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG* b) noexcept {
    if (b) *b = 0;
    return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
}
STDMETHODIMP MediaStream::KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG* b) noexcept {
    if (b) *b = 0;
    return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
}
STDMETHODIMP MediaStream::KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG* b) noexcept {
    if (b) *b = 0;
    return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
}
