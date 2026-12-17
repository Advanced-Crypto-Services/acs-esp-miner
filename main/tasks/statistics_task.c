/*
 * On-device statistics history for GET /api/system/statistics.
 *
 * The idea follows bitaxeorg/ESP-Miner (PR #898, GPL-3.0). This is a rewrite for this
 * fork: a periodic esp_timer samples GLOBAL_STATE into the ring buffer in
 * components/statistics, so the feature needs no task stack of its own.
 */
#include "statistics_task.h"

#include "asic_diag.h"

#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include "dataBase.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_psram.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define SAMPLE_PERIOD_S 60
#define PSRAM_ROWS (24 * 60 * 60 / SAMPLE_PERIOD_S)  // 24 hours
#define INTERNAL_ROWS (2 * 60 * 60 / SAMPLE_PERIOD_S) // 2 hours

// Last hour on flash. See "Last hour on flash" in docs/plans/statistics-history.spec.md.
#define SAVE_EVERY_SAMPLES 10 // one write per 10 minutes
#define SAVE_MIN_ROWS 10      // a restart or periodic save needs this many rows
#define SAVE_WAIT_MS 3000
#define SAVE_TASK_STACK 4096
#define SAVE_TASK_PRIORITY 4
#define SAVE_BIT_PERIODIC (1u << 0)
#define SAVE_BIT_RESTART (1u << 1)
#define SAVE_BIT_OVERHEAT (1u << 2)
#define SAVE_BIT_WAITER (1u << 3) // a caller waits on save_done
#define OVERHEAT_LABEL_S 3600     // the rolling file keeps the reason "overheat" this long
#define CLOCK_IS_SET_S 1700000000 // an earlier wall clock means that nobody set it
#define FILE_LAST_HOUR "statsLastHour.bin"
#define FILE_LAST_HOUR_TMP "statsLastHour.tmp"
#define FILE_OVERHEAT "statsOverheat.bin"
#define FILE_OVERHEAT_TMP "statsOverheat.tmp"
#define PATH_MAX_LEN 48

static const char * TAG = "statistics";

static statistics_buffer_t buffer;
static SemaphoreHandle_t buffer_mutex;
static uint32_t caps; // heap capabilities of the row storage
static GlobalState * state;

static TaskHandle_t save_task;
static SemaphoreHandle_t save_done;   // given after a save that a caller waits on
static SemaphoreHandle_t store_mutex; // guards the files and the fields below
static bool previous_checked;         // the file of the earlier session was read, or there was none
static statistics_saved_t * previous; // NULL when the earlier session left no file
static uint32_t overheat_uptime_s;    // when the last overheat stop was saved, 0 for none
static uint32_t samples_since_save;
static uint32_t asic_errors_before; // asic_diag_total() at the sample before
// The timer and the save task can both call sample(); the error baseline must move once per call.
static portMUX_TYPE asic_errors_lock = portMUX_INITIALIZER_UNLOCKED;

static void sample(void * arg)
{
    taskENTER_CRITICAL(&asic_errors_lock);
    const uint32_t asic_errors = asic_diag_total();
    const uint32_t new_errors = asic_errors - asic_errors_before;
    asic_errors_before = asic_errors;
    taskEXIT_CRITICAL(&asic_errors_lock);
    const statistics_row_t row = {
        .uptime_s = (uint32_t) (esp_timer_get_time() / 1000000),
        .hashrate = (float) state->SYSTEM_MODULE.current_hashrate,
        .asic_temp = state->POWER_MANAGEMENT_MODULE.chip_temp_avg,
        .vr_temp = state->POWER_MANAGEMENT_MODULE.vr_temp,
        .power = state->POWER_MANAGEMENT_MODULE.power,
        .fan_rpm = state->POWER_MANAGEMENT_MODULE.fan_rpm,
        .asic_errors = (uint16_t) (new_errors > UINT16_MAX ? UINT16_MAX : new_errors),
    };
    if (xSemaphoreTake(buffer_mutex, pdMS_TO_TICKS(100)) != pdTRUE) {
        ESP_LOGW(TAG, "Buffer busy, sample skipped");
        return;
    }
    statistics_buffer_push(&buffer, &row);
    xSemaphoreGive(buffer_mutex);

    if (arg == NULL) {
        return; // an extra row from the save task
    }
    if (save_task != NULL && ++samples_since_save >= SAVE_EVERY_SAMPLES) {
        samples_since_save = 0;
        xTaskNotify(save_task, SAVE_BIT_PERIODIC, eSetBits);
    }
}

