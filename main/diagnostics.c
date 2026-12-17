#include "diagnostics.h"

#include <inttypes.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>

#include "asic_diag.h"
#include "diag_record.h"
#include "esp_app_desc.h"
#include "esp_core_dump.h"
#include "esp_log.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_config.h"

static const char * TAG = "diagnostics";

#define NVS_NAMESPACE "diag"
#define NVS_KEY "record"
#define CHECK_PERIOD_MS 5000
#define SAVE_EVERY_CHECKS 120          // 10 minutes
#define CLOCK_IS_SET_S 1700000000      // an earlier wall clock means that nobody set it
#define DAY_S (24 * 60 * 60)
#define TASK_STACK 3072
#define TASK_PRIORITY 3

static diag_record_t record;
static uint32_t asic_base[DIAG_ASIC_SLOTS]; // lifetime totals at boot
static SemaphoreHandle_t mutex;
static GlobalState * state;
static diag_fan_t fan;
static bool started;

static uint32_t uptime_s(void)
{
    return (uint32_t) (esp_timer_get_time() / 1000000);
}

static diag_reset_t reason_from_esp(esp_reset_reason_t reason)
{
    switch (reason) {
        case ESP_RST_POWERON:
            return DIAG_RESET_POWER_ON;
        case ESP_RST_SW:
            return DIAG_RESET_SOFTWARE;
        case ESP_RST_PANIC:
            return DIAG_RESET_CRASH;
        case ESP_RST_INT_WDT:
        case ESP_RST_TASK_WDT:
        case ESP_RST_WDT:
            return DIAG_RESET_WATCHDOG;
        case ESP_RST_BROWNOUT:
            return DIAG_RESET_BROWNOUT;
        case ESP_RST_UNKNOWN:
            return DIAG_RESET_UNKNOWN;
        default:
            return DIAG_RESET_OTHER;
    }
}

// Caller holds the mutex, or nothing else runs yet.
static void update_totals(void)
{
    diag_record_tick(&record, uptime_s());
    for (unsigned i = 0; i < ASIC_DIAG_COUNT; i++) {
        record.asic[i] = asic_base[i] + asic_diag_get((asic_diag_t) i);
    }
}

// Caller holds the mutex, or nothing else runs yet.
static void save(void)
{
    nvs_handle_t handle;
    esp_err_t err = nvs_open(NVS_NAMESPACE, NVS_READWRITE, &handle);
    if (err == ESP_OK) {
        err = nvs_set_blob(handle, NVS_KEY, &record, sizeof(record));
        if (err == ESP_OK) {
            err = nvs_commit(handle);
        }
        nvs_close(handle);
    }
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "Save failed: %s", esp_err_to_name(err));
    }
}

static void load(void)
{
    nvs_handle_t handle;
    size_t size = sizeof(record);
    bool ok = nvs_open(NVS_NAMESPACE, NVS_READONLY, &handle) == ESP_OK;
    if (ok) {
        ok = nvs_get_blob(handle, NVS_KEY, &record, &size) == ESP_OK && size == sizeof(record);
        nvs_close(handle);
    }
    if (!ok || !diag_record_valid(&record)) {
        ESP_LOGI(TAG, "No diagnostics record yet, starting a new one");
        diag_record_init(&record);
    }
}

void diagnostics_init(void)
{
    load();
    const esp_reset_reason_t esp_reason = esp_reset_reason();
    diag_record_boot(&record, reason_from_esp(esp_reason), esp_app_get_description()->version);
    memcpy(asic_base, record.asic, sizeof(asic_base));
    save();
    ESP_LOGI(TAG, "Boot %" PRIu32 ", reset reason %d (%s)", record.boots, esp_reason,
             DIAG_RESET_NAMES[record.restarts[(record.restart_next + DIAG_RESTARTS_KEPT - 1) % DIAG_RESTARTS_KEPT].reason]);
}

static void on_shutdown(void)
{
    if (mutex != NULL && xSemaphoreTake(mutex, pdMS_TO_TICKS(500)) == pdTRUE) {
        update_totals();
        save();
        xSemaphoreGive(mutex);
    }
}

static void check_task(void * arg)
{
    uint32_t checks = 0;
    bool boot_time_set = false;
    while (1) {
        vTaskDelay(pdMS_TO_TICKS(CHECK_PERIOD_MS));
        bool must_save = ++checks % SAVE_EVERY_CHECKS == 0;

        const uint16_t duty = state->POWER_MANAGEMENT_MODULE.fan_perc;
        const uint16_t rpm = state->POWER_MANAGEMENT_MODULE.fan_rpm;

        xSemaphoreTake(mutex, portMAX_DELAY);
        if (diag_fan_check(&fan, duty, rpm)) {
            record.fan_stalls++;
            must_save = true;
            ESP_LOGW(TAG, "Fan stall: duty %u%%, %u rpm", duty, rpm);
        }
        const time_t now = time(NULL);
        if (!boot_time_set && now > CLOCK_IS_SET_S) {
            diag_record_set_boot_time(&record, (int64_t) now - uptime_s());
            boot_time_set = true;
            must_save = true;
        }
        if (must_save) {
            update_totals();
            save();
        }
        xSemaphoreGive(mutex);
    }
}

uint32_t diagnostics_boot_number(void)
{
    return record.boots;
}

void diagnostics_start(GlobalState * global_state)
{
    if (started) {
        return;
    }
    state = global_state;
    mutex = xSemaphoreCreateMutex();
    if (mutex == NULL || xTaskCreate(check_task, "diagnostics", TASK_STACK, NULL, TASK_PRIORITY, NULL) != pdPASS) {
        ESP_LOGE(TAG, "Could not start diagnostics");
        return;
    }
    esp_register_shutdown_handler(on_shutdown);
    started = true;
}

