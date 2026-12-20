/*
 * Helpers for the event log and the live console. Plain C with no ESP-IDF calls, so the
 * host tests can run them.
 */
#ifndef LOG_UTIL_H
#define LOG_UTIL_H

#include <stddef.h>

/**
 * One spelling per level. Returns "debug", "info", "warning", "error" or "critical".
 * "warn" becomes "warning", "fatal" becomes "critical", NULL or unknown becomes "info".
 */
const char * log_level_normalize(const char * level);

/**
 * Copy a console line to `out` with secrets hidden:
 * - mining.authorize: both params become "***" (user and pool password).
 * - mining.submit: the user (first param) keeps its first 6 and last 4 characters.
 * - "Password: <value>" and "password=<value>": the rest of the line becomes "***".
 * Always ends `out` with '\0'. Returns the length written.
 */
size_t log_mask_secrets(const char * in, char * out, size_t out_len);

#endif // LOG_UTIL_H
