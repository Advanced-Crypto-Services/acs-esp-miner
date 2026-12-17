idf_component_register(
SRCS
    "adc.c"
    "i2c_bitaxe.c"
    "main.c"
    "log_buffer.c"
    "nvs_config.c"
    "display.c"
    "screen.c"
    "input.c"
    "filesystem.c"
    "system.c"
    "work_queue.c"
    "lv_font_portfolio-6x8.c"
    "logo.c"
    "images/generated/bitaxe_background.c"
    "images/generated/bitaxe_logo_large.c"
    "images/fonts/ui_font_DigitalNumbers16.c"
    "images/fonts/ui_font_DigitalNumbers28.c"
    "images/fonts/ui_font_OpenSansBold13.c"
    "images/fonts/ui_font_OpenSansBold14.c"
    "images/fonts/ui_font_AngelWish40.c"
    "./bap/bap.c"
    "./bap/bap_protocol.c"
    "./bap/bap_uart.c"
    "./bap/bap_handlers.c"
    "./bap/bap_subscription.c"
    "lvglDisplayBAP.c"
    "factory_reset.c"
    "acs_presets.c"
    "acs_autotune.c"
    "acs_compat.c"
    "acs_event_log.c"
    "device_pins.c"
    "device_config.c"
    "setup_ble.c"
    "task_monitor.c"
    "./http_server/http_server.c"
    "./http_server/websocket.c"
    "./http_server/websocket_log.c"
    "./http_server/websocket_api.c"
    "./http_server/cjson_utils.c"
    "./http_server/system_api_json.c"
    "./http_server/theme_api.c"
    "./http_server/axe-os/api/system/asic_settings.c"
    "./self_test/self_test.c"
    "./tasks/stratum_v1_task.c"
    "./tasks/stratum_v2_task.c"
    "./tasks/protocol_coordinator.c"
    "./tasks/create_jobs_task.c"
    "./tasks/asic_result_task.c"
    "./tasks/power_management_task.c"
    "./tasks/statistics_task.c"
    "./tasks/scoreboard.c"
    "./tasks/hashrate_monitor_task.c"
    "./tasks/fan_controller_task.c"
    "./thermal/EMC2101.c"
    "./thermal/EMC2103.c"
    "./thermal/EMC2302.c"
    "./thermal/TMP1075.c"
    "./thermal/thermal.c"
    "./thermal/PID.c"
    "./power/TPS546.c"
    "./power/DS4432U.c"
    "./power/INA260.c"
    "./power/power.c"
    "./power/vcore.c"
    "./power/asic_reset.c"
    "./power/asic_init.c"
    "${CMAKE_CURRENT_BINARY_DIR}/embedded_web_ui.c"

INCLUDE_DIRS
    "."
    "tasks"
    "http_server"
    "http_server/axe-os/api/system"
    "self_test"
    "bap"
    "thermal"
    "power"
    "${CMAKE_CURRENT_BINARY_DIR}"

REQUIRES
    "asic"
    "connect"
    "dns_server"
    "stratum"
    "stratum_v2"

PRIV_REQUIRES
    "app_update"
    "esp_adc"
    "esp_app_format"
    "esp_driver_gpio"
    "esp_event"
    "esp_http_server"
    "esp_lcd"
    "esp_netif"
    "esp_psram"
    "esp_timer"
    "esp_wifi"
    "nvs_flash"
    "spiffs"
    "vfs"
    "esp_driver_i2c"
    "esp_driver_uart"
    "tcp_transport"
    "esp_mm"
    "bt"

EMBED_FILES "http_server/recovery_page.html"
)

idf_build_set_property(COMPILE_OPTIONS "-DLV_CONF_INCLUDE_SIMPLE=1" APPEND)
idf_build_set_property(COMPILE_OPTIONS "-DLV_CONF_PATH=\"${CMAKE_SOURCE_DIR}/main/lv_conf.h\"" APPEND)

# ACS: the device serves the acs-os web UI (Preact + Vite), embedded in the app like
# upstream's AxeOS. Upstream's axe-os sources stay in the tree, unbuilt, to keep
# later upstream merges simple.
set(WEB_SRC_DIR "${CMAKE_CURRENT_SOURCE_DIR}/http_server/acs-os")
set(WEB_DIST_DIR "${WEB_SRC_DIR}/dist/acs-os")

if("$ENV{GITHUB_ACTIONS}" STREQUAL "true")
    message(STATUS "Running on GitHub Actions. Web ui will be prebuilt.")
    set(WEB_UI_DEPENDS "")
else()
    find_program(NPM_EXECUTABLE npm)
    if(NOT NPM_EXECUTABLE AND NOT EXISTS ${WEB_DIST_DIR})
        message(FATAL_ERROR "npm is not found! Please install it to proceed.")
    endif()

    file(GLOB_RECURSE WEB_UI_SOURCES "${WEB_SRC_DIR}/src/*.*")
    list(APPEND WEB_UI_SOURCES
        "${WEB_SRC_DIR}/package.json"
        "${WEB_SRC_DIR}/package-lock.json"
        "${WEB_SRC_DIR}/vite.config.ts"
        "${WEB_SRC_DIR}/index.html"
    )

    set(WEB_UI_STAMP "${CMAKE_BINARY_DIR}/web_ui_build.stamp")
    add_custom_command(
        OUTPUT ${WEB_UI_STAMP}
        COMMAND ${NPM_EXECUTABLE} ci
        COMMAND ${NPM_EXECUTABLE} run build
        COMMAND ${CMAKE_COMMAND} -E touch ${WEB_UI_STAMP}
        WORKING_DIRECTORY ${WEB_SRC_DIR}
        DEPENDS ${WEB_UI_SOURCES}
        COMMENT "Building acs-os web UI (source files changed)"
        VERBATIM
        USES_TERMINAL
    )
    add_custom_target(web_ui_dist ALL DEPENDS ${WEB_UI_STAMP})
    add_dependencies(${COMPONENT_LIB} web_ui_dist)
    set(WEB_UI_DEPENDS ${WEB_UI_STAMP})
endif()

add_custom_command(
    OUTPUT "${CMAKE_CURRENT_BINARY_DIR}/embedded_web_ui.c" "${CMAKE_CURRENT_BINARY_DIR}/embedded_web_ui.h"
    COMMAND ${PYTHON} "${CMAKE_SOURCE_DIR}/tools/embed_web_ui.py"
            "${WEB_DIST_DIR}"
            "${CMAKE_CURRENT_BINARY_DIR}/embedded_web_ui.c"
            "${CMAKE_CURRENT_BINARY_DIR}/embedded_web_ui.h"
    DEPENDS ${WEB_UI_DEPENDS} "${CMAKE_SOURCE_DIR}/tools/embed_web_ui.py"
    COMMENT "Generating embedded Web UI source files"
    VERBATIM
)
add_custom_target(web_ui_gen DEPENDS "${CMAKE_CURRENT_BINARY_DIR}/embedded_web_ui.c")
add_dependencies(${COMPONENT_LIB} web_ui_gen)
