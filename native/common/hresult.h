#pragma once
#include <windows.h>

#define RETURN_IF(expression)                     \
    do {                                          \
        const HRESULT hr_ = (expression);         \
        if (FAILED(hr_)) return hr_;              \
    } while (false)
