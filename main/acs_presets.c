#include "acs_presets.h"

#include <string.h>
#include "esp_log.h"
#include "nvs_config.h"
#include "acs_event_log.h"

static const char * TAG = "acs_presets";

typedef struct {
    const char * name;
    uint16_t domain_voltage_mv;
    uint16_t frequency_mhz;
    uint8_t fan_speed_percent;
} DevicePreset;

// Values copied unchanged from the ACS firmware (power_management_task.c).
static const DevicePreset MAX_PRESETS[] = {
    {"quiet", 1100, 450, 50},
    {"balanced", 1200, 550, 65},
    {"turbo", 1400, 750, 100},
};
static const DevicePreset ULTRA_PRESETS[] = {
    {"quiet", 1130, 420, 25},
    {"balanced", 1190, 490, 35},
    {"turbo", 1250, 625, 95},
};
static const DevicePreset SUPRA_PRESETS[] = {
    {"quiet", 1100, 425, 25},
    {"balanced", 1200, 575, 35},
    {"turbo", 1350, 750, 95},
};
static const DevicePreset GAMMA_PRESETS[] = {
    {"quiet", 1000, 400, 25},
    {"balanced", 1090, 490, 35},
    {"turbo", 1160, 600, 95},
};

#define COUNT(a) (sizeof(a) / sizeof((a)[0]))

bool acs_apply_preset(GlobalState * GLOBAL_STATE, const char * preset_name)
{
    const DevicePreset * presets = NULL;
    size_t count = 0;
    Family family = GLOBAL_STATE->DEVICE_CONFIG.family.id;

    switch (family) {
    case MAX: presets = MAX_PRESETS; count = COUNT(MAX_PRESETS); break;
    case ULTRA: presets = ULTRA_PRESETS; count = COUNT(ULTRA_PRESETS); break;
    case SUPRA: presets = SUPRA_PRESETS; count = COUNT(SUPRA_PRESETS); break;
    case GAMMA: presets = GAMMA_PRESETS; count = COUNT(GAMMA_PRESETS); break;
    default:
        // No ACS presets for the newer upstream families (Hex, Duo, Turbo...).
        ESP_LOGW(TAG, "No presets for board family %d", family);
        return false;
    }

    const DevicePreset * selected = NULL;
    for (size_t i = 0; i < count && preset_name != NULL; i++) {
        if (strcmp(presets[i].name, preset_name) == 0) {
            selected = &presets[i];
            break;
        }
    }
    if (selected == NULL) {
        ESP_LOGW(TAG, "Unknown preset '%s' for board family %d", preset_name ? preset_name : "", family);
        return false;
    }

    ESP_LOGI(TAG, "Applying preset \"%s\": %umV, %uMHz, %u%% fan", selected->name,
             selected->domain_voltage_mv, selected->frequency_mhz, selected->fan_speed_percent);

    // Fan to full first, for safety, before voltage and frequency change.
    nvs_config_set_bool(NVS_CONFIG_AUTO_FAN_SPEED, false);
    nvs_config_set_u16(NVS_CONFIG_MANUAL_FAN_SPEED, 100);
    nvs_config_set_u16(NVS_CONFIG_ASIC_VOLTAGE, selected->domain_voltage_mv);
    nvs_config_set_float(NVS_CONFIG_ASIC_FREQUENCY, (float)selected->frequency_mhz);
    nvs_config_set_u16(NVS_CONFIG_MANUAL_FAN_SPEED, selected->fan_speed_percent);
    nvs_config_set_string(NVS_CONFIG_AUTOTUNE_PRESET, selected->name);
    nvs_config_set_u16(NVS_CONFIG_AUTOTUNE_FLAG, 1);

    char data[96];
    snprintf(data, sizeof(data), "{\"preset\":\"%s\",\"voltage\":%u,\"frequency\":%u,\"fan\":%u}",
             selected->name, selected->domain_voltage_mv, selected->frequency_mhz, selected->fan_speed_percent);
    acs_event_log("power", "info", "Preset applied", data);
    return true;
}
