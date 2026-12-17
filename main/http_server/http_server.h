#ifndef HTTP_SERVER_H_
#define HTTP_SERVER_H_
#include <esp_http_server.h>

esp_err_t start_rest_server(void *pvParameters);

/** Route ESP_LOG output through the secret filter (serial and live console). Call early in app_main. */
void log_output_start(void);

#endif