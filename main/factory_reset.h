#ifndef FACTORY_RESET_H_
#define FACTORY_RESET_H_

#include "esp_err.h"
#include <stdbool.h>

/*
 * Factory data vs. owner settings.
 *
 * The factory config (config-<board>.cvs) writes everything into the NVS
 * namespace "main": the unit's identity (ASIC model, board version, serial,
 * tuning) and the owner settings (Wi-Fi, pools, address). A factory reset
 * must clear the owner settings and keep the identity, or the miner cannot
 * boot into a working state.
 *
 * The identity keys are copied once into their own namespace "factory". A
 * reset erases "main" and copies them back. The copy lives in the same NVS
 * partition, so units in the field get this through an OTA update; no
 * partition table change is needed.
 */

/* Call once at boot, after NVS is initialised and before the config is read.
 * Saves the factory copy if it does not exist yet, and puts back any identity
 * key that "main" lost (for example, power was cut during a reset). */
void factory_reset_boot_check(void);

/* Clear all owner settings and keep the identity keys. Does not restart. */
esp_err_t factory_reset_clear_settings(void);

#endif /* FACTORY_RESET_H_ */
