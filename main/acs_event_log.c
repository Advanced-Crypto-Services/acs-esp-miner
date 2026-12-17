#include "acs_event_log.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include "esp_log.h"
#include "esp_spiffs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

static const char * TAG = "acs_event_log";

#define LOGS_DIR "/data/logs"

typedef struct {
    const char * path;
    const char * array_key; // events, errors, critical
    const char * total_key; // NULL for recent
    const char * last_key;
    int max_entries;
} LogFile;

static const LogFile LOGS[] = {
    [ACS_LOG_RECENT] = {LOGS_DIR "/recentLogs.json", "events", NULL, NULL, 100},
    [ACS_LOG_ERROR] = {LOGS_DIR "/errorLogs.json", "errors", "totalErrors", "lastError", 200},
    [ACS_LOG_CRITICAL] = {LOGS_DIR "/criticalLogs.json", "critical", "totalCritical", "lastCritical", 100},
};

static SemaphoreHandle_t lock = NULL;

static cJSON * read_json(const char * path)
{
    FILE * f = fopen(path, "r");
    if (f == NULL) return NULL;
    fseek(f, 0, SEEK_END);
    long size = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (size <= 0 || size > 256 * 1024) {
        fclose(f);
        return NULL;
    }
    char * buf = malloc(size + 1);
    if (buf == NULL) {
        fclose(f);
        return NULL;
    }
    size_t n = fread(buf, 1, size, f);
    fclose(f);
    buf[n] = '\0';
    cJSON * json = cJSON_Parse(buf);
    free(buf);
    return json;
}

static esp_err_t write_json(const char * path, const cJSON * json)
{
    char * text = cJSON_PrintUnformatted(json);
    if (text == NULL) return ESP_ERR_NO_MEM;
    FILE * f = fopen(path, "w");
    if (f == NULL) {
        free(text);
        return ESP_FAIL;
    }
    size_t len = strlen(text);
    size_t n = fwrite(text, 1, len, f);
    fclose(f);
    free(text);
    return n == len ? ESP_OK : ESP_FAIL;
}

// Load a log file, or a fresh empty one if it is missing or broken.
static cJSON * load(const LogFile * lf)
{
    cJSON * root = read_json(lf->path);
    if (root != NULL && cJSON_IsArray(cJSON_GetObjectItem(root, lf->array_key))) return root;
    cJSON_Delete(root);
    root = cJSON_CreateObject();
    cJSON_AddItemToObject(root, lf->array_key, cJSON_CreateArray());
    if (lf->total_key) {
        cJSON_AddNumberToObject(root, lf->total_key, 0);
        cJSON_AddNumberToObject(root, lf->last_key, 0);
    }
    return root;
}

static void bump(cJSON * root, const char * key, double value, bool add)
{
    cJSON * item = cJSON_GetObjectItem(root, key);
    if (cJSON_IsNumber(item)) {
        cJSON_SetNumberValue(item, add ? item->valuedouble + value : value);
    } else {
        cJSON_DeleteItemFromObject(root, key);
        cJSON_AddNumberToObject(root, key, value);
    }
}

esp_err_t acs_event_log_init(void)
{
    if (lock != NULL) return ESP_OK;

    esp_vfs_spiffs_conf_t conf = {
        .base_path = "/data",
        .partition_label = "data",
        .max_files = 4,
        // Upstream images do not flash a data image; format an empty partition.
        .format_if_mount_failed = true,
    };
    esp_err_t ret = esp_vfs_spiffs_register(&conf);
    if (ret != ESP_OK) {
        ESP_LOGE(TAG, "data partition not mounted: %s", esp_err_to_name(ret));
        return ret;
    }
    size_t total = 0, used = 0;
    esp_spiffs_info("data", &total, &used);
    ESP_LOGI(TAG, "data partition mounted, %u of %u bytes used", (unsigned) used, (unsigned) total);

    mkdir(LOGS_DIR, 0755); // SPIFFS has no real folders; fails harmlessly

    lock = xSemaphoreCreateMutex();
    return lock != NULL ? ESP_OK : ESP_ERR_NO_MEM;
}

