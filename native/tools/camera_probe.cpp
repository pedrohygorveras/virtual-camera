// Consome a câmera como um programa qualquer, passando pelo Frame Server.
//   camera-probe                         lista as câmeras
//   camera-probe <parte do nome> <quadros> [arquivo.nv12]
#include "probe_common.h"
#include <fcntl.h>
#include <io.h>
#include <string>

int wmain(int argc, wchar_t** argv) {
    winrt::init_apartment();
    winrt::check_hresult(MFStartup(MF_VERSION));
    _setmode(_fileno(stdout), _O_U8TEXT);
    winrt::com_ptr<IMFAttributes> filter;
    winrt::check_hresult(MFCreateAttributes(filter.put(), 1));
    winrt::check_hresult(filter->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID));
    IMFActivate** devices = nullptr;
    UINT32 count = 0;
    winrt::check_hresult(MFEnumDeviceSources(filter.get(), &devices, &count));
    int result = argc > 1 ? 3 : 0;
    for (UINT32 i = 0; i < count; ++i) {
        winrt::com_ptr<IMFActivate> device;
        device.attach(devices[i]);
        wchar_t* name = nullptr;
        UINT32 length = 0;
        if (FAILED(device->GetAllocatedString(MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME, &name, &length))) continue;
        const std::wstring friendly(name, length);
        CoTaskMemFree(name);
        if (argc < 3) {
            wprintf(L"%s\n", friendly.c_str());
            continue;
        }
        if (friendly.find(argv[1]) == std::wstring::npos) continue;
        winrt::com_ptr<IMFMediaSource> source;
        Reading r;
        HRESULT hr = device->ActivateObject(IID_PPV_ARGS(source.put()));
        if (SUCCEEDED(hr)) hr = ReadFrames(source.get(), MFVideoFormat_NV12, _wtoi(argv[2]), r);
        if (source) source->Shutdown();
        if (FAILED(hr)) {
            wprintf(L"{\"name\":\"%s\",\"error\":\"0x%08lX\"}\n", friendly.c_str(), static_cast<unsigned long>(hr));
            result = 1;
            continue;
        }
        const size_t luma = size_t(r.width) * r.height, middle = size_t(r.width) * (r.height / 2) + r.width / 2;
        const size_t chroma = luma + size_t(r.width) * (r.height / 4) + (r.width / 2 & ~1u);
        wprintf(L"{\"name\":\"%s\",\"width\":%u,\"height\":%u,\"frames\":%d,\"changed\":%d,\"fps\":%.2f,\"center\":[%d,%d,%d],\"corner\":[%d,%d,%d]}\n",
                friendly.c_str(), r.width, r.height, r.frames, r.changed, r.fps, r.last[middle], r.last[chroma], r.last[chroma + 1],
                r.last[0], r.last[luma], r.last[luma + 1]);
        if (argc > 3) {
            FILE* file = nullptr;
            if (_wfopen_s(&file, argv[3], L"wb") == 0) {
                fwrite(r.last.data(), 1, r.last.size(), file);
                fclose(file);
            }
        }
        result = 0;
    }
    CoTaskMemFree(devices);
    MFShutdown();
    return result;
}
