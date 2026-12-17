#include "acs_compat.h"

#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include "esp_log.h"
#include "acs_presets.h"
#include "nvs_config.h"
#include "stratum_api.h"
#include "system.h"

static const char * TAG = "acs_compat";

bool acs_pool_set_field(GlobalState * GLOBAL_STATE, uint16_t index, const char * key, const char * str_value, int num_value)
{
    if (index >= MAX_POOLS) return false;
    char * json = nvs_config_get_string_indexed(NVS_CONFIG_POOL, index);
    cJSON * root = (json != NULL && json[0] != '\0') ? cJSON_Parse(json) : NULL;
    free(json);
    if (root == NULL) root = cJSON_CreateObject();
    if (root == NULL) return false;

    cJSON_DeleteItemFromObject(root, key);
    cJSON * item = str_value != NULL ? cJSON_CreateString(str_value) : cJSON_CreateNumber(num_value);
    if (item == NULL || !cJSON_AddItemToObject(root, key, item)) {
        cJSON_Delete(item);
        cJSON_Delete(root);
        return false;
    }
    char * out = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    if (out == NULL) return false;
    nvs_config_set_string_indexed(NVS_CONFIG_POOL, index, out);
    free(out);
    SYSTEM_load_pool_from_nvs(GLOBAL_STATE, index);
    return true;
}

bool acs_pool_set_url(GlobalState * GLOBAL_STATE, uint16_t index, const char * url)
{
    const char * host = url;
    if (strncasecmp(host, "stratum+tcp://", 14) == 0) {
        host += 14;
        if (!acs_pool_set_field(GLOBAL_STATE, index, "stratumTLS", NULL, DISABLED)) return false;
    } else if (strncasecmp(host, "stratum+tls://", 14) == 0 || strncasecmp(host, "stratum+ssl://", 14) == 0) {
        host += 14;
        if (!acs_pool_set_field(GLOBAL_STATE, index, "stratumTLS", NULL, BUNDLED_CRT)) return false;
    }
    return acs_pool_set_field(GLOBAL_STATE, index, "stratumURL", host, 0);
}

static bool get_str(cJSON * root, const char * key, size_t max_len, const char ** out)
{
    cJSON * item = cJSON_GetObjectItem(root, key);
    if (item == NULL) return true;
    if (!cJSON_IsString(item) || strlen(item->valuestring) > max_len) {
        ESP_LOGW(TAG, "invalid '%s'", key);
        return false;
    }
    *out = item->valuestring;
    return true;
}

static bool get_port(cJSON * root, const char * key, int * out)
{
    cJSON * item = cJSON_GetObjectItem(root, key);
    if (item == NULL) return true;
    if (!cJSON_IsNumber(item) || item->valueint < 1 || item->valueint > 65535) {
        ESP_LOGW(TAG, "invalid '%s'", key);
        return false;
    }
    *out = item->valueint;
    return true;
}

typedef struct {
    const char * url;
    const char * user;
    const char * pass;
    const char * protocol; // "SV1" or "SV2"
    const char * pubkey;   // Sv2 pool authority key, "" for none
    int port;
    int tls; // -1 unset, 0 off, 1 bundled CA certificates
} LegacyPool;

static bool read_pool(cJSON * root, const char * prefix, LegacyPool * p)
{
    char k[40];
    bool ok = true;
    snprintf(k, sizeof(k), "%sURL", prefix);
    ok &= get_str(root, k, 255, &p->url);
    snprintf(k, sizeof(k), "%sUser", prefix);
    ok &= get_str(root, k, 255, &p->user);
    snprintf(k, sizeof(k), "%sPassword", prefix);
    ok &= get_str(root, k, 255, &p->pass);
    snprintf(k, sizeof(k), "%sPort", prefix);
    ok &= get_port(root, k, &p->port);
    snprintf(k, sizeof(k), "%sV2AuthorityPubkey", prefix);
    ok &= get_str(root, k, 128, &p->pubkey);
    snprintf(k, sizeof(k), "%sProtocol", prefix);
    ok &= get_str(root, k, 8, &p->protocol);
    if (p->protocol && strcmp(p->protocol, STRATUM_V1) != 0 && strcmp(p->protocol, STRATUM_V2) != 0) {
        ESP_LOGW(TAG, "invalid '%s': %s", k, p->protocol);
        ok = false;
    }
    // TLS: 0 off, 1 on with the bundled CA certificates. A custom
    // certificate (2) needs the cert text, so it stays upstream-API only.
    p->tls = -1;
    snprintf(k, sizeof(k), "%sTLS", prefix);
    cJSON * tls = cJSON_GetObjectItem(root, k);
    if (tls != NULL) {
        int v = cJSON_IsBool(tls) ? cJSON_IsTrue(tls) : (cJSON_IsNumber(tls) ? tls->valueint : -1);
        if (v != 0 && v != 1) {
            ESP_LOGW(TAG, "invalid '%s'", k);
            ok = false;
        } else {
            p->tls = v;
        }
    }
    return ok;
}

