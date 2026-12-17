/*
 * Lifetime record for support and preventive maintenance: boots, why the miner
 * restarted, run time, fan stalls and ASIC error totals. main/diagnostics.c keeps
 * one record in NVS (namespace "diag", which a factory reset keeps).
 *
 * Pure C with no FreeRTOS or ESP-IDF calls, so the Unity tests can run it anywhere.
 * The caller owns the record and any locking.
 */
#ifndef DIAG_RECORD_H
#define DIAG_RECORD_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define DIAG_RESTARTS_KEPT 8
#define DIAG_FW_LEN 24
#define DIAG_ASIC_SLOTS 8 // room for asic_diag_t counters, so a new counter keeps the layout

typedef enum
{
    DIAG_RESET_UNKNOWN,
    DIAG_RESET_POWER_ON, // power was applied, or came back after a loss
    DIAG_RESET_SOFTWARE, // the firmware restarted itself: API restart, update, settings
    DIAG_RESET_CRASH,    // panic or exception
    DIAG_RESET_WATCHDOG, // a task or interrupt watchdog fired
    DIAG_RESET_BROWNOUT, // the supply voltage dropped too low
    DIAG_RESET_OTHER,    // reset pin, deep sleep, USB, JTAG and the rest
    DIAG_RESET_COUNT,
} diag_reset_t;

/** JSON-friendly names in enum order. */
extern const char * const DIAG_RESET_NAMES[DIAG_RESET_COUNT];

typedef struct
{
    int64_t boot_unix_s; // wall clock at boot, 0 until the clock was set in that session
    uint32_t prev_run_s; // how long the session before this boot ran, as last saved
    uint8_t reason;      // diag_reset_t
    char fw[DIAG_FW_LEN];
} diag_restart_t;

typedef struct
{
    uint32_t magic;
    uint16_t version;
    uint16_t size; // sizeof(diag_record_t), so a layout change starts a new record
    uint32_t boots;
    uint32_t resets[DIAG_RESET_COUNT];
    uint64_t run_s;     // lifetime run time
    uint32_t session_s; // run time of the current session at the last tick
    uint32_t fan_stalls;
    uint32_t asic[DIAG_ASIC_SLOTS]; // lifetime ASIC error totals
    uint8_t restart_count;
    uint8_t restart_next; // index the next boot writes to
    diag_restart_t restarts[DIAG_RESTARTS_KEPT];
} diag_record_t;

/** Start an empty record. */
void diag_record_init(diag_record_t * record);

/** True when the record has this firmware's magic, version and size. */
bool diag_record_valid(const diag_record_t * record);

/**
 * Count a boot: add 1 to boots and to the reason, and keep a restart entry with the run time
 * of the session before. Keeps the newest DIAG_RESTARTS_KEPT entries.
 */
void diag_record_boot(diag_record_t * record, diag_reset_t reason, const char * fw);

/** Set the wall clock of the newest boot, once the clock is set. Ignores 0 and a later call. */
void diag_record_set_boot_time(diag_record_t * record, int64_t boot_unix_s);

/** Add the run time since the last tick to the lifetime total. `uptime_s` is seconds since boot. */
void diag_record_tick(diag_record_t * record, uint32_t uptime_s);

/** Copy up to `max` restart entries, newest first. Returns the number copied. */
size_t diag_record_restarts(const diag_record_t * record, diag_restart_t * out, size_t max);

/** Count the kept boots at or after `since_unix_s`. Boots with an unknown time do not count. */
uint32_t diag_record_boots_since(const diag_record_t * record, int64_t since_unix_s);

/*
 * Fan stall check. Call it at a steady rate with the fan duty and the measured speed.
 * A stall is a duty of DIAG_FAN_MIN_DUTY or more with less than DIAG_FAN_MIN_RPM for
 * DIAG_FAN_STALL_CHECKS calls in a row.
 */
#define DIAG_FAN_MIN_DUTY 20
#define DIAG_FAN_MIN_RPM 200
#define DIAG_FAN_STALL_CHECKS 3

typedef struct
{
    uint8_t low_checks;
    bool stalled;
} diag_fan_t;

/** Returns true once when a stall starts. `fan->stalled` stays true until the fan turns again. */
bool diag_fan_check(diag_fan_t * fan, uint16_t duty_pct, uint16_t rpm);

#endif // DIAG_RECORD_H
