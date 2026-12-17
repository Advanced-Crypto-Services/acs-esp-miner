#include "acs_autotune.h"

#include <stdlib.h>
#include <string.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "acs_presets.h"
#include "acs_event_log.h"
#include "nvs_config.h"
#include "vcore.h"

static const char * TAG = "autotune";

#define TARGET_ASIC_TEMP 60       // C
#define WARMUP_SECONDS 900        // 15 min after boot, unless already at target temp
#define NORMAL_INTERVAL_MS 300000 // 5 min between steps below 68 C
#define HOT_INTERVAL_MS 5000      // 5 s between steps at 68 C and above
#define HOT_TEMP 68
#define LOW_HASHRATE_RATIO 0.5f   // below 50% of expected counts as low
#define LOW_HASHRATE_LIMIT 3      // re-apply the preset after 3 low readings in a row

typedef struct {
    int16_t max_power;  // W
    uint16_t max_voltage_mv;
    uint16_t max_frequency_mhz;
    uint16_t min_voltage_mv;
    uint16_t min_frequency_mhz;
} AutotuneLimits;

// Limits copied unchanged from the ACS firmware (nvs_device.c).
static bool get_limits(Family family, AutotuneLimits * out)
{
    switch (family) {
    case MAX: *out = (AutotuneLimits){28, 1800, 1000, 1000, 350}; return true;
    case ULTRA: *out = (AutotuneLimits){25, 1300, 700, 1030, 420}; return true;
    case SUPRA: *out = (AutotuneLimits){25, 1400, 850, 1050, 420}; return true;
    case GAMMA: *out = (AutotuneLimits){25, 1220, 750, 950, 420}; return true;
    default: return false;
    }
}

void acs_autotune_step(GlobalState * GLOBAL_STATE)
{
    static TickType_t last_step = 0;
    static uint8_t low_hashrate_count = 0;

    if (nvs_config_get_u16(NVS_CONFIG_AUTOTUNE_FLAG) == 0) return;
    if (GLOBAL_STATE->SELF_TEST_MODULE.is_active) return;
    if (GLOBAL_STATE->SYSTEM_MODULE.overheat_mode) return;

    AutotuneLimits lim;
    if (!get_limits(GLOBAL_STATE->DEVICE_CONFIG.family.id, &lim)) return;

    PowerManagementModule * power = &GLOBAL_STATE->POWER_MANAGEMENT_MODULE;
    float temp = power->chip_temp_avg;
    float hashrate = GLOBAL_STATE->SYSTEM_MODULE.current_hashrate;
    float frequency = power->frequency_value;
    float power_w = power->power;

    if (temp <= 0 || temp >= 255) return; // sensor not ready
    if (hashrate <= 0) return;

    int64_t uptime_s = (esp_timer_get_time() - GLOBAL_STATE->SYSTEM_MODULE.start_time_us) / 1000000;
    if (uptime_s < WARMUP_SECONDS && temp < TARGET_ASIC_TEMP) return;

    uint32_t interval_ms = temp < HOT_TEMP ? NORMAL_INTERVAL_MS : HOT_INTERVAL_MS;
    TickType_t now = xTaskGetTickCount();
    if (last_step != 0 && (now - last_step) < pdMS_TO_TICKS(interval_ms)) return;
    last_step = now;

    uint16_t voltage = nvs_config_get_u16(NVS_CONFIG_ASIC_VOLTAGE);
    float expected = frequency * GLOBAL_STATE->DEVICE_CONFIG.family.asic.small_core_count *
                     GLOBAL_STATE->DEVICE_CONFIG.family.asic_count / 1000.0f;
    if (expected <= 0) return;

    ESP_LOGI(TAG, "temp %.1f C, %.0f mV (nvs %u), %.0f MHz, %.0f W, %.1f of %.1f GH/s",
             temp, power->core_voltage, voltage, frequency, power_w, hashrate, expected);

    // Safety: hashrate far below expected 3 times in a row -> back to the preset.
    if (hashrate < expected * LOW_HASHRATE_RATIO) {
        low_hashrate_count++;
        ESP_LOGW(TAG, "low hashrate %.1f GH/s (%u in a row)", hashrate, low_hashrate_count);
        if (low_hashrate_count >= LOW_HASHRATE_LIMIT) {
            char * preset = nvs_config_get_string(NVS_CONFIG_AUTOTUNE_PRESET);
            ESP_LOGE(TAG, "re-applying preset '%s'", preset ? preset : "balanced");
            char data[96];
            snprintf(data, sizeof(data), "{\"hashrate\":%.1f,\"expected\":%.1f}", hashrate, expected);
            acs_event_log("power", "critical", "Autotune safety reset - low hashrate", data);
            acs_apply_preset(GLOBAL_STATE, (preset && preset[0]) ? preset : "balanced");
            free(preset);
            low_hashrate_count = 0;
            return;
        }
    } else {
        low_hashrate_count = 0;
    }

    int temp_diff = (int) temp - TARGET_ASIC_TEMP;

    if (temp_diff >= -2 && temp_diff <= 2) {
        // At target temperature: raise voltage if hashrate is 20% low.
        if (hashrate < expected * 0.8f && voltage + 10 <= lim.max_voltage_mv) {
            ESP_LOGI(TAG, "hashrate low at target temp, voltage %u -> %u mV", voltage, voltage + 10);
            nvs_config_set_u16(NVS_CONFIG_ASIC_VOLTAGE, voltage + 10);
        }
        return;
    }

    if (temp_diff < -2) {
        // Cool: +2% frequency, +0.2% voltage, within limits and the power cap.
        if (frequency >= lim.max_frequency_mhz || power_w >= lim.max_power ||
            voltage >= lim.max_voltage_mv) {
            ESP_LOGI(TAG, "at frequency, voltage or power limit");
            return;
        }
        float new_freq = frequency * 1.02f;
        if (new_freq > lim.max_frequency_mhz) new_freq = lim.max_frequency_mhz;
        uint16_t new_volt = (uint16_t) (voltage * 1.002f);
        if (new_volt > lim.max_voltage_mv) new_volt = lim.max_voltage_mv;
        ESP_LOGI(TAG, "cool, %.0f -> %.0f MHz, %u -> %u mV", frequency, new_freq, voltage, new_volt);
        nvs_config_set_float(NVS_CONFIG_ASIC_FREQUENCY, new_freq);
        nvs_config_set_u16(NVS_CONFIG_ASIC_VOLTAGE, new_volt);
        return;
    }

    // Hot: -2% frequency, -0.2% voltage, not below the minimums.
    float new_freq = frequency * 0.98f;
    if (new_freq < lim.min_frequency_mhz) new_freq = lim.min_frequency_mhz;
    uint16_t new_volt = (uint16_t) (voltage * 0.998f);
    if (new_volt < lim.min_voltage_mv) new_volt = lim.min_voltage_mv;
    if ((uint16_t) new_freq == (uint16_t) frequency && new_volt == voltage) {
        ESP_LOGW(TAG, "hot at minimum limits, no further change");
        return;
    }
    ESP_LOGI(TAG, "hot, %.0f -> %.0f MHz, %u -> %u mV", frequency, new_freq, voltage, new_volt);
    if ((uint16_t) new_freq != (uint16_t) frequency) nvs_config_set_float(NVS_CONFIG_ASIC_FREQUENCY, new_freq);
    if (new_volt != voltage) nvs_config_set_u16(NVS_CONFIG_ASIC_VOLTAGE, new_volt);
}