static bool write_pool(GlobalState * GLOBAL_STATE, uint16_t index, const LegacyPool * p)
{
    bool ok = true;
    if (p->url) ok &= acs_pool_set_url(GLOBAL_STATE, index, p->url);
    if (p->port) ok &= acs_pool_set_field(GLOBAL_STATE, index, "stratumPort", NULL, p->port);
    if (p->user) ok &= acs_pool_set_field(GLOBAL_STATE, index, "stratumUser", p->user, 0);
    if (p->pass) ok &= acs_pool_set_field(GLOBAL_STATE, index, "stratumPassword", p->pass, 0);
    // After the URL, so an explicit TLS choice wins over a stratum+tls:// prefix.
    if (p->tls >= 0) ok &= acs_pool_set_field(GLOBAL_STATE, index, "stratumTLS", NULL, p->tls ? BUNDLED_CRT : DISABLED);
    if (p->protocol) ok &= acs_pool_set_field(GLOBAL_STATE, index, "stratumProtocol", p->protocol, 0);
    if (p->pubkey) ok &= acs_pool_set_field(GLOBAL_STATE, index, "stratumV2AuthorityPubkey", p->pubkey, 0);
    return ok;
}

bool acs_compat_patch(GlobalState * GLOBAL_STATE, cJSON * root)
{
    if (root == NULL) return true;

    // Old flat pool keys. Ignored when the request also sends upstream "pools".
    if (cJSON_GetObjectItem(root, "pools") == NULL) {
        LegacyPool primary = {0}, fallback = {0};
        if (!read_pool(root, "stratum", &primary) || !read_pool(root, "fallbackStratum", &fallback)) return false;
        if (!write_pool(GLOBAL_STATE, nvs_config_get_u16(NVS_CONFIG_PRIMARY_POOL_INDEX), &primary)) return false;
        if (!write_pool(GLOBAL_STATE, nvs_config_get_u16(NVS_CONFIG_SECONDARY_POOL_INDEX), &fallback)) return false;
    }

    // Old "fanspeed" (manual fan %) -> upstream "manualFanSpeed".
    cJSON * fan = cJSON_GetObjectItem(root, "fanspeed");
    if (fan != NULL && cJSON_GetObjectItem(root, "manualFanSpeed") == NULL) {
        cJSON_AddItemToObject(root, "manualFanSpeed", cJSON_Duplicate(fan, false));
    }

    cJSON * autotune = cJSON_GetObjectItem(root, "autotune");
    if (autotune != NULL) {
        if (!cJSON_IsNumber(autotune) && !cJSON_IsBool(autotune)) return false;
        nvs_config_set_u16(NVS_CONFIG_AUTOTUNE_FLAG, cJSON_IsTrue(autotune) || autotune->valueint ? 1 : 0);
    }

    cJSON * preset = cJSON_GetObjectItem(root, "presetName");
    if (preset != NULL) {
        if (!cJSON_IsString(preset) || !acs_apply_preset(GLOBAL_STATE, preset->valuestring)) return false;
    }
    return true;
}

void acs_compat_info(cJSON * root)
{
    char * preset = nvs_config_get_string(NVS_CONFIG_AUTOTUNE_PRESET);
    cJSON_AddStringToObject(root, "autotune_preset", preset ? preset : "");
    free(preset);
    cJSON_AddNumberToObject(root, "autotune", nvs_config_get_u16(NVS_CONFIG_AUTOTUNE_FLAG));
}
