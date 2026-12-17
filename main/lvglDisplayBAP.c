#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#include "esp_err.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "lwip/ip4_addr.h"
#include "lwip/inet.h"
#include "utils.h"
#include "driver/uart.h"
#include "esp_system.h"
#include <strings.h>
#include "stratum_api.h"

#include "nvs_config.h"
#include "i2c_bitaxe.h"
#include "global_state.h"
#include "lvglDisplayBAP.h"
#include "factory_reset.h"
#include "acs_presets.h"
#include "system.h"
#include "vcore.h"
#include "power_management_task.h"
#include "esp_app_desc.h"
#include "cJSON.h"

// ACS: the Touch display speaks this register protocol on UART2. Upstream's
// text BAP (main/bap/) uses the same UART, so main.c starts this instead.
// Pins match the shipping ACS firmware (v2.5.1 base). Upstream's
// DEFAULT_BAP_PINS are TX 39 / RX 40; check on hardware before changing.
#define ACS_DISPLAY_UART UART_NUM_2
#define ACS_DISPLAY_TXD (40)
#define ACS_DISPLAY_RXD (41)
#define ACS_DISPLAY_BUF_SIZE (1024)

static GlobalState *GLOBAL_STATE;

#define lvglDisplayI2CAddr 0x50
#define DISPLAY_UPDATE_INTERVAL_MS 2000
#define MAX_BUFFER_SIZE_BAP 1024  //Placeholder Buffer Size
#define SEND_DELAY_AFTER_RECEIVE_MS 1000  // 1 second delay



/*  sent to the display
Network:
    - SSID Global_STATE->SYSTEM_MODULE.ssid
    - IP Address esp_ip4addr_ntoa(&ip_info.ip, ip_address_str, IP4ADDR_STRLEN_MAX);
    - Wifi Status GLOBAL_STATE->SYSTEM_MODULE.wifi_status
    - Pool URL Global_STATE->SYSTEM_MODULE.pool_url
    - Fallback Pool URL Global_STATE->SYSTEM_MODULE.fallback_pool_url
    - Pool Port Global_STATE->SYSTEM_MODULE.pool_port
    - Fallback Pool Port Global_STATE->SYSTEM_MODULE.fallback_pool_port

Mining:
    - Hashrate Global_STATE->SYSTEM_MODULE.current_hashrate
    - Efficiency Global_STATE->POWER_MANAGEMENT_MODULE.power / (module->current_hashrate / 1000.0)
    - Best Diff Global_STATE->SYSTEM_MODULE.best_diff_string
    - Best Session Diff Global_STATE->SYSTEM_MODULE.best_session_diff_string
    - Shares Accepted Global_STATE->SYSTEM_MODULE.shares_accepted
    - Shares Rejected Global_STATE->SYSTEM_MODULE.shares_rejected

Monitoring:
    - Asic Temp 1 Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp[0]
    - Asic Temp 2 Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp[1]
    - Asic Temp 3 Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp[2]
    - Asic Temp 4 Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp[3]
    - Asic Temp 5 Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp[4]
    - Asic Temp 6 Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp[5]
    - Asic Temp AVG Global_STATE->POWER_MANAGEMENT_MODULE.chip_temp_avg
    - Asic Frequency Global_STATE->POWER_MANAGEMENT_MODULE.frequency_value
    - Fan RPM Global_STATE->POWER_MANAGEMENT_MODULE.fan_rpm
    - Fan Percent Global_STATE->POWER_MANAGEMENT_MODULE.fan_perc
    - VR Temp Global_STATE->POWER_MANAGEMENT_MODULE.vr_temp
    - Power Global_STATE->POWER_MANAGEMENT_MODULE.power
    - Voltage Global_STATE->POWER_MANAGEMENT_MODULE.voltage
    - Current Global_STATE->POWER_MANAGEMENT_MODULE.current
    - ASIC Count Global_STATE->asic_count
    - Voltage Domain VCORE_get_voltage_mv(GLOBAL_STATE)
    - Uptime current time - GLOBAL_STATE->SYSTEM_MODULE.start_time
    

Device Status:

    
    - Found Block Global_STATE->SYSTEM_MODULE.FOUND_BLOCK
    - Startup Done Global_STATE->SYSTEM_MODULE.startup_done
    - Overheat Mode Global_STATE->SYSTEM_MODULE.overheat_mode
    - Last Clock Sync Global_STATE->SYSTEM_MODULE.lastClockSync
    - Device Model String Global_STATE->device_model_str
    - Board Version Global_STATE->board_version
    - ASIC Model String Global_STATE->asic_model_str
    
API Data:
    - BTC Price MEMPOOL_STATE.priceUSD
    - BTC Price Timestamp MEMPOOL_STATE.priceTimestamp
    - Block Height MEMPOOL_STATE.btcBlockHeight
    - Network Hashrate MEMPOOL_STATE.networkHashrate
    - Network Difficulty MEMPOOL_STATE.networkDifficulty
    - Network Fee MEMPOOL_STATE.networkFee
*/

static TickType_t lastUpdateTime = 0;

static uint8_t displayBufferBAP[MAX_BUFFER_SIZE_BAP];

// Copy a BAP string payload into dst and terminate it. data_len comes from the
// frame (up to 255), so it must be checked against dst: an unbounded copy here
// let a long pool user from the display overflow the stack. A payload that does
// not fit is dropped, not truncated: a cut pool user, URL or password is wrong.
static bool bap_copy_string(char *dst, size_t dst_size, const uint8_t *src, uint8_t len)
{
    if (dst_size == 0 || len >= dst_size) {
        if (dst_size > 0) {
            dst[0] = '\0';
        }
        return false;
    }
    memcpy(dst, src, len);
    dst[len] = '\0';
    return true;
}

