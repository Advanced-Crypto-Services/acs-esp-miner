#include <string.h>

#include "asic_diag.h"
#include "diag_record.h"
#include "unity.h"

TEST_CASE("record: a new record is valid and empty", "[diagnostics]")
{
    diag_record_t record;
    diag_record_init(&record);
    TEST_ASSERT_TRUE(diag_record_valid(&record));
    TEST_ASSERT_EQUAL_UINT32(0, record.boots);
    diag_restart_t out[DIAG_RESTARTS_KEPT];
    TEST_ASSERT_EQUAL(0, diag_record_restarts(&record, out, DIAG_RESTARTS_KEPT));
}

TEST_CASE("record: a changed size or magic is not valid", "[diagnostics]")
{
    diag_record_t record;
    diag_record_init(&record);
    record.size--;
    TEST_ASSERT_FALSE(diag_record_valid(&record));
    diag_record_init(&record);
    record.magic = 0;
    TEST_ASSERT_FALSE(diag_record_valid(&record));
}

TEST_CASE("record: a boot keeps the reason and the run time of the session before", "[diagnostics]")
{
    diag_record_t record;
    diag_record_init(&record);
    diag_record_boot(&record, DIAG_RESET_POWER_ON, "v2.6.0");
    diag_record_tick(&record, 600);
    diag_record_tick(&record, 1200);
    diag_record_boot(&record, DIAG_RESET_BROWNOUT, "v2.6.1");

    TEST_ASSERT_EQUAL_UINT32(2, record.boots);
    TEST_ASSERT_EQUAL_UINT32(1, record.resets[DIAG_RESET_BROWNOUT]);
    TEST_ASSERT_EQUAL_UINT64(1200, record.run_s);
    TEST_ASSERT_EQUAL_UINT32(0, record.session_s);

    diag_restart_t out[DIAG_RESTARTS_KEPT];
    TEST_ASSERT_EQUAL(2, diag_record_restarts(&record, out, DIAG_RESTARTS_KEPT));
    TEST_ASSERT_EQUAL(DIAG_RESET_BROWNOUT, out[0].reason);
    TEST_ASSERT_EQUAL_UINT32(1200, out[0].prev_run_s);
    TEST_ASSERT_EQUAL_STRING("v2.6.1", out[0].fw);
    TEST_ASSERT_EQUAL(DIAG_RESET_POWER_ON, out[1].reason);
}

TEST_CASE("record: only the newest restarts are kept, newest first", "[diagnostics]")
{
    diag_record_t record;
    diag_record_init(&record);
    for (int i = 0; i < DIAG_RESTARTS_KEPT + 3; i++) {
        diag_record_boot(&record, DIAG_RESET_SOFTWARE, "fw");
        diag_record_set_boot_time(&record, 1000 + i);
    }
    diag_restart_t out[DIAG_RESTARTS_KEPT];
    TEST_ASSERT_EQUAL(DIAG_RESTARTS_KEPT, diag_record_restarts(&record, out, DIAG_RESTARTS_KEPT));
    TEST_ASSERT_EQUAL_INT64(1000 + DIAG_RESTARTS_KEPT + 2, out[0].boot_unix_s);
    TEST_ASSERT_EQUAL_INT64(1003, out[DIAG_RESTARTS_KEPT - 1].boot_unix_s);
    TEST_ASSERT_EQUAL_UINT32(DIAG_RESTARTS_KEPT + 3, record.boots);
}

TEST_CASE("record: the boot time is set once, and boots with no time do not count", "[diagnostics]")
{
    diag_record_t record;
    diag_record_init(&record);
    diag_record_boot(&record, DIAG_RESET_POWER_ON, "fw"); // clock never set
    diag_record_boot(&record, DIAG_RESET_CRASH, "fw");
    diag_record_set_boot_time(&record, 5000);
    diag_record_set_boot_time(&record, 9000);
    diag_record_boot(&record, DIAG_RESET_WATCHDOG, "fw");
    diag_record_set_boot_time(&record, 90000);

    diag_restart_t out[DIAG_RESTARTS_KEPT];
    diag_record_restarts(&record, out, DIAG_RESTARTS_KEPT);
    TEST_ASSERT_EQUAL_INT64(5000, out[1].boot_unix_s);
    TEST_ASSERT_EQUAL_UINT32(2, diag_record_boots_since(&record, 1));
    TEST_ASSERT_EQUAL_UINT32(1, diag_record_boots_since(&record, 6000));
}

TEST_CASE("record: an out-of-range reason counts as unknown", "[diagnostics]")
{
    diag_record_t record;
    diag_record_init(&record);
    diag_record_boot(&record, (diag_reset_t) 99, NULL);
    TEST_ASSERT_EQUAL_UINT32(1, record.resets[DIAG_RESET_UNKNOWN]);
}

TEST_CASE("fan: a stall counts once after three low checks", "[diagnostics]")
{
    diag_fan_t fan = {0};
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_TRUE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_TRUE(fan.stalled);
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 4000));
    TEST_ASSERT_FALSE(fan.stalled);
}

TEST_CASE("fan: a slow or off fan is not a stall", "[diagnostics]")
{
    diag_fan_t fan = {0};
    for (int i = 0; i < 10; i++) {
        TEST_ASSERT_FALSE(diag_fan_check(&fan, 0, 0));
        TEST_ASSERT_FALSE(diag_fan_check(&fan, 50, 3000));
    }
}

TEST_CASE("fan: low checks must be in a row", "[diagnostics]")
{
    diag_fan_t fan = {0};
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 0, 0)); // fan turned down: the run restarts
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_FALSE(diag_fan_check(&fan, 60, 0));
    TEST_ASSERT_TRUE(diag_fan_check(&fan, 60, 0));
}

TEST_CASE("asic: counters add up and reset", "[diagnostics]")
{
    asic_diag_reset();
    asic_diag_count(ASIC_DIAG_LOW_DIFF);
    asic_diag_count(ASIC_DIAG_LOW_DIFF);
    asic_diag_count(ASIC_DIAG_UART_ERROR);
    asic_diag_count((asic_diag_t) 42);
    TEST_ASSERT_EQUAL_UINT32(2, asic_diag_get(ASIC_DIAG_LOW_DIFF));
    TEST_ASSERT_EQUAL_UINT32(3, asic_diag_total());
    TEST_ASSERT_EQUAL_UINT32(0, asic_diag_get((asic_diag_t) 42));
    TEST_ASSERT_TRUE(ASIC_DIAG_COUNT <= DIAG_ASIC_SLOTS);
    asic_diag_reset();
    TEST_ASSERT_EQUAL_UINT32(0, asic_diag_total());
}
