/*
 * Counters for ASIC communication faults and hardware errors, for support and
 * preventive maintenance. Counts start at 0 on each boot; main/diagnostics.c adds
 * them to the lifetime totals in NVS.
 *
 * Pure C with no FreeRTOS or ESP-IDF calls, so the Unity tests can run it anywhere.
 * Every function is safe to call from any task.
 */
#ifndef ASIC_DIAG_H
#define ASIC_DIAG_H

#include <stdint.h>

typedef enum
{
    ASIC_DIAG_LOW_DIFF,    // a nonce below the ASIC difficulty: the chip computed a wrong hash
    ASIC_DIAG_INVALID_JOB, // a nonce for a job id that the firmware did not send
    ASIC_DIAG_RX_INVALID,  // a frame with a bad length or preamble
    ASIC_DIAG_UART_ERROR,  // the UART driver reported an error
    ASIC_DIAG_COUNT,
} asic_diag_t;

/** JSON-friendly names in enum order: "lowDiff", "invalidJob", "rxInvalid", "uartError". */
extern const char * const ASIC_DIAG_NAMES[ASIC_DIAG_COUNT];

/** Add 1 to a counter. Ignores an out-of-range value. */
void asic_diag_count(asic_diag_t which);

/** The count since boot. 0 for an out-of-range value. */
uint32_t asic_diag_get(asic_diag_t which);

/** The sum of all counters since boot. */
uint32_t asic_diag_total(void);

/** Set every counter to 0. For tests. */
void asic_diag_reset(void);

#endif // ASIC_DIAG_H
