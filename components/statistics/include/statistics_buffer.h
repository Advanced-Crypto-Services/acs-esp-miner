/*
 * Ring buffer of miner statistics rows.
 *
 * The buffer idea and the /api/system/statistics shape follow bitaxeorg/ESP-Miner
 * (PR #898, GPL-3.0). This file is a rewrite for this fork: rows hold numbers,
 * not preformatted strings.
 *
 * Pure C with no FreeRTOS or ESP-IDF calls, so the Unity tests can run it anywhere.
 * The caller owns the storage and any locking.
 */
#ifndef STATISTICS_BUFFER_H
#define STATISTICS_BUFFER_H

#include <stddef.h>
#include <stdint.h>

typedef struct
{
    uint32_t uptime_s; // seconds since boot when sampled
    float hashrate;    // GH/s
    float asic_temp;   // °C
    float vr_temp;     // °C
    float power;       // W
    uint16_t fan_rpm;
    uint16_t asic_errors; // ASIC errors counted during the minute before the sample (see asic_diag.h)
} statistics_row_t;

typedef struct
{
    statistics_row_t * rows;
    size_t capacity;
    size_t next; // index the next push writes to
    size_t count;
} statistics_buffer_t;

/** Use `storage` (room for `capacity` rows) as an empty buffer. */
void statistics_buffer_init(statistics_buffer_t * buffer, statistics_row_t * storage, size_t capacity);

/** Append a row. When the buffer is full, the row replaces the oldest row. */
void statistics_buffer_push(statistics_buffer_t * buffer, const statistics_row_t * row);

/** Copy up to `max_rows` rows into `out`, oldest first. Returns the number copied. */
size_t statistics_buffer_copy(const statistics_buffer_t * buffer, statistics_row_t * out, size_t max_rows);

#endif // STATISTICS_BUFFER_H