static void add_asic(cJSON * parent, const char * name, const uint32_t * counts)
{
    cJSON * obj = cJSON_AddObjectToObject(parent, name);
    for (unsigned i = 0; i < ASIC_DIAG_COUNT; i++) {
        cJSON_AddNumberToObject(obj, ASIC_DIAG_NAMES[i], counts[i]);
    }
}

static void add_crash(cJSON * root)
{
#if CONFIG_ESP_COREDUMP_ENABLE_TO_FLASH && CONFIG_ESP_COREDUMP_DATA_FORMAT_ELF
    esp_core_dump_summary_t * summary = malloc(sizeof(*summary));
    if (summary != NULL && esp_core_dump_image_check() == ESP_OK && esp_core_dump_get_summary(summary) == ESP_OK) {
        cJSON * crash = cJSON_AddObjectToObject(root, "lastCrash");
        char hex[12];
        summary->exc_task[sizeof(summary->exc_task) - 1] = '\0';
        cJSON_AddStringToObject(crash, "task", summary->exc_task);
        snprintf(hex, sizeof(hex), "0x%08" PRIx32, summary->exc_pc);
        cJSON_AddStringToObject(crash, "pc", hex);
        cJSON * trace = cJSON_AddArrayToObject(crash, "backtrace");
        const uint32_t depth = summary->exc_bt_info.depth < 16 ? summary->exc_bt_info.depth : 16;
        for (uint32_t i = 0; i < depth; i++) {
            snprintf(hex, sizeof(hex), "0x%08" PRIx32, summary->exc_bt_info.bt[i]);
            cJSON_AddItemToArray(trace, cJSON_CreateString(hex));
        }
        cJSON_AddBoolToObject(crash, "backtraceCorrupted", summary->exc_bt_info.corrupted);
        char sha[APP_ELF_SHA256_SZ + 1];
        memcpy(sha, summary->app_elf_sha256, APP_ELF_SHA256_SZ);
        sha[APP_ELF_SHA256_SZ] = '\0';
        cJSON_AddStringToObject(crash, "elfSha256", (const char *) sha);
    } else {
        cJSON_AddNullToObject(root, "lastCrash");
    }
    free(summary);
#else
    cJSON_AddNullToObject(root, "lastCrash");
#endif
}

void diagnostics_add_json(cJSON * root)
{
    if (!started || xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) != pdTRUE) {
        cJSON_AddBoolToObject(root, "available", false);
        return;
    }
    update_totals();
    diag_record_t copy = record;
    const bool stalled = fan.stalled;
    xSemaphoreGive(mutex);

    cJSON_AddBoolToObject(root, "available", true);
    cJSON_AddStringToObject(root, "firmware", esp_app_get_description()->version);
    cJSON_AddStringToObject(root, "idfVersion", esp_app_get_description()->idf_ver);
    cJSON_AddNumberToObject(root, "uptimeSeconds", uptime_s());

    const time_t now = time(NULL);
    const bool clock_set = now > CLOCK_IS_SET_S;
    cJSON_AddBoolToObject(root, "clockSet", clock_set);
    if (clock_set) {
        cJSON_AddNumberToObject(root, "restarts24h", diag_record_boots_since(&copy, (int64_t) now - DAY_S));
    } else {
        cJSON_AddNullToObject(root, "restarts24h");
    }

    cJSON * life = cJSON_AddObjectToObject(root, "lifetime");
    cJSON_AddNumberToObject(life, "boots", copy.boots);
    cJSON_AddNumberToObject(life, "runSeconds", (double) copy.run_s);
    cJSON * resets = cJSON_AddObjectToObject(life, "resetReasons");
    for (unsigned i = 0; i < DIAG_RESET_COUNT; i++) {
        cJSON_AddNumberToObject(resets, DIAG_RESET_NAMES[i], copy.resets[i]);
    }
    cJSON_AddNumberToObject(life, "fanStalls", copy.fan_stalls);
    cJSON_AddNumberToObject(life, "overheatEvents", nvs_config_get_u16(NVS_CONFIG_OVERHEAT_COUNT, 0));
    add_asic(life, "asicErrors", copy.asic);

    cJSON * session = cJSON_AddObjectToObject(root, "session");
    uint32_t now_counts[DIAG_ASIC_SLOTS] = {0};
    for (unsigned i = 0; i < ASIC_DIAG_COUNT; i++) {
        now_counts[i] = asic_diag_get((asic_diag_t) i);
    }
    add_asic(session, "asicErrors", now_counts);
    cJSON_AddBoolToObject(session, "fanStalled", stalled);

    cJSON * list = cJSON_AddArrayToObject(root, "restarts");
    diag_restart_t restarts[DIAG_RESTARTS_KEPT];
    const size_t count = diag_record_restarts(&copy, restarts, DIAG_RESTARTS_KEPT);
    for (size_t i = 0; i < count; i++) {
        cJSON * item = cJSON_CreateObject();
        const uint8_t reason = restarts[i].reason < DIAG_RESET_COUNT ? restarts[i].reason : DIAG_RESET_UNKNOWN;
        cJSON_AddStringToObject(item, "reason", DIAG_RESET_NAMES[reason]);
        if (restarts[i].boot_unix_s != 0) {
            cJSON_AddNumberToObject(item, "at", (double) restarts[i].boot_unix_s);
        } else {
            cJSON_AddNullToObject(item, "at");
        }
        cJSON_AddNumberToObject(item, "previousRunSeconds", restarts[i].prev_run_s);
        restarts[i].fw[DIAG_FW_LEN - 1] = '\0';
        cJSON_AddStringToObject(item, "firmware", restarts[i].fw);
        cJSON_AddItemToArray(list, item);
    }

    add_crash(root);
}
