#include <string.h>

#include "statistics_store.h"
#include "unity.h"

static statistics_row_t rows[STATISTICS_STORE_MAX_ROWS];
static statistics_row_t out[STATISTICS_STORE_MAX_ROWS];
static uint8_t image[4096];

static size_t encode(uint32_t count, const char * reason)
{
    for (uint32_t i = 0; i < count; i++) {
        rows[i] = (statistics_row_t){.uptime_s = i * 60,
                                     .hashrate = (float) i,
                                     .asic_temp = 60.5f,
                                     .vr_temp = 55.0f,
                                     .power = 18.5f,
                                     .fan_rpm = (uint16_t) (4000 + i)};
    }
    statistics_store_info_t info = {.saved_uptime_s = 7200, .saved_unix_s = 1797100000, .row_count = count};
    strncpy(info.reason, reason, sizeof(info.reason) - 1);
    return statistics_store_encode(&info, rows, image, sizeof(image));
}

TEST_CASE("store: a full hour survives encode and decode", "[statistics]")
{
    size_t size = encode(STATISTICS_STORE_MAX_ROWS, "overheat");
    TEST_ASSERT_EQUAL_UINT32(statistics_store_max_size(), size);

    statistics_store_info_t info;
    TEST_ASSERT_EQUAL_INT(1, statistics_store_decode(image, size, &info, out));
    TEST_ASSERT_EQUAL_STRING("overheat", info.reason);
    TEST_ASSERT_EQUAL_UINT32(7200, info.saved_uptime_s);
    TEST_ASSERT_EQUAL_INT64(1797100000, info.saved_unix_s);
    TEST_ASSERT_EQUAL_UINT32(STATISTICS_STORE_MAX_ROWS, info.row_count);
    TEST_ASSERT_EQUAL_UINT32(59 * 60, out[59].uptime_s);
    TEST_ASSERT_EQUAL_UINT16(4059, out[59].fan_rpm);
}

TEST_CASE("store: an empty history is a valid image", "[statistics]")
{
    size_t size = encode(0, "restart");
    statistics_store_info_t info;
    TEST_ASSERT_EQUAL_INT(1, statistics_store_decode(image, size, &info, out));
    TEST_ASSERT_EQUAL_UINT32(0, info.row_count);
}

TEST_CASE("store: a cut or changed image is rejected", "[statistics]")
{
    size_t size = encode(10, "periodic");
    statistics_store_info_t info;
    TEST_ASSERT_EQUAL_INT(0, statistics_store_decode(image, size - 1, &info, out));
    image[size / 2] ^= 0x01;
    TEST_ASSERT_EQUAL_INT(0, statistics_store_decode(image, size, &info, out));
}

TEST_CASE("store: too many rows or a small buffer gives 0", "[statistics]")
{
    statistics_store_info_t info = {.row_count = STATISTICS_STORE_MAX_ROWS + 1};
    TEST_ASSERT_EQUAL_UINT32(0, statistics_store_encode(&info, rows, image, sizeof(image)));
    info.row_count = 10;
    TEST_ASSERT_EQUAL_UINT32(0, statistics_store_encode(&info, rows, image, 16));
}
