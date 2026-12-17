#include "factory_reset.h"

#include <stdlib.h>
#include <string.h>

#include "esp_log.h"
#include "nvs.h"

// ACS: identity-keeping factory reset, ported from the ACS v2.5.1-based
// firmware. Upstream changed several NVS value types (for example bools are
// u16, the ASIC frequency is a string in "asicfrequency_f"), so keys are copied
// by name with whatever type they have in flash, not by a fixed type.

static const char * TAG = "factory_reset";

#define MAIN_NAMESPACE "main"
#define FACTORY_NAMESPACE "factory"
#define FACTORY_DONE_KEY "saved"

/* Written by the factory config (config-*.cvs). Saved once into "factory" and
 * put back after a reset. Legacy and current upstream names are both listed:
 * upstream migrates a legacy key only when the current key is missing, which
 * is the case right after a reset. */
static const char * const FACTORY_KEYS[] = {
    "asicmodel", // first: a factory copy is saved only if this exists
    "devicemodel", "boardversion", "serialnumber", "builddate",
    "asicfrequency", "asicfrequency_f", "asicvoltage",
    "flipscreen", "rotation", "invertscreen", "invertfanpol",
    "autofanspeed", "fanspeed", "manualfanspeed",
    "autotune", "preset", "uaproduct",
    // Upstream board overrides, present only if the factory config sets them
    "plug_sense", "asic_enable", "EMC2101", "EMC2103", "EMC2302", "emc_int_temp",
    "emc_ideality_f", "emc_beta_comp", "temp_offset", "DS4432U", "INA260", "TPS546",
    "TMP1075", "power_cons_tgt", "nominal_voltage",
    "selftest_temp", "selftest_warm", "selftest_max", "selftest_fan",
    "tps546_phase", "tps546_vin_on", "tps546_vin_off", "tps546_vin_uvw", "tps546_vin_ovf",
    "tps546_scale", "tps546_vout_min", "tps546_vout_max", "tps546_vout_cmd",
    "tps546_oc_warn", "tps546_oc_fault", "tps546_stack", "tps546_sync", "tps546_freq",
};

/* Lifetime health records. Kept with their current values through a reset,
 * so support and RMA checks still see them. */
static const char * const HEALTH_KEYS[] = {
    "highfreq", "highdomvolt", "hightemp", "overheat", "overvolt", "overpower",
    "total_uptime", "cum_hashes_hi", "cum_hashes_lo",
};

#define COUNT(a) (sizeof(a) / sizeof((a)[0]))

typedef struct {
    nvs_type_t type; // NVS_TYPE_ANY means not present
    uint64_t num;
    void * data;     // string or blob
    size_t len;
} key_value_t;

static void free_value(key_value_t * v)
{
    free(v->data);
    v->data = NULL;
    v->type = NVS_TYPE_ANY;
}

static bool read_key(nvs_handle_t h, const char * key, key_value_t * out)
{
    memset(out, 0, sizeof(*out));
    out->type = NVS_TYPE_ANY;
    nvs_type_t type;
    if (nvs_find_key(h, key, &type) != ESP_OK) return false;

    esp_err_t err = ESP_FAIL;
    switch (type) {
    case NVS_TYPE_U8: { uint8_t x; err = nvs_get_u8(h, key, &x); out->num = x; break; }
    case NVS_TYPE_I8: { int8_t x; err = nvs_get_i8(h, key, &x); out->num = (uint64_t)(int64_t)x; break; }
    case NVS_TYPE_U16: { uint16_t x; err = nvs_get_u16(h, key, &x); out->num = x; break; }
    case NVS_TYPE_I16: { int16_t x; err = nvs_get_i16(h, key, &x); out->num = (uint64_t)(int64_t)x; break; }
    case NVS_TYPE_U32: { uint32_t x; err = nvs_get_u32(h, key, &x); out->num = x; break; }
    case NVS_TYPE_I32: { int32_t x; err = nvs_get_i32(h, key, &x); out->num = (uint64_t)(int64_t)x; break; }
    case NVS_TYPE_U64: { err = nvs_get_u64(h, key, &out->num); break; }
    case NVS_TYPE_I64: { int64_t x; err = nvs_get_i64(h, key, &x); out->num = (uint64_t)x; break; }
    case NVS_TYPE_STR:
        err = nvs_get_str(h, key, NULL, &out->len);
        if (err == ESP_OK && (out->data = malloc(out->len)) != NULL) {
            err = nvs_get_str(h, key, out->data, &out->len);
        } else if (err == ESP_OK) {
            err = ESP_ERR_NO_MEM;
        }
        break;
    case NVS_TYPE_BLOB:
        err = nvs_get_blob(h, key, NULL, &out->len);
        if (err == ESP_OK && (out->data = malloc(out->len ? out->len : 1)) != NULL) {
            err = nvs_get_blob(h, key, out->data, &out->len);
        } else if (err == ESP_OK) {
            err = ESP_ERR_NO_MEM;
        }
        break;
    default:
        break;
    }
    if (err != ESP_OK) {
        free_value(out);
        return false;
    }
    out->type = type;
    return true;
}