static bool file_path(const char * name, char * out, size_t size)
{
    const char * dir = dataBase_get_data_dir();
    if (dir == NULL) {
        return false;
    }
    return snprintf(out, size, "%s/%s", dir, name) < (int) size;
}

static bool read_saved(const char * name, statistics_saved_t * out)
{
    static uint8_t image[1600]; // callers hold store_mutex
    char path[PATH_MAX_LEN];
    if (statistics_store_max_size() > sizeof(image) || !file_path(name, path, sizeof(path))) {
        return false;
    }
    FILE * file = fopen(path, "rb");
    if (file == NULL) {
        return false;
    }
    // One byte more than the largest image: a longer file then fails the length test in decode.
    const size_t size = fread(image, 1, statistics_store_max_size() + 1, file);
    fclose(file);
    return statistics_store_decode(image, size, &out->info, out->rows) == 1;
}

// SPIFFS does not replace a file on rename. Write a second file, then remove the old one and rename.
static bool write_saved(const char * name, const char * tmp_name, const uint8_t * image, size_t size)
{
    char path[PATH_MAX_LEN];
    char tmp_path[PATH_MAX_LEN];
    if (!file_path(name, path, sizeof(path)) || !file_path(tmp_name, tmp_path, sizeof(tmp_path))) {
        return false;
    }
    FILE * file = fopen(tmp_path, "wb");
    if (file == NULL) {
        return false;
    }
    const bool written = fwrite(image, 1, size, file) == size;
    if (fclose(file) != 0 || !written) {
        unlink(tmp_path);
        return false;
    }
    unlink(path);
    return rename(tmp_path, path) == 0;
}

// Keep what the earlier session saved, before this session writes over it. Callers hold store_mutex.
static void check_previous(void)
{
    if (previous_checked || dataBase_get_data_dir() == NULL) {
        return;
    }
    previous_checked = true;
    statistics_saved_t * saved = malloc(sizeof(*saved));
    if (saved == NULL) {
        return;
    }
    // A power loss between "remove" and "rename" leaves only the second file.
    if (read_saved(FILE_LAST_HOUR, saved) || read_saved(FILE_LAST_HOUR_TMP, saved)) {
        previous = saved;
        ESP_LOGI(TAG, "Earlier session left %u rows (%s)", (unsigned) saved->info.row_count, saved->info.reason);
    } else {
        free(saved);
    }
}

static void save(statistics_save_reason_t reason)
{
    static statistics_saved_t now; // too big for the task stack
    static uint8_t image[1600];

    if (dataBase_get_data_dir() == NULL || statistics_store_max_size() > sizeof(image)) {
        return;
    }
    if (reason != STATISTICS_SAVE_PERIODIC) {
        // The last row can be 59 s old. Add one now, so the file ends at the event.
        sample(NULL);
    }
    if (xSemaphoreTake(buffer_mutex, pdMS_TO_TICKS(500)) != pdTRUE) {
        return;
    }
    const size_t count = statistics_buffer_copy(&buffer, now.rows, STATISTICS_STORE_MAX_ROWS);
    xSemaphoreGive(buffer_mutex);

    xSemaphoreTake(store_mutex, portMAX_DELAY);
    check_previous();
    if (count == 0 || (reason != STATISTICS_SAVE_OVERHEAT && count < SAVE_MIN_ROWS)) {
        // A short session must not replace the longer file of the earlier session. A restart loop would
        // otherwise erase the history that explains it.
        xSemaphoreGive(store_mutex);
        return;
    }

    const uint32_t uptime_s = (uint32_t) (esp_timer_get_time() / 1000000);
    if (reason == STATISTICS_SAVE_OVERHEAT) {
        overheat_uptime_s = uptime_s > 0 ? uptime_s : 1;
    }
    // A restart often follows an overheat stop. The rolling file then still says "overheat".
    const bool after_overheat = overheat_uptime_s != 0 && uptime_s - overheat_uptime_s < OVERHEAT_LABEL_S;
    const char * label = after_overheat ? "overheat" : reason == STATISTICS_SAVE_RESTART ? "restart" : "periodic";

    memset(&now.info, 0, sizeof(now.info));
    strlcpy(now.info.reason, label, sizeof(now.info.reason));
    now.info.saved_uptime_s = uptime_s;
    const time_t wall = time(NULL);
    now.info.saved_unix_s = wall > CLOCK_IS_SET_S ? (int64_t) wall : 0;
    now.info.row_count = (uint32_t) count;

    const size_t size = statistics_store_encode(&now.info, now.rows, image, sizeof(image));
    bool ok = size > 0 && write_saved(FILE_LAST_HOUR, FILE_LAST_HOUR_TMP, image, size);
    if (ok && reason == STATISTICS_SAVE_OVERHEAT) {
        ok = write_saved(FILE_OVERHEAT, FILE_OVERHEAT_TMP, image, size);
    }
    xSemaphoreGive(store_mutex);

    if (!ok) {
        ESP_LOGW(TAG, "Could not save the last hour (%s)", label);
    }
}

