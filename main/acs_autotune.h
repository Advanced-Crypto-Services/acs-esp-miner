#ifndef ACS_AUTOTUNE_H_
#define ACS_AUTOTUNE_H_

#include "global_state.h"

// ACS autotune, ported from the ACS v2.5.1-based firmware.
// Call once per power management loop, after the pause, fault and overheat
// checks. It holds the ASIC near 60 C by changing the frequency and core
// voltage in NVS; the power management loop applies the new values.
// Turned off by NVS key "autotune" = 0.
void acs_autotune_step(GlobalState * GLOBAL_STATE);

#endif /* ACS_AUTOTUNE_H_ */
