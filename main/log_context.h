/*
 * Context for event log entries. Every event carries the miner's state at that moment
 * (temperatures, fan, frequency, power, hashrate, pool, Wi-Fi signal, firmware), so one
 * event answers "what was the miner doing" without a second lookup. See docs in
 * http_server/APIreadme.md, "Event fields".
 */
#ifndef MAIN_LOG_CONTEXT_H
#define MAIN_LOG_CONTEXT_H

#include "cJSON.h"
#include "global_state.h"

/** Give the context the miner state. Events before this call carry only fw, heap and rssi. */
void log_context_start(GlobalState * global_state);

/** Add a "ctx" object to `event`. Reads cached values only, no I2C or NVS. */
void log_context_add(cJSON * event);

#endif // MAIN_LOG_CONTEXT_H
