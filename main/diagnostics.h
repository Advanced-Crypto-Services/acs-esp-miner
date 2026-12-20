/*
 * Lifetime diagnostics for support and preventive maintenance: boots and restart reasons,
 * run time, fan stalls, ASIC error totals and the last crash summary. Kept in NVS
 * namespace "diag", which a factory reset keeps, so an RMA unit still has its history.
 * Served by GET /api/system/diagnostics.
 */
#ifndef MAIN_DIAGNOSTICS_H
#define MAIN_DIAGNOSTICS_H

#include "cJSON.h"
#include "global_state.h"

/** Count this boot and its reset reason. Call once, right after NVS starts. */
void diagnostics_init(void);

/** Start the 5 s check (fan stall, wall clock) and the 10 minute save. */
void diagnostics_start(GlobalState * global_state);

/** Boot number of this session (1 for the first boot), 0 before diagnostics_init. */
uint32_t diagnostics_boot_number(void);

/** Add the diagnostics fields to `root`. */
void diagnostics_add_json(cJSON * root);

#endif // MAIN_DIAGNOSTICS_H
