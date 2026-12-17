#ifndef ACS_PRESETS_H_
#define ACS_PRESETS_H_

#include <stdbool.h>
#include "global_state.h"

// ACS performance presets (quiet, balanced, turbo), ported from the ACS
// v2.5.1-based firmware. Each sets core voltage, ASIC frequency and a fixed
// fan speed for the board family, stores the preset name and turns autotune on.
bool acs_apply_preset(GlobalState * GLOBAL_STATE, const char * preset_name);

#endif /* ACS_PRESETS_H_ */
