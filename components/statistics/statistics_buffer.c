/*
 * Ring buffer of miner statistics rows.
 * Idea and endpoint shape: bitaxeorg/ESP-Miner (PR #898, GPL-3.0). See statistics_buffer.h.
 */
#include "statistics_buffer.h"

void statistics_buffer_init(statistics_buffer_t * buffer, statistics_row_t * storage, size_t capacity)
{
    buffer->rows = storage;
    buffer->capacity = storage ? capacity : 0;
    buffer->next = 0;
    buffer->count = 0;
}

void statistics_buffer_push(statistics_buffer_t * buffer, const statistics_row_t * row)
{
    if (buffer->capacity == 0) {
        return;
    }
    buffer->rows[buffer->next] = *row;
    buffer->next = (buffer->next + 1) % buffer->capacity;
    if (buffer->count < buffer->capacity) {
        buffer->count++;
    }
}

size_t statistics_buffer_copy(const statistics_buffer_t * buffer, statistics_row_t * out, size_t max_rows)
{
    size_t n = buffer->count < max_rows ? buffer->count : max_rows;
    if (n == 0) {
        return 0;
    }
    // The newest row sits just behind `next`. Start n places back, so a short
    // output drops the oldest rows and still ends at "now".
    size_t start = (buffer->next + buffer->capacity - n) % buffer->capacity;
    for (size_t i = 0; i < n; i++) {
        out[i] = buffer->rows[(start + i) % buffer->capacity];
    }
    return n;
}