// static crc buffer
static uint8_t crcBufferTX[2];

// Add at the top with other static variables
static bool is_receiving_data = false;
static TickType_t last_receive_time = 0;


/// @brief Calculates the CRC16 of a given data
/// @param data The data to calculate the CRC16 of
/// @param length The length of the data
/// @return The CRC16 of the data
static uint16_t calculate_crc16(const uint8_t* data, size_t length) {
    uint16_t crc = 0xFFFF;  // Initial value
    
    for (size_t i = 0; i < length; i++) {
        crc ^= (uint16_t)data[i] << 8;
        for (int j = 0; j < 8; j++) {
            if (crc & 0x8000) {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc = crc << 1;
            }
        }
    }
    
    return crc;
}

static int SERIAL_send_BAP(uint8_t *data, int len, bool debug)
{
    if (debug) {
        prettyHex((unsigned char *)data, len);
    }
    return uart_write_bytes(ACS_DISPLAY_UART, (const char *)data, len);
}

static esp_err_t SERIAL_init_BAP(void)
{
    uart_config_t uart_config = {
        .baud_rate = 115200,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .rx_flow_ctrl_thresh = 122,
    };
    esp_err_t ret = uart_param_config(ACS_DISPLAY_UART, &uart_config);
    if (ret != ESP_OK) return ret;
    ret = uart_set_pin(ACS_DISPLAY_UART, ACS_DISPLAY_TXD, ACS_DISPLAY_RXD, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
    if (ret != ESP_OK) return ret;
    return uart_driver_install(ACS_DISPLAY_UART, ACS_DISPLAY_BUF_SIZE * 2, ACS_DISPLAY_BUF_SIZE * 2, 0, NULL, 0);
}

// Write one field of the pool at `index` (upstream keeps each pool as a JSON
// string in NVS). The display sends URL, port, user and password separately.
static bool set_pool_field(uint16_t index, const char *key, const char *str_value, int num_value)
{
    char *json = nvs_config_get_string_indexed(NVS_CONFIG_POOL, index);
    cJSON *root = (json != NULL && json[0] != '\0') ? cJSON_Parse(json) : NULL;
    free(json);
    if (root == NULL) root = cJSON_CreateObject();
    if (root == NULL) return false;

    cJSON_DeleteItemFromObject(root, key);
    cJSON *item = str_value != NULL ? cJSON_CreateString(str_value) : cJSON_CreateNumber(num_value);
    if (item == NULL || !cJSON_AddItemToObject(root, key, item)) {
        cJSON_Delete(item);
        cJSON_Delete(root);
        return false;
    }
    char *out = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    if (out == NULL) return false;
    nvs_config_set_string_indexed(NVS_CONFIG_POOL, index, out);
    free(out);
    return true;
}

// The display sends a bare host name. A stratum+tcp:// or stratum+tls:// prefix
// also sets TLS off or on, as upstream's BLE setup does.
static bool set_pool_url(uint16_t index, const char *url)
{
    const char *host = url;
    if (strncasecmp(host, "stratum+tcp://", 14) == 0) {
        host += 14;
        if (!set_pool_field(index, "stratumTLS", NULL, DISABLED)) return false;
    } else if (strncasecmp(host, "stratum+tls://", 14) == 0 || strncasecmp(host, "stratum+ssl://", 14) == 0) {
        host += 14;
        if (!set_pool_field(index, "stratumTLS", NULL, BUNDLED_CRT)) return false;
    }
    return set_pool_field(index, "stratumURL", host, 0);
}

static const PoolConfig *pool_at(SystemModule *module, uint16_t index)
{
    return index < MAX_POOLS ? &module->pools[index] : NULL;
}

static esp_err_t sendRegisterDataBAP(uint8_t reg, const void* data, size_t dataLen) 
{
    // Don't send if we're receiving data
    if (is_receiving_data) {
        ESP_LOGI("LVGL", "Skipping send during data reception");
        return ESP_OK;
    }

    // Check if we're within the delay period after receiving data
    TickType_t current_time = xTaskGetTickCount();
    if ((current_time - last_receive_time) < pdMS_TO_TICKS(SEND_DELAY_AFTER_RECEIVE_MS)) {
        ESP_LOGI("LVGL", "Skipping send during delay period after receive");
        return ESP_OK;
    }

    // Check total size including register byte and length byte
    if (dataLen + 4 > MAX_BUFFER_SIZE_BAP) {
        ESP_LOGE("LVGL", "Buffer overflow prevented: reg 0x%02X, size %d", reg, dataLen);
        return ESP_ERR_NO_MEM;
    }        
    
    // Clear only the portion of buffer we'll use
    //memset(displayBufferBAP, 0, dataLen + 2);
    
    // Prepare data
    memset(displayBufferBAP, 0, MAX_BUFFER_SIZE_BAP);
    displayBufferBAP[0] = 0xFF;
    displayBufferBAP[1] = 0xAA;
    displayBufferBAP[2] = reg;
    displayBufferBAP[3] = (uint8_t)dataLen; // Explicitly cast size to uint8_t
    if (data != NULL && dataLen > 0) {
        memcpy(&displayBufferBAP[4], data, dataLen);
    }
    
    // Calculate CRC16 for the entire message (preamble + reg + len + data)
    uint16_t crc = calculate_crc16(&displayBufferBAP[2], dataLen + 2);  // +4 for preamble (2) + reg (1) + len (1)
    
    // Append CRC to the message
    displayBufferBAP[dataLen + 4] = (crc >> 8) & 0xFF;    // High byte
    displayBufferBAP[dataLen + 5] = crc & 0xFF;           // Low byte
    
    // Send data with CRC
    ESP_LOGD("LVGL", "Sending reg 0x%02X, len %d, CRC: 0x%04X", reg, dataLen, crc);
    SERIAL_send_BAP(displayBufferBAP, dataLen + 6, false);
    // Wait for CRC feedback

    return ESP_OK;
}

esp_err_t lvglDisplay_initBAP(void) 
{
    lastUpdateTime = xTaskGetTickCount();

    esp_err_t uart_ret = SERIAL_init_BAP();
    if (uart_ret != ESP_OK) {
        ESP_LOGE("LVGL", "Display UART init failed: %s", esp_err_to_name(uart_ret));
        return uart_ret;
    }
    /*
    //TODO: Add initialization handshake to detect if screen is connected
    //SERIAL_send_BAP("Hello", 5, false);

    if (SERIAL_rx_BAP(displayBufferBAP, MAX_BUFFER_SIZE_BAP, 1000) != 5)
    {
        ESP_LOGE("LVGL", "Failed to receive data from Serial");
        return ESP_FAIL;
        // TODO: Handle Trigger flag that will not send data if screen is not detected
    }

    ESP_LOGI("LVGL", "Received: %s", displayBufferBAP);
    */

    return ESP_OK;
}

esp_err_t lvglUpdateDisplayNetworkBAP(GlobalState *GLOBAL_STATE) 
{
    static TickType_t lastNetworkUpdateTime = 0;
    TickType_t currentNetworkTime = xTaskGetTickCount();
    if ((currentNetworkTime - lastNetworkUpdateTime) < pdMS_TO_TICKS(DISPLAY_UPDATE_INTERVAL_MS * 4)) // Doesn't need to be updated as often as mining data
    {
        return ESP_OK;
    }
    lastNetworkUpdateTime = currentNetworkTime;
    
    SystemModule *module = &GLOBAL_STATE->SYSTEM_MODULE;
    esp_err_t ret;
    const char *ssid = module->ssid != NULL ? module->ssid : "";
    const PoolConfig *primary = pool_at(module, module->primary_pool_index);
    const PoolConfig *fallback = pool_at(module, module->secondary_pool_index);
    const char *primaryUrl = (primary && primary->url) ? primary->url : "";
    const char *fallbackUrl = (fallback && fallback->url) ? fallback->url : "";

    // LVGL_REG_SSID (0x21)
    size_t dataLen = strlen(ssid);
    if (dataLen + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
        
    ret = sendRegisterDataBAP(LVGL_REG_SSID, ssid, dataLen);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_IP_ADDR (0x22)
    dataLen = strnlen(module->ip_addr_str, sizeof(module->ip_addr_str));
    ret = sendRegisterDataBAP(LVGL_REG_IP_ADDR, module->ip_addr_str, dataLen);
    if (ret != ESP_OK) return ret;
        
    // LVGL_REG_WIFI_STATUS (0x23)
    dataLen = strlen(module->wifi_status);
    if (dataLen + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;

    ret = sendRegisterDataBAP(LVGL_REG_WIFI_STATUS, module->wifi_status, dataLen);
    if (ret != ESP_OK) return ret;


    // LVGL_REG_POOL_URL (0x24)
    const char *currentPoolUrl = primaryUrl;
    dataLen = strlen(currentPoolUrl);
    if (dataLen + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;

    ret = sendRegisterDataBAP(LVGL_REG_POOL_URL, currentPoolUrl, dataLen);
    if (ret != ESP_OK) return ret;


    // LVGL_REG_FALLBACK_URL (0x25)
    dataLen = strlen(fallbackUrl);
    if (dataLen + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;

    ret = sendRegisterDataBAP(LVGL_REG_FALLBACK_URL, fallbackUrl, dataLen);
    if (ret != ESP_OK) return ret;


    // LVGL_REG_POOL_PORTS (0x26)
    uint16_t ports[2] =
    {
        primary ? primary->port : 0,
        fallback ? fallback->port : 0
    };
    if (sizeof(uint16_t) * 2 + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    ret = sendRegisterDataBAP(LVGL_REG_POOL_PORTS, ports, sizeof(uint16_t) * 2);
    if (ret != ESP_OK) return ret;

    return ESP_OK;
}

// TODO: Redo Function to send data in one call
esp_err_t lvglUpdateDisplayMiningBAP(GlobalState *GLOBAL_STATE) 
{
    static TickType_t lastMiningUpdateTime = 0;
    TickType_t currentMiningTime = xTaskGetTickCount();
    if ((currentMiningTime - lastMiningUpdateTime) < pdMS_TO_TICKS(DISPLAY_UPDATE_INTERVAL_MS)) {
        return ESP_OK;
    }
    lastMiningUpdateTime = currentMiningTime;

    SystemModule *module = &GLOBAL_STATE->SYSTEM_MODULE;
    PowerManagementModule *power = &GLOBAL_STATE->POWER_MANAGEMENT_MODULE;
    esp_err_t ret;

    // LVGL_REG_HASHRATE (0x30)
    float hashrate = module->current_hashrate;

    ret = sendRegisterDataBAP(LVGL_REG_HASHRATE, &hashrate, sizeof(float));
    if (ret != ESP_OK) return ret;

    // LVGL_REG_HIST_HASHRATE (0x31)
    // Add historical hashrate if available
    // TODO: Implement historical hashrate tracking

    // LVGL_REG_EFFICIENCY (0x32)
    if (sizeof(float) + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    float efficiency = 0.0f;
    if (module->current_hashrate > 0) {
        efficiency = power->power / (module->current_hashrate / 1000.0);
    }
    ret = sendRegisterDataBAP(LVGL_REG_EFFICIENCY, &efficiency, sizeof(float));
    if (ret != ESP_OK) return ret;

    // LVGL_REG_BEST_DIFF (0x33)
    size_t bestDiffLen = strlen(module->best_diff_string);
    if (bestDiffLen + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    ret = sendRegisterDataBAP(LVGL_REG_BEST_DIFF, module->best_diff_string, bestDiffLen);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_SESSION_DIFF (0x34)
    size_t sessionDiffLen = strlen(module->best_session_diff_string);
    if (sessionDiffLen + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    ret = sendRegisterDataBAP(LVGL_REG_SESSION_DIFF, module->best_session_diff_string, sessionDiffLen);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_SHARES (0x35)
    uint32_t shares[2] = {
        (uint32_t)module->shares_accepted,
        (uint32_t)module->shares_rejected
    };
    ret = sendRegisterDataBAP(LVGL_REG_SHARES, shares, sizeof(uint32_t) * 2);
    if (ret != ESP_OK) return ret;

    

    return ESP_OK;
}

esp_err_t lvglUpdateDisplayMonitoringBAP(GlobalState *GLOBAL_STATE) 
{
    static TickType_t lastMonitorUpdateTime = 0;
    TickType_t currentTime = xTaskGetTickCount();
    
    if ((currentTime - lastMonitorUpdateTime) < pdMS_TO_TICKS(DISPLAY_UPDATE_INTERVAL_MS)) {
        return ESP_OK;
    }
    lastMonitorUpdateTime = currentTime;

    PowerManagementModule *power = &GLOBAL_STATE->POWER_MANAGEMENT_MODULE;
    esp_err_t ret;

    // LVGL_REG_TEMPS (0x40)
    // Send all chip temperatures and average
    // Upstream keeps only an average per sensor, not one value per chip. The
    // display still expects asic_count values plus the average.
    uint8_t asic_count = GLOBAL_STATE->DEVICE_CONFIG.family.asic_count;
    size_t tempDataSize = (asic_count * sizeof(float)) + sizeof(float);
    if (tempDataSize + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    float tempData[asic_count + 1];
    for (int i = 0; i < asic_count; i++) {
        tempData[i] = power->chip_temp_avg;
    }
    tempData[asic_count] = power->chip_temp_avg;
    
    ret = sendRegisterDataBAP(LVGL_REG_TEMPS, tempData, tempDataSize);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_ASIC_FREQ (0x41)
    if (sizeof(float) + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    ret = sendRegisterDataBAP(LVGL_REG_ASIC_FREQ, &power->frequency_value, sizeof(float)); 
    if (ret != ESP_OK) return ret;

    // LVGL_REG_FAN (0x42)
    if (sizeof(float) * 2 + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    float fanData[2] = 
    {
        (float)power->fan_rpm,   // Fan RPM
        (float)power->fan_perc   // Fan Percentage
    };
    ret = sendRegisterDataBAP(LVGL_REG_FAN, fanData, sizeof(float) * 2);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_POWER_STATS (0x43)
    float powerStats[4] = {
        power->voltage,    // Voltage
        power->current,    // Current
        power->power,      // Power
        VCORE_get_voltage_mv(GLOBAL_STATE)      // Voltage Domain
    };
    ret = sendRegisterDataBAP(LVGL_REG_POWER_STATS, powerStats, sizeof(float) * 4);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_ASIC_INFO (0x44)
    if (sizeof(uint16_t) * 2 + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    uint16_t asicInfo[2] = {
        asic_count,      // ASIC Count
        //power->vr_temp  // VR Temperature
    };
    ret = sendRegisterDataBAP(LVGL_REG_ASIC_INFO, asicInfo, sizeof(uint16_t) * 2);
    if (ret != ESP_OK) return ret;

    // LVGL_REG_UPTIME (0x45)
    if (sizeof(uint32_t) + 2 > MAX_BUFFER_SIZE_BAP) return ESP_ERR_NO_MEM;
    uint32_t uptimeSeconds = ((esp_timer_get_time() - GLOBAL_STATE->SYSTEM_MODULE.start_time_us) / 1000000);
    ret = sendRegisterDataBAP(LVGL_REG_UPTIME, &uptimeSeconds, sizeof(uint32_t));
    if (ret != ESP_OK) return ret;

    // LVGL_REG_VREG_TEMP   0x46
    float vreg_temp = power->vr_temp;
    ret = sendRegisterDataBAP(LVGL_REG_VREG_TEMP, &vreg_temp, sizeof(float));
    if (ret != ESP_OK) return ret;

    return ESP_OK;
}

esp_err_t lvglUpdateDisplayDeviceStatusBAP(GlobalState *GLOBAL_STATE) 
{

    static TickType_t lastMonitorUpdateTime = 0;
    TickType_t currentTime = xTaskGetTickCount();
    
    if ((currentTime - lastMonitorUpdateTime) < pdMS_TO_TICKS(DISPLAY_UPDATE_INTERVAL_MS*4)) {
        return ESP_OK;
    }
    lastMonitorUpdateTime = currentTime;

    esp_err_t ret;

    // LVGL_REG_DEVICE_SERIAL 0x70
    static char serialNumber[MAX_SERIAL_LENGTH] = {0};
    char *serial = nvs_config_get_string(NVS_CONFIG_SERIAL_NUMBER);
    strlcpy(serialNumber, serial != NULL ? serial : "", MAX_SERIAL_LENGTH);
    free(serial);
    ret = sendRegisterDataBAP(LVGL_REG_DEVICE_SERIAL, serialNumber, strlen(serialNumber));
    if (ret != ESP_OK) return ret;

    // LVGL_REG_BOARD_MODEL 0x71
    static char boardModel[MAX_MODEL_LENGTH] = {0};
    strlcpy(boardModel, GLOBAL_STATE->DEVICE_CONFIG.family.asic.name, MAX_MODEL_LENGTH);
    ret = sendRegisterDataBAP(LVGL_REG_BOARD_MODEL, boardModel, strlen(boardModel));
    if (ret != ESP_OK) return ret;

    // LVGL_REG_BOARD_FIRMWARE_VERSION 0x72
    static char firmwareVersion[MAX_FIRMWARE_VERSION_LENGTH] = {0};
    strlcpy(firmwareVersion, esp_app_get_description()->version, MAX_FIRMWARE_VERSION_LENGTH);
    ret = sendRegisterDataBAP(LVGL_REG_BOARD_FIRMWARE_VERSION, firmwareVersion, strlen(firmwareVersion));
    if (ret != ESP_OK) return ret;

    // LVGL_REG_THEME_CURRENT 0x73
    // TODO(forward port step 3): send the ACS theme preset once theme_api is ported.

    // LVGL_REG_THEMES_AVAILABLE 0x74

    //TODO: Add all themes to the available themes
    

    // New Flags 0x0E to

    if (GLOBAL_STATE->SYSTEM_MODULE.block_found) {
        uint8_t found = 1;
        sendRegisterDataBAP(LVGL_FLAG_FOUND_BLOCK, &found, sizeof(uint8_t));
    }
    if (GLOBAL_STATE->SYSTEM_MODULE.overheat_mode) {
        uint8_t overheat = 1;
        sendRegisterDataBAP(LVGL_FLAG_OVERHEAT_MODE, &overheat, sizeof(uint8_t));
    }
    return ESP_OK;
}

// lvglUpdateDisplayAPIBAP (mempool data) was compiled out in the ACS build
// (USE_MEMPOOL_API 0) and is not carried over.

/// @brief waits for a serial response from the device
/// @param buf buffer to read data into
/// @param size size of the buffer
/// @param timeout_ms number of ms to wait before timing out
/// @return number of bytes read, or -1 on error
int16_t SERIAL_rx_BAP(GlobalState *GLOBAL_STATE, uint8_t *buf, uint16_t size, uint16_t timeout_ms) {
    memset(buf, 0, size);
    
    // Set receiving flag
    is_receiving_data = true;
    
    int16_t bytes_read = uart_read_bytes(ACS_DISPLAY_UART, buf, size, timeout_ms / portTICK_PERIOD_MS);

    if (bytes_read > 0) {
        // Update last receive time
        last_receive_time = xTaskGetTickCount();
        
        ESP_LOGD("Serial BAP", "rx: %d bytes", bytes_read);

        // Minimum message size: preamble (2) + reg (1) + len (1) + data (1) + CRC (2) = 7 bytes
        if (bytes_read < 7) {
            ESP_LOGE("Serial BAP", "Message too short");
            is_receiving_data = false;  // Clear flag before returning
            return -1;
        }

        if (buf[0] == 0xFF && buf[1] == 0xAA) {
            uint8_t data_len = buf[3];
            
            // Verify total message length
            if (bytes_read != data_len + 6) { // preamble + reg + len + data + CRC
                ESP_LOGE("Serial BAP", "Invalid message length");
                is_receiving_data = false;  // Clear flag before returning
                return -1;
            }
            
            // Calculate CRC16 of received message (excluding CRC bytes)
            uint16_t calculated_crc = calculate_crc16(&buf[2], bytes_read - 4);  // Start after preamble, exclude CRC bytes
            crcBufferTX[0] = (calculated_crc >> 8) & 0xFF;
            crcBufferTX[1] = calculated_crc & 0xFF;

            
            
            if (calculated_crc != ((buf[bytes_read - 2] << 8) | (buf[bytes_read - 1]))) {
                ESP_LOGE("Serial BAP", "CRC mismatch: received 0x%04X, calculated 0x%04X", 
                         (buf[bytes_read - 2] << 8) | (buf[bytes_read - 1]), calculated_crc);
                SERIAL_send_BAP(crcBufferTX, 2, false);
                is_receiving_data = false;  // Clear flag before returning
                return -1;
            }
            
            // Process the message based on register
            if (data_len == bytes_read - 6) {
                // A handler that drops its payload clears this, so the display
                // gets no CRC reply and does not report a save that did not happen.
                bool bap_ack = true;
                switch (buf[2]) {
                    case LVGL_REG_SETTINGS_HOSTNAME:
                    {
                        ESP_LOGI("Serial BAP", "Received hostname");
                        char hostname[64] = {0};
                        if (!bap_copy_string(hostname, sizeof(hostname), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped hostname for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(hostname) - 1));
                            bap_ack = false;
                            break;
                        }
                        ESP_LOGI("Serial BAP", "Hostname: %s", hostname);
                        nvs_config_set_string(NVS_CONFIG_HOSTNAME, hostname);
                        break;
                    }
                case LVGL_REG_SETTINGS_WIFI_SSID:
                    {
                        ESP_LOGI("Serial BAP", "Received wifi ssid");
                        char ssid[64] = {0};
                        if (!bap_copy_string(ssid, sizeof(ssid), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped ssid for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(ssid) - 1));
                            bap_ack = false;
                            break;
                        }
                        ESP_LOGI("Serial BAP", "SSID: %s", ssid);
                        nvs_config_set_string(NVS_CONFIG_WIFI_SSID, ssid);
                        break;
                    }
                case LVGL_REG_SETTINGS_WIFI_PASSWORD:
                    {
                        ESP_LOGI("Serial BAP", "Received wifi password");
                        char password[64] = {0};
                        if (!bap_copy_string(password, sizeof(password), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped password for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(password) - 1));
                            bap_ack = false;
                            break;
                        }
                        nvs_config_set_string(NVS_CONFIG_WIFI_PASS, password);
                        break;
                    }
                case LVGL_REG_SETTINGS_STRATUM_URL_MAIN:
                    {
                        ESP_LOGI("Serial BAP", "Received stratum url main");
                        char url[128] = {0};
                        if (!bap_copy_string(url, sizeof(url), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped url for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(url) - 1));
                            bap_ack = false;
                            break;
                        }
                        ESP_LOGI("Serial BAP", "URL: %s", url);
                        bap_ack = set_pool_url(nvs_config_get_u16(NVS_CONFIG_PRIMARY_POOL_INDEX), url);
                        break;
                    }
                case LVGL_REG_SETTINGS_STRATUM_PORT_MAIN:
                    ESP_LOGI("Serial BAP", "Received stratum port main");
                    ESP_LOGI("Serial BAP", "Port: %d", buf[4] * 256 + buf[5]);
                    bap_ack = set_pool_field(nvs_config_get_u16(NVS_CONFIG_PRIMARY_POOL_INDEX), "stratumPort", NULL, buf[4] * 256 + buf[5]);
                    break;
                case LVGL_REG_SETTINGS_STRATUM_USER_MAIN:
                    {
                        ESP_LOGI("Serial BAP", "Received stratum user main");
                        char user[128] = {0};
                        if (!bap_copy_string(user, sizeof(user), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped user for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(user) - 1));
                            bap_ack = false;
                            break;
                        }
                        ESP_LOGI("Serial BAP", "User: %s", user);
                        bap_ack = set_pool_field(nvs_config_get_u16(NVS_CONFIG_PRIMARY_POOL_INDEX), "stratumUser", user, 0);
                        break;
                    }
                case LVGL_REG_SETTINGS_STRATUM_PASSWORD_MAIN:
                    {
                        ESP_LOGI("Serial BAP", "Received stratum password main");
                        char password[64] = {0};
                        if (!bap_copy_string(password, sizeof(password), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped password for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(password) - 1));
                            bap_ack = false;
                            break;
                        }
                        bap_ack = set_pool_field(nvs_config_get_u16(NVS_CONFIG_PRIMARY_POOL_INDEX), "stratumPassword", password, 0);
                        break;
                    }
                case LVGL_REG_SETTINGS_STRATUM_URL_FALLBACK:
                    {
                        ESP_LOGI("Serial BAP", "Received stratum url fallback");
                        char url[128] = {0};
                        if (!bap_copy_string(url, sizeof(url), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped url for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(url) - 1));
                            bap_ack = false;
                            break;
                        }
                        ESP_LOGI("Serial BAP", "URL: %s", url);
                        bap_ack = set_pool_url(nvs_config_get_u16(NVS_CONFIG_SECONDARY_POOL_INDEX), url);
                        break;
                    }
                case LVGL_REG_SETTINGS_STRATUM_PORT_FALLBACK:
                    ESP_LOGI("Serial BAP", "Received stratum port fallback");
                    ESP_LOGI("Serial BAP", "Port: %d", buf[4] * 256 + buf[5]);
                    bap_ack = set_pool_field(nvs_config_get_u16(NVS_CONFIG_SECONDARY_POOL_INDEX), "stratumPort", NULL, buf[4] * 256 + buf[5]);
                    break;
                case LVGL_REG_SETTINGS_STRATUM_USER_FALLBACK:
                    {
                        ESP_LOGI("Serial BAP", "Received stratum user fallback");
                        char user[128] = {0};
                        if (!bap_copy_string(user, sizeof(user), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped user for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(user) - 1));
                            bap_ack = false;
                            break;
                        }
                        ESP_LOGI("Serial BAP", "User: %s", user);
                        bap_ack = set_pool_field(nvs_config_get_u16(NVS_CONFIG_SECONDARY_POOL_INDEX), "stratumUser", user, 0);
                        break;
                    }
                case LVGL_REG_SETTINGS_STRATUM_PASSWORD_FALLBACK:
                    {
                        ESP_LOGI("Serial BAP", "Received stratum password fallback");
                        char password[64] = {0};
                        if (!bap_copy_string(password, sizeof(password), buf + 4, data_len)) {
                            ESP_LOGE("Serial BAP", "Dropped password for register 0x%02X: %u bytes, max %u",
                                     buf[2], (unsigned)data_len, (unsigned)(sizeof(password) - 1));
                            bap_ack = false;
                            break;
                        }
                        bap_ack = set_pool_field(nvs_config_get_u16(NVS_CONFIG_SECONDARY_POOL_INDEX), "stratumPassword", password, 0);
                        break;
                    }
                case LVGL_REG_SETTINGS_ASIC_VOLTAGE:
                    ESP_LOGI("Serial BAP", "Received asic voltage");
                    ESP_LOGI("Serial BAP", "Voltage: %d", buf[4] * 256 + buf[5]);
                    uint16_t voltage = buf[4] * 256 + buf[5];
                    if (voltage <= 1500 && voltage >= 800) {
                        nvs_config_set_u16(NVS_CONFIG_ASIC_VOLTAGE, voltage);
                        ESP_LOGI("Serial BAP", "Setting ASIC voltage to %d", voltage);
                    }
                    else 
                    {
                        ESP_LOGE("Serial BAP", "Invalid voltage: %d", voltage);
                    }
                    break;
                case LVGL_REG_SETTINGS_ASIC_FREQ:
                    ESP_LOGI("Serial BAP", "Received asic frequency");
                    ESP_LOGI("Serial BAP", "Frequency: %d", buf[4] * 256 + buf[5]);
                    uint16_t frequency = buf[4] * 256 + buf[5];
                    if (frequency <= 1000 && frequency >= 200) {
                        nvs_config_set_float(NVS_CONFIG_ASIC_FREQUENCY, (float)frequency);
                        ESP_LOGI("Serial BAP", "Setting ASIC frequency to %d", frequency);
                    }
                    else 
                    {
                        ESP_LOGE("Serial BAP", "Invalid frequency: %d", frequency);
                    }
                    break;
                case LVGL_REG_SETTINGS_FAN_SPEED:
                    ESP_LOGI("Serial BAP", "Received fan speed");
                    ESP_LOGI("Serial BAP", "Speed: %d", buf[5]);    
                    uint16_t fan_speed = buf[5];
                    if (fan_speed <= 100) {
                        nvs_config_set_u16(NVS_CONFIG_MANUAL_FAN_SPEED, fan_speed);
                        ESP_LOGI("Serial BAP", "Setting fan speed to %d", fan_speed);
                    }
                    break;
                case LVGL_REG_SETTINGS_AUTO_FAN_SPEED:
                    ESP_LOGI("Serial BAP", "Received auto fan enable flag");
                    ESP_LOGI("Serial BAP", "RAW HEX: %02X", buf[5]);
                    uint16_t auto_fan_enabled = 0x0000 + buf[5];  // Convert to bool (0 or 1)
                    ESP_LOGI("Serial BAP", "Auto fan enabled: %d", auto_fan_enabled);
                    nvs_config_set_bool(NVS_CONFIG_AUTO_FAN_SPEED, auto_fan_enabled != 0);
                    break;
                case LVGL_REG_SPECIAL_THEME:
                    ESP_LOGI("Serial BAP", "Received theme");
                    ESP_LOGI("Serial BAP", "RAW HEX: %02X", buf[4]);
                    // TODO(forward port step 3): ACS theme presets.
                    ESP_LOGW("Serial BAP", "Theme change not ported yet");
                    bap_ack = false;
                    break;
                case LVGL_REG_SPECIAL_PRESET:
                    ESP_LOGI("Serial BAP", "Received preset");
                    ESP_LOGI("Serial BAP", "RAW HEX: %02X", buf[4]);
                    char preset[32] = {0};
                    if (!bap_copy_string(preset, sizeof(preset), buf + 4, data_len)) {
                        ESP_LOGE("Serial BAP", "Dropped preset for register 0x%02X: %u bytes, max %u",
                                 buf[2], (unsigned)data_len, (unsigned)(sizeof(preset) - 1));
                        bap_ack = false;
                        break;
                    }
                    ESP_LOGI("Serial BAP", "Preset: %s", preset);
                    if (!acs_apply_preset(GLOBAL_STATE, preset)) {
                        bap_ack = false;
                    }
                    break;
                case LVGL_REG_SPECIAL_FACTORY_RESET:
                    ESP_LOGW("Serial BAP", "Received factory reset command");
                    // The display asked for this and wipes its own settings.
                    if (factory_reset_clear_settings() != ESP_OK) {
                        bap_ack = false;
                        break;
                    }
                    SERIAL_send_BAP(crcBufferTX, 2, false);
                    vTaskDelay(pdMS_TO_TICKS(2000));
                    esp_restart();
                    break;
                case LVGL_REG_SPECIAL_RESTART:
                    ESP_LOGI("Serial BAP", "Received restart command");
                    // send crc before restart
                    SERIAL_send_BAP(crcBufferTX, 2, false);
                    vTaskDelay(pdMS_TO_TICKS(2000));
                    esp_restart();
                    break;
                case LVGL_FLAG_OVERHEAT_MODE:
                    ESP_LOGI("Serial BAP", "Received overheat mode flag");
                    ESP_LOGI("Serial BAP", "RAW HEX: %02X", buf[4]);
                    uint16_t flag_overheat_mode = 0x0000 + buf[4];
                    ESP_LOGI("Serial BAP", "Overheat mode: %d", flag_overheat_mode);
                    nvs_config_set_bool(NVS_CONFIG_OVERHEAT_MODE, flag_overheat_mode != 0);
                    break;
                // current theme
                case LVGL_REG_THEME_CURRENT:
                    ESP_LOGI("Serial BAP", "Received current theme");
                    char themeName[32] = {0};
                    if (!bap_copy_string(themeName, sizeof(themeName), buf + 4, data_len)) {
                        ESP_LOGE("Serial BAP", "Dropped themeName for register 0x%02X: %u bytes, max %u",
                                 buf[2], (unsigned)data_len, (unsigned)(sizeof(themeName) - 1));
                        bap_ack = false;
                        break;
                    }
                    ESP_LOGW("Serial BAP", "Theme %s not applied: theme presets not ported yet", themeName);
                    bap_ack = false;
                    break;
                default:
                        ESP_LOGI("Serial BAP", "Received unknown register");
                        ESP_LOGI("Serial BAP", "RAW HEX: %02X", buf[2]);
                        break;
                }
                if (bap_ack) {
                    SERIAL_send_BAP(crcBufferTX, 2, false);
                }
            }
            else {
                ESP_LOGI("Serial BAP", "Received invalid length");           
                ESP_LOGI("Serial BAP", "Expected: %d, Received: %d", buf[3], bytes_read - 4);
            }
        }
    }
    
    // Clear receiving flag
    is_receiving_data = false;
    return bytes_read;
}

esp_err_t lvglStartupLoopBAP(GlobalState *GLOBAL_STATE) 
{

    static TickType_t lastMonitorUpdateTime = 0;
    TickType_t currentTime = xTaskGetTickCount();
    
    if ((currentTime - lastMonitorUpdateTime) < pdMS_TO_TICKS(DISPLAY_UPDATE_INTERVAL_MS)) 
    {
        return ESP_OK;
    }
    lastMonitorUpdateTime = currentTime;

    SystemModule *module = &GLOBAL_STATE->SYSTEM_MODULE;
    if (!module->is_connected) 
    {
        uint8_t startup_done = 0;
        sendRegisterDataBAP(LVGL_FLAG_STARTUP_DONE, &startup_done, sizeof(uint8_t));
        sendRegisterDataBAP(LVGL_REG_IP_ADDR, "", 0);
    }

    return ESP_OK;
}

esp_err_t lvglOverheatLoopBAP(GlobalState *GLOBAL_STATE) {
    static TickType_t lastMonitorUpdateTime = 0;
    TickType_t currentTime = xTaskGetTickCount();
    
    if ((currentTime - lastMonitorUpdateTime) < pdMS_TO_TICKS(DISPLAY_UPDATE_INTERVAL_MS)) 
    {
        return ESP_OK;
    }
    lastMonitorUpdateTime = currentTime;

    SystemModule *module = &GLOBAL_STATE->SYSTEM_MODULE;
    if (module->overheat_mode) 
    {
        uint8_t overheat = 1;
        sendRegisterDataBAP(LVGL_FLAG_OVERHEAT_MODE, &overheat, sizeof(uint8_t));
        sendRegisterDataBAP(LVGL_REG_IP_ADDR, "", 0);
    }

    return ESP_OK;
}

// send theme to BAP
esp_err_t lvglSendThemeBAP(char themeName[32]) {
    sendRegisterDataBAP(LVGL_REG_SPECIAL_THEME, themeName, strlen(themeName));
    ESP_LOGI("LVGL", "Sent theme: %s", themeName);
    return ESP_OK;
}

// Tell the display to wipe its own settings and restart into first start.
// Sent a few times because a send is skipped while the display is talking.
esp_err_t lvglSendFactoryResetBAP(void) {
    esp_err_t ret = ESP_OK;
    for (int i = 0; i < 3; i++) {
        is_receiving_data = false;
        last_receive_time = 0;
        ret = sendRegisterDataBAP(LVGL_REG_SPECIAL_FACTORY_RESET, NULL, 0);
        vTaskDelay(pdMS_TO_TICKS(300));
    }
    return ret;
}

// send preset to BAP
esp_err_t lvglSendPresetBAP() {
    char preset[32] = {0};
    char *preset_str = nvs_config_get_string(NVS_CONFIG_AUTOTUNE_PRESET);
    strlcpy(preset, preset_str != NULL ? preset_str : "", sizeof(preset));
    free(preset_str);
    
    size_t preset_len = strlen(preset);
    ESP_LOGI("LVGL", "Sending preset length: %d", preset_len);
    ESP_LOGI("LVGL", "Sending preset: %s", preset);

    vTaskDelay(pdMS_TO_TICKS(1000));

    // clear receiving flag due to bug TODO: Why is this happening when the same sendRegisterDataBAP is used for other registers with no issues?
    is_receiving_data = false;
    esp_err_t ret = sendRegisterDataBAP(LVGL_REG_SPECIAL_PRESET, preset, preset_len);
    if (ret != ESP_OK) {
        ESP_LOGE("LVGL", "Failed to send preset");
        return ret;
    }
    
    return ESP_OK;
}


// ACS display task: replaces the ACS SYSTEM_task display loop of the v2.5.1 base.
static void ACS_DISPLAY_task(void *pvParameters)
{
    static uint8_t rxBuffer[MAX_BUFFER_SIZE_BAP];
    SystemModule *module = &GLOBAL_STATE->SYSTEM_MODULE;

    while (1) {
        if (!module->is_connected) {
            SERIAL_rx_BAP(GLOBAL_STATE, rxBuffer, sizeof(rxBuffer), 50);
            lvglStartupLoopBAP(GLOBAL_STATE);
            continue;
        }

        SERIAL_rx_BAP(GLOBAL_STATE, rxBuffer, sizeof(rxBuffer), 15);

        if (module->overheat_mode) {
            lvglOverheatLoopBAP(GLOBAL_STATE);
            vTaskDelay(pdMS_TO_TICKS(10));
            continue;
        }

        lvglUpdateDisplayNetworkBAP(GLOBAL_STATE);
        lvglUpdateDisplayMiningBAP(GLOBAL_STATE);
        lvglUpdateDisplayMonitoringBAP(GLOBAL_STATE);
        lvglUpdateDisplayDeviceStatusBAP(GLOBAL_STATE);
    }
}

esp_err_t ACS_DISPLAY_start(GlobalState *state)
{
    GLOBAL_STATE = state;
    esp_err_t ret = lvglDisplay_initBAP();
    if (ret != ESP_OK) return ret;
    if (xTaskCreate(ACS_DISPLAY_task, "acs display", 8192, NULL, 4, NULL) != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}
