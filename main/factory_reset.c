#include "factory_reset.h"

#include <string.h>

#include "esp_log.h"
#include "nvs.h"
#include "nvs_config.h"

static const char * TAG = "factory_reset";

#define MAIN_NAMESPACE "main"
#define FACTORY_NAMESPACE "factory"
#define FACTORY_DONE_KEY "saved"
#define STR_MAX 64

typedef enum { KEY_STR, KEY_U16 } key_type_t;

typedef struct {
    const char * key;
    key_type_t type;
} key_def_t;

/* Written by the factory config. Saved once into "factory" and put back
 * after a reset, so a reset returns these to their factory values. */
static const key_def_t FACTORY_KEYS[] = {
    {NVS_CONFIG_ASIC_MODEL, KEY_STR},
    {NVS_CONFIG_DEVICE_MODEL, KEY_STR},
    {NVS_CONFIG_BOARD_VERSION, KEY_STR},
    {NVS_CONFIG_SERIAL_NUMBER, KEY_STR},
    {NVS_CONFIG_BUILD_DATE, KEY_STR},
    {NVS_CONFIG_ASIC_FREQ, KEY_U16},
    {NVS_CONFIG_ASIC_VOLTAGE, KEY_U16},
    {NVS_CONFIG_FLIP_SCREEN, KEY_U16},
    {NVS_CONFIG_INVERT_SCREEN, KEY_U16},
    {NVS_CONFIG_INVERT_FAN_POLARITY, KEY_U16},
    {NVS_CONFIG_AUTO_FAN_SPEED, KEY_U16},
    {NVS_CONFIG_FAN_SPEED, KEY_U16},
    {NVS_CONFIG_AUTOTUNE_FLAG, KEY_U16},
    {NVS_CONFIG_AUTOTUNE_PRESET, KEY_STR},
};

/* Lifetime health records. Kept with their current values through a reset,
 * so support and RMA checks still see them. */
static const key_def_t HEALTH_KEYS[] = {
    {NVS_CONFIG_HIGHEST_FREQUENCY, KEY_U16},
    {NVS_CONFIG_HIGHEST_DOMAIN_VOLTAGE, KEY_U16},
    {NVS_CONFIG_HIGHEST_TEMPERATURE, KEY_U16},
    {NVS_CONFIG_OVERHEAT_COUNT, KEY_U16},
    {NVS_CONFIG_OVERVOLT_COUNT, KEY_U16},
    {NVS_CONFIG_OVERPOWER_COUNT, KEY_U16},
};

#define COUNT(a) (sizeof(a) / sizeof((a)[0]))

typedef struct {
    bool present;
    uint16_t u16;
    char str[STR_MAX];
} key_value_t;

static bool read_key(nvs_handle_t h, const key_def_t * def, key_value_t * out)
{
    out->present = false;
    if (def->type == KEY_U16) {
        out->present = nvs_get_u16(h, def->key, &out->u16) == ESP_OK;
    } else {
        size_t len = sizeof(out->str);
        out->present = nvs_get_str(h, def->key, out->str, &len) == ESP_OK;
    }
    return out->present;
}

static esp_err_t write_key(nvs_handle_t h, const key_def_t * def, const key_value_t * v)
{
    if (!v->present) return ESP_OK;
    return def->type == KEY_U16 ? nvs_set_u16(h, def->key, v->u16) : nvs_set_str(h, def->key, v->str);
}

/* Copy each key in `defs` from `from` to `to`. With only_missing, a key that
 * `to` already has is left alone. */
static esp_err_t copy_keys(nvs_handle_t from, nvs_handle_t to, const key_def_t * defs, size_t n, bool only_missing)
{
    for (size_t i = 0; i < n; i++) {
        key_value_t v;
        if (!read_key(from, &defs[i], &v)) continue;
        if (only_missing) {
            key_value_t existing;
            if (read_key(to, &defs[i], &existing)) continue;
            ESP_LOGW(TAG, "Restoring missing factory key %s", defs[i].key);
        }
        esp_err_t err = write_key(to, &defs[i], &v);
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "Could not write %s: %s", defs[i].key, esp_err_to_name(err));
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

    key_value_t asic;
    if (!read_key(main_h, &FACTORY_KEYS[0], &asic)) {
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

    err = save_factory_copy(main_h, factory_h);
    if (err != ESP_OK) {
        // Without a copy, erasing "main" would lose the identity.
        ESP_LOGE(TAG, "Factory reset refused: no factory copy (%s)", esp_err_to_name(err));
        goto done;
    }

    key_value_t health[COUNT(HEALTH_KEYS)];
    for (size_t i = 0; i < COUNT(HEALTH_KEYS); i++) {
        read_key(main_h, &HEALTH_KEYS[i], &health[i]);
    }

    err = nvs_erase_all(main_h);
    if (err == ESP_OK) err = copy_keys(factory_h, main_h, FACTORY_KEYS, COUNT(FACTORY_KEYS), false);
    for (size_t i = 0; err == ESP_OK && i < COUNT(HEALTH_KEYS); i++) {
        err = write_key(main_h, &HEALTH_KEYS[i], &health[i]);
    }
    // The factory self test already passed; do not run it for the owner.
    if (err == ESP_OK) err = nvs_set_u16(main_h, NVS_CONFIG_SELF_TEST, 0);
    if (err == ESP_OK) err = nvs_commit(main_h);

    if (err == ESP_OK) {
        ESP_LOGI(TAG, "Owner settings cleared");
    } else {
        ESP_LOGE(TAG, "Factory reset failed: %s", esp_err_to_name(err));
    }

done:
    nvs_close(factory_h);
    nvs_close(main_h);
    return err;
}
