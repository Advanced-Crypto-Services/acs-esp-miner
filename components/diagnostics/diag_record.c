#include "diag_record.h"

#include <string.h>

#define RECORD_MAGIC 0x31474144u // "DAG1"
#define RECORD_VERSION 1u

const char * const DIAG_RESET_NAMES[DIAG_RESET_COUNT] = {"unknown", "powerOn", "software", "crash",
                                                         "watchdog", "brownout", "other"};

void diag_record_init(diag_record_t * record)
{
    memset(record, 0, sizeof(*record));
    record->magic = RECORD_MAGIC;
    record->version = RECORD_VERSION;
    record->size = (uint16_t) sizeof(*record);
}

bool diag_record_valid(const diag_record_t * record)
{
    return record->magic == RECORD_MAGIC && record->version == RECORD_VERSION && record->size == sizeof(*record) &&
           record->restart_count <= DIAG_RESTARTS_KEPT && record->restart_next < DIAG_RESTARTS_KEPT;
}

void diag_record_boot(diag_record_t * record, diag_reset_t reason, const char * fw)
{
    if ((unsigned) reason >= DIAG_RESET_COUNT) {
        reason = DIAG_RESET_UNKNOWN;
    }
    record->boots++;
    record->resets[reason]++;

    diag_restart_t * entry = &record->restarts[record->restart_next];
    memset(entry, 0, sizeof(*entry));
    entry->reason = (uint8_t) reason;
    entry->prev_run_s = record->session_s;
    if (fw != NULL) {
        strncpy(entry->fw, fw, sizeof(entry->fw) - 1);
    }
    record->restart_next = (uint8_t) ((record->restart_next + 1) % DIAG_RESTARTS_KEPT);
    if (record->restart_count < DIAG_RESTARTS_KEPT) {
        record->restart_count++;
    }
    record->session_s = 0;
}

static diag_restart_t * newest(diag_record_t * record)
{
    if (record->restart_count == 0) {
        return NULL;
    }
    return &record->restarts[(record->restart_next + DIAG_RESTARTS_KEPT - 1) % DIAG_RESTARTS_KEPT];
}

void diag_record_set_boot_time(diag_record_t * record, int64_t boot_unix_s)
{
    diag_restart_t * entry = newest(record);
    if (entry != NULL && entry->boot_unix_s == 0 && boot_unix_s > 0) {
        entry->boot_unix_s = boot_unix_s;
    }
}

void diag_record_tick(diag_record_t * record, uint32_t uptime_s)
{
    if (uptime_s > record->session_s) {
        record->run_s += uptime_s - record->session_s;
        record->session_s = uptime_s;
    }
}

size_t diag_record_restarts(const diag_record_t * record, diag_restart_t * out, size_t max)
{
    size_t copied = 0;
    for (size_t i = 0; i < record->restart_count && copied < max; i++) {
        const size_t index = (record->restart_next + DIAG_RESTARTS_KEPT - 1 - i) % DIAG_RESTARTS_KEPT;
        out[copied++] = record->restarts[index];
    }
    return copied;
}

uint32_t diag_record_boots_since(const diag_record_t * record, int64_t since_unix_s)
{
    uint32_t count = 0;
    for (size_t i = 0; i < record->restart_count; i++) {
        const int64_t at = record->restarts[i].boot_unix_s;
        if (at != 0 && at >= since_unix_s) {
            count++;
        }
    }
    return count;
}

bool diag_fan_check(diag_fan_t * fan, uint16_t duty_pct, uint16_t rpm)
{
    if (rpm >= DIAG_FAN_MIN_RPM) {
        fan->low_checks = 0;
        fan->stalled = false;
        return false;
    }
    if (duty_pct < DIAG_FAN_MIN_DUTY) {
        fan->low_checks = 0; // a fan that is meant to be slow or off; checks must be in a row
        return false;
    }
    if (fan->stalled) {
        return false; // a stall already counted
    }
    if (++fan->low_checks < DIAG_FAN_STALL_CHECKS) {
        return false;
    }
    fan->stalled = true;
    return true;
}
