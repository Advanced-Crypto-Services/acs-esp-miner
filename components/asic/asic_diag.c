#include "asic_diag.h"

const char * const ASIC_DIAG_NAMES[ASIC_DIAG_COUNT] = {"lowDiff", "invalidJob", "rxInvalid", "uartError"};

static uint32_t counters[ASIC_DIAG_COUNT];

void asic_diag_count(asic_diag_t which)
{
    if ((unsigned) which < ASIC_DIAG_COUNT) {
        __atomic_fetch_add(&counters[which], 1u, __ATOMIC_RELAXED);
    }
}

uint32_t asic_diag_get(asic_diag_t which)
{
    if ((unsigned) which >= ASIC_DIAG_COUNT) {
        return 0;
    }
    return __atomic_load_n(&counters[which], __ATOMIC_RELAXED);
}

uint32_t asic_diag_total(void)
{
    uint32_t total = 0;
    for (unsigned i = 0; i < ASIC_DIAG_COUNT; i++) {
        total += asic_diag_get((asic_diag_t) i);
    }
    return total;
}

void asic_diag_reset(void)
{
    for (unsigned i = 0; i < ASIC_DIAG_COUNT; i++) {
        __atomic_store_n(&counters[i], 0u, __ATOMIC_RELAXED);
    }
}
