#include "statistics_store.h"

#include <string.h>

// The image: magic, version, row size, then the info, the rows, and a check value over all of it.
// The row size guards against a firmware update that changes statistics_row_t.
#define STORE_MAGIC 0x31485453u // "STH1"
#define STORE_VERSION 2u // 2: rows gained asic_errors

typedef struct
{
    uint32_t magic;
    uint16_t version;
    uint16_t row_size;
    statistics_store_info_t info;
} store_header_t;

// Fletcher-32 over bytes. Enough to reject a half-written file.
static uint32_t check_value(const uint8_t * data, size_t size)
{
    uint32_t a = 0xFFFF;
    uint32_t b = 0xFFFF;
    for (size_t i = 0; i < size; i++) {
        a = (a + data[i]) % 65535u;
        b = (b + a) % 65535u;
    }
    return (b << 16) | a;
}

size_t statistics_store_max_size(void)
{
    return sizeof(store_header_t) + STATISTICS_STORE_MAX_ROWS * sizeof(statistics_row_t) + sizeof(uint32_t);
}

size_t statistics_store_encode(const statistics_store_info_t * info, const statistics_row_t * rows, uint8_t * out, size_t size)
{
    if (info->row_count > STATISTICS_STORE_MAX_ROWS) {
        return 0;
    }
    const size_t rows_size = info->row_count * sizeof(statistics_row_t);
    const size_t total = sizeof(store_header_t) + rows_size + sizeof(uint32_t);
    if (size < total) {
        return 0;
    }

    store_header_t header;
    memset(&header, 0, sizeof(header)); // padding bytes are part of the check value
    header.magic = STORE_MAGIC;
    header.version = STORE_VERSION;
    header.row_size = (uint16_t) sizeof(statistics_row_t);
    memcpy(header.info.reason, info->reason, sizeof(header.info.reason));
    header.info.reason[sizeof(header.info.reason) - 1] = '\0';
    header.info.saved_uptime_s = info->saved_uptime_s;
    header.info.saved_unix_s = info->saved_unix_s;
    header.info.row_count = info->row_count;

    memcpy(out, &header, sizeof(header));
    if (rows_size > 0) {
        memcpy(out + sizeof(header), rows, rows_size);
    }
    const uint32_t check = check_value(out, sizeof(header) + rows_size);
    memcpy(out + sizeof(header) + rows_size, &check, sizeof(check));
    return total;
}

int statistics_store_decode(const uint8_t * data, size_t size, statistics_store_info_t * info, statistics_row_t * rows)
{
    store_header_t header;
    if (size < sizeof(header) + sizeof(uint32_t)) {
        return 0;
    }
    memcpy(&header, data, sizeof(header));
    if (header.magic != STORE_MAGIC || header.version != STORE_VERSION || header.row_size != sizeof(statistics_row_t) ||
        header.info.row_count > STATISTICS_STORE_MAX_ROWS) {
        return 0;
    }
    const size_t rows_size = header.info.row_count * sizeof(statistics_row_t);
    if (size != sizeof(header) + rows_size + sizeof(uint32_t)) {
        return 0;
    }
    uint32_t check;
    memcpy(&check, data + sizeof(header) + rows_size, sizeof(check));
    if (check != check_value(data, sizeof(header) + rows_size)) {
        return 0;
    }
    *info = header.info;
    info->reason[sizeof(info->reason) - 1] = '\0';
    if (rows_size > 0) {
        memcpy(rows, data + sizeof(header), rows_size);
    }
    return 1;
}
