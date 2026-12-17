#ifndef ACS_EVENT_LOG_H_
#define ACS_EVENT_LOG_H_

#include "cJSON.h"
#include "esp_err.h"

// ACS event log on the "data" partition (/data/logs), ported from the ACS
// v2.5.1 firmware's dataBase. Same files and JSON shape, so a unit keeps its
// log through the update. Read by the web UI at /api/logs/{recent,error,critical}.

typedef enum {
    ACS_LOG_RECENT,   // last 100 events, any level
    ACS_LOG_ERROR,    // error and critical, last 200
    ACS_LOG_CRITICAL, // critical only, last 100
} AcsLogKind;

esp_err_t acs_event_log_init(void);

// level: "info", "warning", "error" or "critical". data: a JSON object as
// text, or NULL. Safe to call from any task; does nothing before init.
void acs_event_log(const char * type, const char * level, const char * message, const char * data);

// Builds the API answer for one log (newest `limit` entries, oldest first).
// The caller frees *out with cJSON_Delete.
esp_err_t acs_event_log_get(AcsLogKind kind, int limit, cJSON ** out);

#endif /* ACS_EVENT_LOG_H_ */
