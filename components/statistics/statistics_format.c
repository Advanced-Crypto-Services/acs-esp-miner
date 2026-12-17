/*
 * JSON pieces for GET /api/system/statistics.
 * Endpoint shape: bitaxeorg/ESP-Miner (PR #898, GPL-3.0). See statistics_format.h.
 */
#include "statistics_format.h"

#include <inttypes.h>
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

const char * const STATISTICS_COLUMN_NAMES[STATISTICS_COLUMN_COUNT] = {"hashRate", "temp", "vrTemp", "power", "fanrpm", "asicErrors"};

// Decimal places per column, in the order of STATISTICS_COLUMN_NAMES.
static const int COLUMN_DECIMALS[STATISTICS_COLUMN_COUNT] = {2, 1, 1, 2, 0, 0};

#define MAX_COLUMNS_QUERY 128

unsigned statistics_parse_columns(const char * list)
{
    if (list == NULL) {
        return STATISTICS_ALL_COLUMNS;
    }

    char copy[MAX_COLUMNS_QUERY];
    size_t len = 0;
    for (const char * p = list; *p != '\0' && len < sizeof(copy) - 1; p++) {
        if (p[0] == '%' && p[1] == '2' && (p[2] == 'C' || p[2] == 'c')) {
            copy[len++] = ',';
            p += 2;
        } else {
            copy[len++] = *p;
        }
    }
    copy[len] = '\0';

    unsigned columns = 0;
    char * save = NULL;
    for (char * name = strtok_r(copy, ",", &save); name != NULL; name = strtok_r(NULL, ",", &save)) {
        for (int i = 0; i < STATISTICS_COLUMN_COUNT; i++) {
            if (strcmp(name, STATISTICS_COLUMN_NAMES[i]) == 0) {
                columns |= 1u << i;
            }
        }
    }
    return columns;
}

// Append with snprintf rules: `len` keeps counting past `size`, so the caller sees the overflow.
__attribute__((format(printf, 4, 5))) static void append(char * out, size_t size, int * len, const char * fmt, ...)
{
    size_t used = (size_t) *len;
    va_list args;
    va_start(args, fmt);
    int n = vsnprintf(used < size ? out + used : NULL, used < size ? size - used : 0, fmt, args);
    va_end(args);
    if (n > 0) {
        *len += n;
    }
}

int statistics_format_labels(unsigned columns, char * out, size_t size)
{
    int len = 0;
    if (size > 0) {
        out[0] = '\0';
    }
    append(out, size, &len, "[");
    for (int i = 0; i < STATISTICS_COLUMN_COUNT; i++) {
        if (columns & (1u << i)) {
            append(out, size, &len, "\"%s\",", STATISTICS_COLUMN_NAMES[i]);
        }
    }
    append(out, size, &len, "\"timestamp\"]");
    return len;
}

int statistics_format_row(const statistics_row_t * row, unsigned columns, char * out, size_t size)
{
    const float values[STATISTICS_COLUMN_COUNT] = {row->hashrate, row->asic_temp, row->vr_temp, row->power, (float) row->fan_rpm,
                                                     (float) row->asic_errors};

    int len = 0;
    if (size > 0) {
        out[0] = '\0';
    }
    append(out, size, &len, "[");
    for (int i = 0; i < STATISTICS_COLUMN_COUNT; i++) {
        if (!(columns & (1u << i))) {
            continue;
        }
        if (isfinite(values[i])) {
            append(out, size, &len, "%.*f,", COLUMN_DECIMALS[i], (double) values[i]);
        } else {
            append(out, size, &len, "null,");
        }
    }
    append(out, size, &len, "%" PRIu64 "]", (uint64_t) row->uptime_s * 1000u);
    return len;
}