static void append(const LogFile * lf, const cJSON * event, time_t now)
{
    cJSON * root = load(lf);
    cJSON * arr = cJSON_GetObjectItem(root, lf->array_key);
    cJSON_AddItemToArray(arr, cJSON_Duplicate(event, true));
    while (cJSON_GetArraySize(arr) > lf->max_entries) cJSON_DeleteItemFromArray(arr, 0);
    if (lf->total_key) {
        bump(root, lf->total_key, 1, true);
        bump(root, lf->last_key, (double) now, false);
    } else {
        bump(root, "currentCount", cJSON_GetArraySize(arr), false);
    }
    if (write_json(lf->path, root) != ESP_OK) ESP_LOGW(TAG, "write failed: %s", lf->path);
    cJSON_Delete(root);
}

void acs_event_log(const char * type, const char * level, const char * message, const char * data)
{
    if (lock == NULL || type == NULL || level == NULL || message == NULL) return;

    time_t now;
    time(&now);
    cJSON * event = cJSON_CreateObject();
    if (event == NULL) return;
    cJSON_AddNumberToObject(event, "timestamp", (double) now);
    cJSON_AddStringToObject(event, "type", type);
    cJSON_AddStringToObject(event, "level", level);
    cJSON_AddStringToObject(event, "message", message);
    if (data != NULL && data[0] != '\0') {
        cJSON * parsed = cJSON_Parse(data);
        if (parsed != NULL) {
            cJSON_AddItemToObject(event, "data", parsed);
        } else {
            cJSON_AddStringToObject(event, "data", data);
        }
    }

    bool is_critical = strcmp(level, "critical") == 0;
    bool is_error = is_critical || strcmp(level, "error") == 0;

    if (xSemaphoreTake(lock, pdMS_TO_TICKS(2000)) == pdTRUE) {
        append(&LOGS[ACS_LOG_RECENT], event, now);
        if (is_error) append(&LOGS[ACS_LOG_ERROR], event, now);
        if (is_critical) append(&LOGS[ACS_LOG_CRITICAL], event, now);
        xSemaphoreGive(lock);
    }
    cJSON_Delete(event);
}

esp_err_t acs_event_log_get(AcsLogKind kind, int limit, cJSON ** out)
{
    if (out == NULL || kind > ACS_LOG_CRITICAL) return ESP_ERR_INVALID_ARG;
    const LogFile * lf = &LOGS[kind];
    cJSON * root = NULL;
    if (lock != NULL && xSemaphoreTake(lock, pdMS_TO_TICKS(2000)) == pdTRUE) {
        root = load(lf);
        xSemaphoreGive(lock);
    } else {
        root = load(lf); // returns an empty log without touching the file system
    }
    if (root == NULL) return ESP_ERR_NO_MEM;

    cJSON * arr = cJSON_GetObjectItem(root, lf->array_key);
    int size = cJSON_GetArraySize(arr);
    int count = (limit > 0 && limit < size) ? limit : size;

    cJSON * resp = cJSON_CreateObject();
    cJSON * items = cJSON_AddArrayToObject(resp, lf->array_key);
    for (int i = size - count; i < size; i++) {
        cJSON_AddItemToArray(items, cJSON_Duplicate(cJSON_GetArrayItem(arr, i), true));
    }
    cJSON_AddNumberToObject(resp, "count", count);
    if (lf->total_key) {
        cJSON * total = cJSON_GetObjectItem(root, lf->total_key);
        cJSON * last = cJSON_GetObjectItem(root, lf->last_key);
        cJSON_AddNumberToObject(resp, lf->total_key, cJSON_IsNumber(total) ? total->valuedouble : 0);
        cJSON_AddNumberToObject(resp, lf->last_key, cJSON_IsNumber(last) ? last->valuedouble : 0);
    }
    cJSON_Delete(root);
    *out = resp;
    return ESP_OK;
}
