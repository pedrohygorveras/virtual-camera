// Testa a DLL sem registro: carrega direto, como o Frame Server faria, e confere os quadros.
#include "probe_common.h"
#include "../host/frame_writer.h"
#include <atomic>
#include <cmath>
#include <thread>
#include <psapi.h>

namespace {
int g_failures = 0;
void Check(bool ok, const char* name) {
    printf("%s  %s\n", ok ? "OK   " : "FALHA", name);
    if (!ok) ++g_failures;
}

std::vector<uint8_t> Solid(uint32_t w, uint32_t h, uint8_t y, uint8_t u, uint8_t v) {
    std::vector<uint8_t> frame(Nv12Size(w, h), y);
    for (size_t i = size_t(w) * h; i < frame.size(); i += 2) {
        frame[i] = u;
        frame[i + 1] = v;
    }
    return frame;
}

HRESULT Open(HMODULE dll, const wchar_t* path, uint32_t w, uint32_t h, uint32_t fps, IMFMediaSource** source) {
    auto entry = reinterpret_cast<decltype(&DllGetClassObject)>(GetProcAddress(dll, "DllGetClassObject"));
    if (!entry) return E_NOINTERFACE;
    winrt::com_ptr<IClassFactory> factory;
    winrt::com_ptr<IMFActivate> activate;
    RETURN_IF(entry(CLSID_CameraVirtualSource, IID_PPV_ARGS(factory.put())));
    RETURN_IF(factory->CreateInstance(nullptr, IID_PPV_ARGS(activate.put())));
    RETURN_IF(activate->SetString(CAMERA_ATTR_FRAME_PATH, path));
    RETURN_IF(activate->SetUINT32(CAMERA_ATTR_WIDTH, w));
    RETURN_IF(activate->SetUINT32(CAMERA_ATTR_HEIGHT, h));
    RETURN_IF(activate->SetUINT32(CAMERA_ATTR_FPS, fps));
    return activate->ActivateObject(IID_PPV_ARGS(source));
}

size_t PrivateBytes() {
    PROCESS_MEMORY_COUNTERS_EX counters{};
    GetProcessMemoryInfo(GetCurrentProcess(), reinterpret_cast<PROCESS_MEMORY_COUNTERS*>(&counters), sizeof(counters));
    return counters.PrivateUsage;
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
    if (argc < 2) return 2;
    winrt::init_apartment();
    winrt::check_hresult(MFStartup(MF_VERSION));
    HMODULE dll = LoadLibraryW(argv[1]);
    Check(dll != nullptr, "carrega a DLL");
    if (!dll) return 1;

    struct Format { uint32_t w, h; };
    const Format formats[] = {{848, 480}, {640, 480}, {480, 480}, {1280, 720}, {960, 720},
                              {720, 720}, {1920, 1080}, {1440, 1080}, {1080, 1080}};
    char name[160];
    for (const auto& f : formats) {
        for (const GUID& subtype : {MFVideoFormat_NV12, MFVideoFormat_YUY2}) {
            const bool nv12 = subtype == MFVideoFormat_NV12;
            FrameWriter writer;
            winrt::com_ptr<IMFMediaSource> source;
            Reading r;
            const auto frame = Solid(f.w, f.h, 120, 90, 200);
            HRESULT hr = writer.Create(f.w, f.h);
            if (SUCCEEDED(hr)) hr = writer.Write(frame.data(), frame.size());
            if (SUCCEEDED(hr)) hr = Open(dll, writer.Path().c_str(), f.w, f.h, 60, source.put());
            if (SUCCEEDED(hr)) hr = ReadFrames(source.get(), subtype, 5, r);
            const size_t expected = nv12 ? frame.size() : size_t(f.w) * f.h * 2;
            const bool content = r.last.size() == expected &&
                (nv12 ? r.last == frame : (r.last[0] == 120 && r.last[1] == 90 && r.last[3] == 200 && r.last[expected - 1] == 200));
            snprintf(name, sizeof(name), "%ux%u %s conteudo exato (hr=0x%08lX)", f.w, f.h, nv12 ? "NV12" : "YUY2", static_cast<unsigned long>(hr));
            Check(SUCCEEDED(hr) && r.width == f.w && r.height == f.h && content, name);
            if (source) source->Shutdown();
        }
    }
    for (uint32_t fps : {15u, 24u, 30u, 60u}) {
        FrameWriter writer;
        winrt::com_ptr<IMFMediaSource> source;
        Reading r;
        writer.Create(1280, 720);
        HRESULT hr = Open(dll, writer.Path().c_str(), 1280, 720, fps, source.put());
        if (SUCCEEDED(hr)) hr = ReadFrames(source.get(), MFVideoFormat_NV12, static_cast<int>(fps) * 2, r);
        snprintf(name, sizeof(name), "%u FPS pedidos, %.2f medidos", fps, r.fps);
        Check(SUCCEEDED(hr) && std::abs(r.fps - fps) < fps * 0.03, name);
        if (source) source->Shutdown();
    }
    {
        winrt::com_ptr<IMFMediaSource> source;
        Reading r;
        HRESULT hr = Open(dll, L"C:\\nao-existe.frame", 1280, 720, 30, source.put());
        if (SUCCEEDED(hr)) hr = ReadFrames(source.get(), MFVideoFormat_NV12, 3, r);
        Check(SUCCEEDED(hr) && !r.last.empty() && r.last.front() == 0x1E && r.last.back() == 0x80, "imagem neutra sem arquivo de quadro");
        if (source) source->Shutdown();
        Check(source && FAILED(source->Stop()), "recusa uso depois do Shutdown");
    }
    {
        // Troca de imagem com a leitura em andamento; cada quadro lido precisa ser de uma cor só.
        FrameWriter writer;
        writer.Create(1280, 720);
        const auto a = Solid(1280, 720, 60, 60, 60), b = Solid(1280, 720, 180, 180, 180);
        writer.Write(a.data(), a.size());
        winrt::com_ptr<IMFMediaSource> source;
        winrt::com_ptr<IMFSourceReader> reader;
        HRESULT hr = Open(dll, writer.Path().c_str(), 1280, 720, 60, source.put());
        if (SUCCEEDED(hr)) hr = MFCreateSourceReaderFromMediaSource(source.get(), nullptr, reader.put());
        int seenA = 0, seenB = 0, torn = 0;
        std::atomic<bool> done{false};
        std::thread changer([&] {
            for (int i = 0; !done; ++i) {
                writer.Write((i & 1 ? a : b).data(), a.size());
                Sleep(i % 40 < 20 ? 7 : 1);
            }
        });
        const size_t before = PrivateBytes();
        for (int i = 0; SUCCEEDED(hr) && i < 240; ++i) {
            DWORD flags = 0;
            winrt::com_ptr<IMFSample> sample;
            hr = reader->ReadSample(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), 0, nullptr, &flags, nullptr, sample.put());
            if (FAILED(hr) || !sample) continue;
            winrt::com_ptr<IMFMediaBuffer> buffer;
            sample->GetBufferByIndex(0, buffer.put());
            BYTE* data = nullptr;
            DWORD size = 0;
            buffer->Lock(&data, nullptr, &size);
            bool uniform = true;
            for (DWORD p = 0; p < size; p += 997) uniform &= data[p] == data[0];
            if (!uniform) ++torn;
            else if (data[0] == 60) ++seenA;
            else if (data[0] == 180) ++seenB;
            buffer->Unlock();
        }
        done = true;
        changer.join();
        const auto growth = static_cast<long long>(PrivateBytes()) - static_cast<long long>(before);
        snprintf(name, sizeof(name), "troca ao vivo sem quadro partido (A=%d B=%d partidos=%d)", seenA, seenB, torn);
        Check(SUCCEEDED(hr) && seenA && seenB && !torn, name);
        snprintf(name, sizeof(name), "memoria estavel nas trocas (%lld KB)", growth / 1024);
        Check(growth < 32ll * 1024 * 1024, name);
        if (source) source->Shutdown();
    }
    MFShutdown();
    printf("%s\n", g_failures ? "HOUVE FALHAS" : "TODOS OS TESTES PASSARAM");
    return g_failures ? 1 : 0;
}
