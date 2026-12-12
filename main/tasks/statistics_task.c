/*
 * On-device statistics history for GET /api/system/statistics.
 *
 * The idea follows bitaxeorg/ESP-Miner (PR #898, GPL-3.0). This is a rewrite for this
 * fork: a periodic esp_timer samples GLOBAL_STATE into the ring buffer in
 * components/statistics, so the feature needs no task stack of its own.
 */
#include "statistics_task.h"

#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_psram.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

#define SAMPLE_PERIOD_S 60
#define PSRAM_ROWS (24 * 60 * 60 / SAMPLE_PERIOD_S)  // 24 hours
#define INTERNAL_ROWS (2 * 60 * 60 / SAMPLE_PERIOD_S) // 2 hours

static const char * TAG = "statistics";

static statistics_buffer_t buffer;
static SemaphoreHandle_t buffer_mutex;
static uint32_t caps; // heap capabilities of the row storage
static GlobalState * state;

static void sample(void * arg)
{
    (void) arg;
    const statistics_row_t row = {
        .uptime_s = (uint32_t) (esp_timer_get_time() / 1000000),
        .hashrate = (float) state->SYSTEM_MODULE.current_hashrate,
        .asic_temp = state->POWER_MANAGEMENT_MODULE.chip_temp_avg,
        .vr_temp = state->POWER_MANAGEMENT_MODULE.vr_temp,
        .power = state->POWER_MANAGEMENT_MODULE.power,
        .fan_rpm = state->POWER_MANAGEMENT_MODULE.fan_rpm,
    };
    if (xSemaphoreTake(buffer_mutex, pdMS_TO_TICKS(100)) != pdTRUE) {
        ESP_LOGW(TAG, "Buffer busy, sample skipped");
        return;
    }
    statistics_buffer_push(&buffer, &row);
    xSemaphoreGive(buffer_mutex);
}

static statistics_row_t * allocate_rows(size_t * capacity)
{
    if (esp_psram_is_initialized()) {
        statistics_row_t * rows = heap_caps_malloc(PSRAM_ROWS * sizeof(statistics_row_t), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
        if (rows != NULL) {
            caps = MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT;
            *capacity = PSRAM_ROWS;
            return rows;
        }
        ESP_LOGW(TAG, "PSRAM allocation failed, using internal RAM");
    }
    caps = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
    *capacity = INTERNAL_ROWS;
    return heap_caps_malloc(INTERNAL_ROWS * sizeof(statistics_row_t), caps);
}

void statistics_start(GlobalState * global_state)
{
    state = global_state;

    size_t capacity = 0;
    statistics_row_t * rows = allocate_rows(&capacity);
    SemaphoreHandle_t mutex = xSemaphoreCreateMutex();
    esp_timer_handle_t timer = NULL;
    const esp_timer_create_args_t args = {.callback = sample, .name = "statistics"};

    if (rows == NULL || mutex == NULL || esp_timer_create(&args, &timer) != ESP_OK) {
        ESP_LOGE(TAG, "Out of memory, statistics history disabled");
        goto fail;
    }
    statistics_buffer_init(&buffer, rows, capacity);
    buffer_mutex = mutex;
    if (esp_timer_start_periodic(timer, (uint64_t) SAMPLE_PERIOD_S * 1000000) != ESP_OK) {
        ESP_LOGE(TAG, "Timer start failed, statistics history disabled");
        buffer_mutex = NULL;
        goto fail;
    }

    ESP_LOGI(TAG, "Keeping %u rows (%u h) in %s RAM", (unsigned) capacity,
             (unsigned) (capacity * SAMPLE_PERIOD_S / 3600), (caps & MALLOC_CAP_SPIRAM) ? "PSRAM" : "internal");
    return;

fail:
    // The handler and /api/system/info read a NULL mutex as "no history", so nothing else needs resetting.
    if (timer != NULL) {
        esp_timer_delete(timer);
    }
    if (mutex != NULL) {
        vSemaphoreDelete(mutex);
    }
    statistics_buffer_init(&buffer, NULL, 0);
    free(rows);
}

size_t statistics_snapshot(statistics_row_t ** rows)
{
    *rows = NULL;
    if (buffer_mutex == NULL || buffer.capacity == 0) {
        return 0;
    }

    // Allocate before the lock, so the sampler never waits on the heap.
    statistics_row_t * copy = heap_caps_malloc(buffer.capacity * sizeof(statistics_row_t), caps);
    if (copy == NULL) {
        ESP_LOGW(TAG, "Out of memory for a snapshot");
        return 0;
    }

    xSemaphoreTake(buffer_mutex, portMAX_DELAY);
    size_t count = statistics_buffer_copy(&buffer, copy, buffer.capacity);
    xSemaphoreGive(buffer_mutex);

    if (count == 0) {
        free(copy);
        return 0;
    }
    *rows = copy;
    return count;
}

uint32_t statistics_window_seconds(void)
{
    return buffer_mutex == NULL ? 0 : (uint32_t) (buffer.capacity * SAMPLE_PERIOD_S);
}