static esp_err_t write_key(nvs_handle_t h, const char * key, const key_value_t * v)
{
    switch (v->type) {
    case NVS_TYPE_ANY: return ESP_OK;
    case NVS_TYPE_U8: return nvs_set_u8(h, key, (uint8_t)v->num);
    case NVS_TYPE_I8: return nvs_set_i8(h, key, (int8_t)(int64_t)v->num);
    case NVS_TYPE_U16: return nvs_set_u16(h, key, (uint16_t)v->num);
    case NVS_TYPE_I16: return nvs_set_i16(h, key, (int16_t)(int64_t)v->num);
    case NVS_TYPE_U32: return nvs_set_u32(h, key, (uint32_t)v->num);
    case NVS_TYPE_I32: return nvs_set_i32(h, key, (int32_t)(int64_t)v->num);
    case NVS_TYPE_U64: return nvs_set_u64(h, key, v->num);
    case NVS_TYPE_I64: return nvs_set_i64(h, key, (int64_t)v->num);
    case NVS_TYPE_STR: return nvs_set_str(h, key, v->data);
    case NVS_TYPE_BLOB: return nvs_set_blob(h, key, v->data, v->len);
    default: return ESP_ERR_NOT_SUPPORTED;
    }
}

/* Copy each key from `from` to `to`. With only_missing, a key that `to`
 * already has is left alone. */
static esp_err_t copy_keys(nvs_handle_t from, nvs_handle_t to, const char * const * keys, size_t n, bool only_missing)
{
    for (size_t i = 0; i < n; i++) {
        if (only_missing && nvs_find_key(to, keys[i], NULL) == ESP_OK) continue;
        key_value_t v;
        if (!read_key(from, keys[i], &v)) continue;
        if (only_missing) ESP_LOGW(TAG, "Restoring missing factory key %s", keys[i]);
        esp_err_t err = write_key(to, keys[i], &v);
        free_value(&v);
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "Could not write %s: %s", keys[i], esp_err_to_name(err));
            return err;
        }
    }
    return ESP_OK;
}

static bool factory_copy_saved(nvs_handle_t factory)
{
    uint8_t done = 0;
    return nvs_get_u8(factory, FACTORY_DONE_KEY, &done) == ESP_OK && done == 1;
}

static esp_err_t open_both(nvs_handle_t * main_h, nvs_handle_t * factory_h)
{
    esp_err_t err = nvs_open(MAIN_NAMESPACE, NVS_READWRITE, main_h);
    if (err != ESP_OK) return err;
    err = nvs_open(FACTORY_NAMESPACE, NVS_READWRITE, factory_h);
    if (err != ESP_OK) nvs_close(*main_h);
    return err;
}

/* Save the factory copy if it is missing and "main" has an identity to save. */
static esp_err_t save_factory_copy(nvs_handle_t main_h, nvs_handle_t factory_h)
{
    if (factory_copy_saved(factory_h)) return ESP_OK;

    if (nvs_find_key(main_h, FACTORY_KEYS[0], NULL) != ESP_OK) {
        ESP_LOGW(TAG, "No ASIC model in NVS; factory copy not saved");
        return ESP_ERR_NOT_FOUND;
    }
    esp_err_t err = copy_keys(main_h, factory_h, FACTORY_KEYS, COUNT(FACTORY_KEYS), false);
    if (err == ESP_OK) err = nvs_set_u8(factory_h, FACTORY_DONE_KEY, 1);
    if (err == ESP_OK) err = nvs_commit(factory_h);
    if (err == ESP_OK) ESP_LOGI(TAG, "Factory copy saved");
    return err;
}

void factory_reset_boot_check(void)
{
    nvs_handle_t main_h, factory_h;
    if (open_both(&main_h, &factory_h) != ESP_OK) {
        ESP_LOGE(TAG, "Could not open NVS");
        return;
    }
    if (factory_copy_saved(factory_h)) {
        if (copy_keys(factory_h, main_h, FACTORY_KEYS, COUNT(FACTORY_KEYS), true) == ESP_OK) {
            nvs_commit(main_h);
        }
    } else {
        save_factory_copy(main_h, factory_h);
    }
    nvs_close(factory_h);
    nvs_close(main_h);
}

esp_err_t factory_reset_clear_settings(void)
{
    nvs_handle_t main_h, factory_h;
    esp_err_t err = open_both(&main_h, &factory_h);
    if (err != ESP_OK) return err;

    key_value_t health[COUNT(HEALTH_KEYS)];
    memset(health, 0, sizeof(health));

    err = save_factory_copy(main_h, factory_h);
    if (err != ESP_OK) {
        // Without a copy, erasing "main" would lose the identity.
        ESP_LOGE(TAG, "Factory reset refused: no factory copy (%s)", esp_err_to_name(err));
        goto done;
    }

    for (size_t i = 0; i < COUNT(HEALTH_KEYS); i++) {
        read_key(main_h, HEALTH_KEYS[i], &health[i]);
    }

    err = nvs_erase_all(main_h);
    if (err == ESP_OK) err = copy_keys(factory_h, main_h, FACTORY_KEYS, COUNT(FACTORY_KEYS), false);
    for (size_t i = 0; err == ESP_OK && i < COUNT(HEALTH_KEYS); i++) {
        err = write_key(main_h, HEALTH_KEYS[i], &health[i]);
    }
    // The factory self test already passed; do not run it for the owner.
    // Upstream stores bools as u16.
    if (err == ESP_OK) err = nvs_set_u16(main_h, "selftest", 0);
    if (err == ESP_OK) err = nvs_commit(main_h);

    if (err == ESP_OK) {
        ESP_LOGI(TAG, "Owner settings cleared");
    } else {
        ESP_LOGE(TAG, "Factory reset failed: %s", esp_err_to_name(err));
    }

done:
    for (size_t i = 0; i < COUNT(HEALTH_KEYS); i++) {
        free_value(&health[i]);
    }
    nvs_close(factory_h);
    nvs_close(main_h);
    return err;
}
