#ifndef STATISTICS_TASK_H
#define STATISTICS_TASK_H

#include <stddef.h>
#include <stdint.h>

#include "global_state.h"
#include "statistics_buffer.h"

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

#endif // STATISTICS_TASK_H