static void save_task_main(void * arg)
{
    (void) arg;
    for (;;) {
        uint32_t bits = 0;
        xTaskNotifyWait(0, UINT32_MAX, &bits, portMAX_DELAY);
        if (bits & SAVE_BIT_OVERHEAT) {
            save(STATISTICS_SAVE_OVERHEAT);
        } else if (bits & SAVE_BIT_RESTART) {
            save(STATISTICS_SAVE_RESTART);
        } else if (bits & SAVE_BIT_PERIODIC) {
            save(STATISTICS_SAVE_PERIODIC);
        }
        if (bits & SAVE_BIT_WAITER) {
            xSemaphoreGive(save_done);
        }
    }
}

static void on_shutdown(void)
{
    statistics_save_last_hour(STATISTICS_SAVE_RESTART);
}

// The history works without this. On failure only the copy on flash is off.
static void start_saving(void)
{
    save_done = xSemaphoreCreateBinary();
    store_mutex = xSemaphoreCreateMutex();
    if (save_done == NULL || store_mutex == NULL ||
        xTaskCreate(save_task_main, "statistics save", SAVE_TASK_STACK, NULL, SAVE_TASK_PRIORITY, &save_task) != pdPASS) {
        ESP_LOGE(TAG, "Out of memory, the last hour is not saved to flash");
        save_task = NULL;
        return;
    }
    if (esp_register_shutdown_handler(on_shutdown) != ESP_OK) {
        ESP_LOGW(TAG, "No shutdown handler, a restart does not save the last hour");
    }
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
    const esp_timer_create_args_t args = {
        .callback = sample, .arg = &buffer, .name = "statistics"}; // a non-NULL arg marks a timer call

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
    start_saving();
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

void statistics_save_last_hour(statistics_save_reason_t reason)
{
    // The save task must not wait on itself.
    if (save_task == NULL || xTaskGetCurrentTaskHandle() == save_task) {
        return;
    }
    const uint32_t bit = reason == STATISTICS_SAVE_OVERHEAT  ? SAVE_BIT_OVERHEAT
                         : reason == STATISTICS_SAVE_RESTART ? SAVE_BIT_RESTART
                                                             : SAVE_BIT_PERIODIC;
    xSemaphoreTake(save_done, 0); // drop a signal that an earlier caller did not wait for
    xTaskNotify(save_task, bit | SAVE_BIT_WAITER, eSetBits);
    if (xSemaphoreTake(save_done, pdMS_TO_TICKS(SAVE_WAIT_MS)) != pdTRUE) {
        ESP_LOGW(TAG, "The save did not end in %d ms", SAVE_WAIT_MS);
    }
}

bool statistics_previous(statistics_saved_t * out)
{
    if (store_mutex == NULL) {
        return false;
    }
    xSemaphoreTake(store_mutex, portMAX_DELAY);
    check_previous();
    const bool found = previous != NULL;
    if (found) {
        *out = *previous;
    }
    xSemaphoreGive(store_mutex);
    return found;
}

bool statistics_last_overheat(statistics_saved_t * out)
{
    if (store_mutex == NULL) {
        return false;
    }
    xSemaphoreTake(store_mutex, portMAX_DELAY);
    const bool found = read_saved(FILE_OVERHEAT, out) || read_saved(FILE_OVERHEAT_TMP, out);
    xSemaphoreGive(store_mutex);
    return found;
}
