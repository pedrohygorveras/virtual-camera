cmake_minimum_required(VERSION 3.25)
project(CameraVirtualNative LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
# Runtime estático: o usuário final não precisa instalar o VC++ Redistributable.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

add_compile_definitions(UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN
  WINVER=0x0A00 _WIN32_WINNT=0x0A00 NTDDI_VERSION=0x0A00000B)
add_compile_options(/W4 /permissive- /utf-8 /EHsc /guard:cf)
add_link_options(/guard:cf /DYNAMICBASE /NXCOMPAT)
include_directories(common)

set(MF_LIBS mfplat mf mfuuid mfreadwrite mfsensorgroup ole32 oleaut32 advapi32 windowsapp)

add_library(CameraVirtualSource SHARED
  source/dllmain.cpp source/media_source.cpp source/media_stream.cpp
  source/frame_reader.cpp source/source.def source/source.rc)
target_link_libraries(CameraVirtualSource PRIVATE ${MF_LIBS})

add_executable(camera-host host/main.cpp host/frame_writer.cpp host/camera.cpp host/host.rc)
target_link_libraries(camera-host PRIVATE ${MF_LIBS})

# Ferramentas de validação; não vão para o instalador.
add_executable(source-test tools/source_test.cpp host/frame_writer.cpp)
target_link_libraries(source-test PRIVATE ${MF_LIBS})
add_executable(camera-probe tools/camera_probe.cpp)
target_link_libraries(camera-probe PRIVATE ${MF_LIBS})
