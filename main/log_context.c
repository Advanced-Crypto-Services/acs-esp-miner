#include "log_context.h"

#include <math.h>

#include "esp_app_desc.h"
#include "esp_system.h"
#include "esp_wifi.h"

static GlobalState * state;

void log_context_start(GlobalState * global_state)
{
    state = global_state;
}

static void add_rounded(cJSON * obj, const char * name, double value, double scale)
{
    if (isfinite(value)) {
        cJSON_AddNumberToObject(obj, name, round(value * scale) / scale);
    }
}

void log_context_add(cJSON * event)
{
    cJSON * ctx = cJSON_AddObjectToObject(event, "ctx");
    if (ctx == NULL) {
        return;
    }
    cJSON_AddStringToObject(ctx, "fw", esp_app_get_description()->version);
    cJSON_AddNumberToObject(ctx, "freeHeap", esp_get_free_heap_size());

    wifi_ap_record_t ap;
    if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
        cJSON_AddNumberToObject(ctx, "rssi", ap.rssi);
    }

    if (state == NULL) {
        return;
    }
    const PowerManagementModule * pm = &state->POWER_MANAGEMENT_MODULE;
    add_rounded(ctx, "temp", pm->chip_temp_avg, 10);
    add_rounded(ctx, "vrTemp", pm->vr_temp, 10);
    cJSON_AddNumberToObject(ctx, "fanRpm", pm->fan_rpm);
    cJSON_AddNumberToObject(ctx, "fanPct", pm->fan_perc);
    add_rounded(ctx, "frequency", pm->frequency_value, 1);
    add_rounded(ctx, "voltage", pm->voltage, 1);
    add_rounded(ctx, "power", pm->power, 10);
    add_rounded(ctx, "hashRate", state->SYSTEM_MODULE.current_hashrate, 10);
    cJSON_AddStringToObject(ctx, "pool", state->SYSTEM_MODULE.is_using_fallback ? "fallback" : "primary");
    cJSON_AddBoolToObject(ctx, "overheat", state->SYSTEM_MODULE.overheat_mode != 0);
}
