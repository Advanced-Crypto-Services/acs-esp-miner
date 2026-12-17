#ifndef ACS_COMPAT_H_
#define ACS_COMPAT_H_

#include <stdbool.h>
#include <stdint.h>
#include "cJSON.h"
#include "global_state.h"

// Bridges between the ACS web UI and display (built for the v2.5.1 API)
// and upstream v2.15, which keeps pools as JSON in NVS.

// Write one field of the pool at `index` and reload it into SYSTEM_MODULE.
bool acs_pool_set_field(GlobalState * GLOBAL_STATE, uint16_t index, const char * key, const char * str_value, int num_value);
// Same for the URL. A stratum+tcp:// or stratum+tls:// prefix also sets TLS.
bool acs_pool_set_url(GlobalState * GLOBAL_STATE, uint16_t index, const char * url);

// PATCH /api/system: accept the old flat keys (stratumURL, fallbackStratumURL,
// fanspeed, presetName...). Call before upstream's own settings check.
// Returns false when a value is invalid.
bool acs_compat_patch(GlobalState * GLOBAL_STATE, cJSON * root);

// GET /api/system/info: add the ACS fields (autotune, autotune_preset).
void acs_compat_info(cJSON * root);

#endif /* ACS_COMPAT_H_ */
