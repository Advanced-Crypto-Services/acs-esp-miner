#include "statistics_buffer.h"
#include "unity.h"

#define CAPACITY 4

static statistics_row_t storage[CAPACITY];
static statistics_row_t out[CAPACITY + 2];
static statistics_buffer_t buffer;

// Each row carries its sample number in every field, so order and content are easy to check.
static void push_rows(uint32_t first, uint32_t last)
{
    for (uint32_t i = first; i <= last; i++) {
        statistics_row_t row = {
            .uptime_s = i * 60,
            .hashrate = (float) i,
            .asic_temp = (float) i,
            .vr_temp = (float) i,
            .power = (float) i,
            .fan_rpm = (uint16_t) i,
        };
        statistics_buffer_push(&buffer, &row);
    }
}

static void assert_samples(const uint32_t * expected, size_t expected_count, size_t copied)
{
    TEST_ASSERT_EQUAL_UINT32(expected_count, copied);
    for (size_t i = 0; i < expected_count; i++) {
        TEST_ASSERT_EQUAL_UINT32(expected[i] * 60, out[i].uptime_s);
        TEST_ASSERT_EQUAL_FLOAT((float) expected[i], out[i].hashrate);
        TEST_ASSERT_EQUAL_UINT16(expected[i], out[i].fan_rpm);
    }
}

TEST_CASE("Empty buffer copies no rows", "[statistics]")
{
    statistics_buffer_init(&buffer, storage, CAPACITY);
    TEST_ASSERT_EQUAL_UINT32(0, statistics_buffer_copy(&buffer, out, CAPACITY));
}

TEST_CASE("Partly full buffer copies rows oldest first", "[statistics]")
{
    statistics_buffer_init(&buffer, storage, CAPACITY);
    push_rows(1, 3);
    const uint32_t expected[] = {1, 2, 3};
    assert_samples(expected, 3, statistics_buffer_copy(&buffer, out, CAPACITY));
}

TEST_CASE("Exactly full buffer keeps every row", "[statistics]")
{
    statistics_buffer_init(&buffer, storage, CAPACITY);
    push_rows(1, 4);
    const uint32_t expected[] = {1, 2, 3, 4};
    assert_samples(expected, 4, statistics_buffer_copy(&buffer, out, CAPACITY + 2));
}

TEST_CASE("One row past full replaces the oldest row", "[statistics]")
{
    statistics_buffer_init(&buffer, storage, CAPACITY);
    push_rows(1, 5);
    const uint32_t expected[] = {2, 3, 4, 5};
    assert_samples(expected, 4, statistics_buffer_copy(&buffer, out, CAPACITY));
}

TEST_CASE("Many wraps keep the newest rows in order", "[statistics]")
{
    statistics_buffer_init(&buffer, storage, CAPACITY);
    push_rows(1, 11);
    const uint32_t expected[] = {8, 9, 10, 11};
    // A larger output must still get only `capacity` rows.
    assert_samples(expected, 4, statistics_buffer_copy(&buffer, out, CAPACITY + 2));
}

TEST_CASE("Short output keeps the newest rows", "[statistics]")
{
    statistics_buffer_init(&buffer, storage, CAPACITY);
    push_rows(1, 6);
    const uint32_t expected[] = {5, 6};
    assert_samples(expected, 2, statistics_buffer_copy(&buffer, out, 2));
}

TEST_CASE("Buffer without storage ignores pushes", "[statistics]")
{
    statistics_buffer_init(&buffer, NULL, CAPACITY);
    push_rows(1, 3);
    TEST_ASSERT_EQUAL_UINT32(0, statistics_buffer_copy(&buffer, out, CAPACITY));
}
