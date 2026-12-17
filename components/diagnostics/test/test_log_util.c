#include <string.h>

#include "log_util.h"
#include "unity.h"

TEST_CASE("log: levels have one spelling", "[diagnostics]")
{
    TEST_ASSERT_EQUAL_STRING("warning", log_level_normalize("warn"));
    TEST_ASSERT_EQUAL_STRING("warning", log_level_normalize("WARNING"));
    TEST_ASSERT_EQUAL_STRING("critical", log_level_normalize("fatal"));
    TEST_ASSERT_EQUAL_STRING("error", log_level_normalize("error"));
    TEST_ASSERT_EQUAL_STRING("debug", log_level_normalize("debug"));
    TEST_ASSERT_EQUAL_STRING("info", log_level_normalize("info"));
    TEST_ASSERT_EQUAL_STRING("info", log_level_normalize("something"));
    TEST_ASSERT_EQUAL_STRING("info", log_level_normalize(NULL));
}

TEST_CASE("log: authorize hides the user and the pool password", "[diagnostics]")
{
    char out[256];
    log_mask_secrets("I (1) stratum_api: tx: {\"id\": 2, \"method\": \"mining.authorize\", \"params\": "
                     "[\"bc1qexampleaddress0000.worker\", \"secretpass\"]}",
                     out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("I (1) stratum_api: tx: {\"id\": 2, \"method\": \"mining.authorize\", \"params\": "
                             "[\"***\", \"***\"]}",
                             out);
    TEST_ASSERT_NULL(strstr(out, "secretpass"));
}

TEST_CASE("log: submit keeps only the ends of the user", "[diagnostics]")
{
    char out[256];
    log_mask_secrets("tx: {\"id\": 9, \"method\": \"mining.submit\", \"params\": [\"bc1qexampleaddress0000.w1\", "
                     "\"1a\", \"00\", \"6543\", \"0001\", \"0002\"]}",
                     out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("tx: {\"id\": 9, \"method\": \"mining.submit\", \"params\": [\"bc1qex...0.w1\", "
                             "\"1a\", \"00\", \"6543\", \"0001\", \"0002\"]}",
                             out);
}

TEST_CASE("log: password values are hidden", "[diagnostics]")
{
    char out[128];
    log_mask_secrets("I (5) Serial BAP: Password: hunter2\n", out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("I (5) Serial BAP: Password: ***\n", out);
    log_mask_secrets("I (5) Serial BAP: Password: correct horse\n", out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("I (5) Serial BAP: Password: ***\n", out);
    log_mask_secrets("I (5) Serial BAP: Password: \"secret\"\n", out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("I (5) Serial BAP: Password: \"***\"\n", out);
    log_mask_secrets("connect ssid=home password=abc123 ok", out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("connect ssid=home password=*** ok", out);
    log_mask_secrets("connect ssid=home password=\"my secret\" ok", out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("connect ssid=home password=\"***\" ok", out);
    log_mask_secrets("connect ssid=home password='my secret' ok", out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("connect ssid=home password='***' ok", out);
}

TEST_CASE("log: other lines are copied, and a short buffer is cut", "[diagnostics]")
{
    char out[16];
    const char * line = "I (7) power: fan 4200 rpm";
    TEST_ASSERT_EQUAL(15, log_mask_secrets(line, out, sizeof(out)));
    TEST_ASSERT_EQUAL_STRING("I (7) power: fa", out);
    char big[64];
    log_mask_secrets(line, big, sizeof(big));
    TEST_ASSERT_EQUAL_STRING(line, big);
}
