#ifndef STATISTICS_TASK_H
#define STATISTICS_TASK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "global_state.h"
#include "statistics_buffer.h"
#include "statistics_store.h"

typedef enum
{
    STATISTICS_SAVE_PERIODIC, // every 10 minutes, so a crash or a power loss keeps most of the hour
    STATISTICS_SAVE_RESTART,  // esp_restart()
    STATISTICS_SAVE_OVERHEAT, // an overheat stop
} statistics_save_reason_t;

typedef struct
{
    statistics_store_info_t info;
    statistics_row_t rows[STATISTICS_STORE_MAX_ROWS]; // oldest first
} statistics_saved_t;

/**
 * Allocate the history buffer and start sampling once a minute.
 * Uses PSRAM for 24 hours of rows when the board has it, else internal RAM for 2 hours.
 * On failure it logs an error and the endpoint serves an empty history.
 */
void statistics_start(GlobalState * global_state);

/**
 * Copy the history, oldest row first, into a new array that the caller must free().
 * Returns the row count. Returns 0 with *rows set to NULL when there is nothing to copy.
 */
size_t statistics_snapshot(statistics_row_t ** rows);

/** The span of history the buffer can hold, in seconds. 0 when sampling did not start. */
uint32_t statistics_window_seconds(void);

/**
 * Write the last hour of history to the data partition, and wait until the write ends (3 s at most).
 * A separate task does the write, so the caller needs no stack for file work.
 * An overheat save also writes a second file, which stays until the next overheat.
 * Does nothing when sampling did not start or the data partition is not mounted yet.
 */
void statistics_save_last_hour(statistics_save_reason_t reason);

/**
 * Copy the last hour that an earlier session saved: the file as it was when this session started.
 * Returns false when there is none.
 */
bool statistics_previous(statistics_saved_t * out);

/** Copy the last hour before the most recent overheat stop. Returns false when there is none. */
bool statistics_last_overheat(statistics_saved_t * out);

#endif // STATISTICS_TASK_H
