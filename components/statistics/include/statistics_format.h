/*
 * JSON pieces for GET /api/system/statistics. The shape follows bitaxeorg/ESP-Miner
 * (PR #898, GPL-3.0). Pure C, so the Unity tests can run it anywhere.
 */
#ifndef STATISTICS_FORMAT_H
#define STATISTICS_FORMAT_H

#include <stddef.h>

#include "statistics_buffer.h"

#define STATISTICS_COLUMN_COUNT 5
#define STATISTICS_ALL_COLUMNS ((1u << STATISTICS_COLUMN_COUNT) - 1u)

/** Column names in output order. "timestamp" always follows them and is not listed. */
extern const char * const STATISTICS_COLUMN_NAMES[STATISTICS_COLUMN_COUNT];

/**
 * Turn a comma-separated list of column names ("hashRate,temp") into a bit mask.
 * Accepts "%2C" as a comma. Ignores unknown names. NULL means every column.
 */
unsigned statistics_parse_columns(const char * list);

/**
 * Write the labels array, for example ["hashRate","temp","timestamp"].
 * Returns the length as snprintf does: a value >= size means the text did not fit.
 */
int statistics_format_labels(unsigned columns, char * out, size_t size);

/**
 * Write one row as a JSON array in label order, for example [1021.40,58.2,60000].
 * The timestamp is milliseconds since boot. A value that is not finite becomes null.
 * Returns the length as snprintf does.
 */
int statistics_format_row(const statistics_row_t * row, unsigned columns, char * out, size_t size);

#endif // STATISTICS_FORMAT_H
