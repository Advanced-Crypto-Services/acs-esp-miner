/*
 * File format for the "last hour" copy of the statistics history.
 *
 * The history lives in RAM, so a restart clears it. The firmware writes the newest rows
 * to flash, and after the next start it serves that copy as the history of the session before.
 *
 * Pure C with no FreeRTOS or ESP-IDF calls, so the Unity tests can run it anywhere.
 */
#ifndef STATISTICS_STORE_H
#define STATISTICS_STORE_H

#include <stddef.h>
#include <stdint.h>

#include "statistics_buffer.h"

#define STATISTICS_STORE_MAX_ROWS 60   // one hour at one row per minute
#define STATISTICS_STORE_REASON_LEN 12 // "periodic", "restart" or "overheat", with the end mark

typedef struct
{
    char reason[STATISTICS_STORE_REASON_LEN]; // why the copy was written
    uint32_t saved_uptime_s;                  // seconds since boot when it was written
    int64_t saved_unix_s;                     // wall clock when it was written, 0 when the clock was not set
    uint32_t row_count;
} statistics_store_info_t;

/** The largest size, in bytes, that statistics_store_encode() writes. */
size_t statistics_store_max_size(void);

/**
 * Write the info and the rows into `out`. Returns the number of bytes used, or 0 when
 * `out` is too small or `info->row_count` is more than STATISTICS_STORE_MAX_ROWS.
 */
size_t statistics_store_encode(const statistics_store_info_t * info, const statistics_row_t * rows, uint8_t * out, size_t size);

/**
 * Read a file image. Returns 1 and fills `info` and `rows` (room for STATISTICS_STORE_MAX_ROWS)
 * when the image is complete and its check value matches. Returns 0 for any other image.
 */
int statistics_store_decode(const uint8_t * data, size_t size, statistics_store_info_t * info, statistics_row_t * rows);

#endif // STATISTICS_STORE_H
