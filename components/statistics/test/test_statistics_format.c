#include <math.h>
#include <string.h>

#include "statistics_format.h"
#include "unity.h"

static const statistics_row_t ROW = {
    .uptime_s = 60,
    .hashrate = 1021.4f,
    .asic_temp = 58.2f,
    .vr_temp = 61.0f,
    .power = 18.9f,
    .fan_rpm = 4320,
};

TEST_CASE("No columns query selects every column", "[statistics]")
{
    TEST_ASSERT_EQUAL_UINT32(STATISTICS_ALL_COLUMNS, statistics_parse_columns(NULL));
}

TEST_CASE("Columns query keeps known names and ignores unknown ones", "[statistics]")
{
    TEST_ASSERT_EQUAL_UINT32((1u << 0) | (1u << 1), statistics_parse_columns("hashRate,bogus,temp"));
    TEST_ASSERT_EQUAL_UINT32(1u << 4, statistics_parse_columns("fanrpm"));
    TEST_ASSERT_EQUAL_UINT32(1u << 5, statistics_parse_columns("asicErrors"));
    TEST_ASSERT_EQUAL_UINT32(0, statistics_parse_columns("bogus"));
    TEST_ASSERT_EQUAL_UINT32(0, statistics_parse_columns(""));
}

TEST_CASE("Columns query accepts an encoded comma", "[statistics]")
{
    TEST_ASSERT_EQUAL_UINT32((1u << 0) | (1u << 3), statistics_parse_columns("hashRate%2Cpower"));
    TEST_ASSERT_EQUAL_UINT32((1u << 0) | (1u << 3), statistics_parse_columns("hashRate%2cpower"));
}

TEST_CASE("Labels list the chosen columns then timestamp", "[statistics]")
{
    char out[128];
    statistics_format_labels(STATISTICS_ALL_COLUMNS, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[\"hashRate\",\"temp\",\"vrTemp\",\"power\",\"fanrpm\",\"asicErrors\",\"timestamp\"]", out);
    statistics_format_labels((1u << 1), out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[\"temp\",\"timestamp\"]", out);
    statistics_format_labels(0, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[\"timestamp\"]", out);
}

TEST_CASE("Row holds the chosen values and a millisecond timestamp", "[statistics]")
{
    char out[128];
    statistics_format_row(&ROW, STATISTICS_ALL_COLUMNS, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[1021.40,58.2,61.0,18.90,4320,0,60000]", out);
    statistics_format_row(&ROW, (1u << 0), out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[1021.40,60000]", out);
}

TEST_CASE("Row timestamp does not overflow after 50 days", "[statistics]")
{
    char out[64];
    statistics_row_t row = ROW;
    row.uptime_s = 60u * 60u * 24u * 60u; // 60 days
    statistics_format_row(&row, 0, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[5184000000]", out);
}

TEST_CASE("A value that is not finite becomes null", "[statistics]")
{
    char out[128];
    statistics_row_t row = ROW;
    row.asic_temp = NAN;
    row.vr_temp = INFINITY;
    statistics_format_row(&row, STATISTICS_ALL_COLUMNS, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("[1021.40,null,null,18.90,4320,0,60000]", out);
}

TEST_CASE("Short output reports the length it needed", "[statistics]")
{
    char out[8];
    int needed = statistics_format_row(&ROW, STATISTICS_ALL_COLUMNS, out, sizeof(out));
    TEST_ASSERT_EQUAL_INT(38, needed);
    TEST_ASSERT_EQUAL_UINT32(7, strlen(out));
}
