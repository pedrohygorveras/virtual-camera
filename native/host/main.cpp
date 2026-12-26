// camera-host: recebe comandos binários pela entrada padrão e responde em JSON, uma linha por evento.
//
// Mensagem: uint32 tipo, uint32 tamanho, dados. Inteiros em little-endian.
//   1 iniciar  -> uint32 largura, altura, fps + quadro NV12 inicial
//   2 quadro   -> quadro NV12 no tamanho da câmera ativa
//   3 parar    -> sem dados
// O fim da entrada (aplicativo fechado ou travado) remove a câmera e encerra o processo.
#include <fcntl.h>
#include <io.h>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <vector>
#include "camera.h"

namespace {
constexpr uint32_t kStart = 1, kFrame = 2, kStop = 3;
constexpr uint32_t kMaxPayload = 12 + kMaxWidth * kMaxHeight * 3 / 2;

std::mutex g_output;

template <typename... Args>
void Emit(const char* format, Args... args) {
    std::lock_guard guard(g_output);
    printf(format, args...);
    putchar('\n');
    fflush(stdout);
}

void EmitError(const char* stage, HRESULT hr) {
    Emit("{\"event\":\"error\",\"stage\":\"%s\",\"code\":\"0x%08lX\"}", stage, static_cast<unsigned long>(hr));
}

bool ReadExact(HANDLE input, void* target, DWORD size) {
    auto* cursor = static_cast<uint8_t*>(target);
    while (size > 0) {
        DWORD read = 0;
        if (!ReadFile(input, cursor, size, &read, nullptr) || read == 0) return false;
        cursor += read;
        size -= read;
    }
    return true;
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
    if (argc > 1 && wcscmp(argv[1], L"--status") == 0) {
        BOOL supported = FALSE;
        MFIsVirtualCameraTypeSupported(MFVirtualCameraType_SoftwareCameraSource, &supported);
        Emit("{\"event\":\"status\",\"registered\":%s,\"supported\":%s}", Camera::IsRegistered() ? "true" : "false",
             supported ? "true" : "false");
        return 0;
    }

    winrt::init_apartment();
    HRESULT hr = MFStartup(MF_VERSION, MFSTARTUP_LITE);
    if (FAILED(hr)) {
        EmitError("preparar", hr);
        return 1;
    }
    {
        Camera camera([] { Emit("{\"event\":\"removed\"}"); });
        Emit("{\"event\":\"ready\",\"registered\":%s}", Camera::IsRegistered() ? "true" : "false");

        const HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
        std::vector<uint8_t> payload;
        uint32_t header[2];
        while (ReadExact(input, header, sizeof(header))) {
            const auto [type, size] = header;
            if (size > kMaxPayload) {
                EmitError("protocolo", E_INVALIDARG);
                break;
            }
            payload.resize(size);
            if (size && !ReadExact(input, payload.data(), size)) break;

            if (type == kStart && size > 12) {
                uint32_t format[3];
                memcpy(format, payload.data(), sizeof(format));
                const char* stage = "registro";
                hr = Camera::IsRegistered() ? camera.Start(format[0], format[1], format[2], payload.data() + 12,
                                                           size - 12, &stage)
                                            : REGDB_E_CLASSNOTREG;
                if (SUCCEEDED(hr)) Emit("{\"event\":\"started\"}");
                else EmitError(stage, hr);
            } else if (type == kFrame) {
                hr = camera.Update(payload.data(), size);
                if (SUCCEEDED(hr)) Emit("{\"event\":\"frame\"}");
                else EmitError("quadro", hr);
            } else if (type == kStop) {
                camera.Stop();
                Emit("{\"event\":\"stopped\"}");
            } else {
                EmitError("protocolo", E_INVALIDARG);
            }
        }
    }
    MFShutdown();
    return 0;
}
