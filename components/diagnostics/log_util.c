#include "log_util.h"

#include <stdbool.h>
#include <string.h>
#include <strings.h>

const char * log_level_normalize(const char * level)
{
    if (level == NULL) {
        return "info";
    }
    if (strcasecmp(level, "warning") == 0 || strcasecmp(level, "warn") == 0) {
        return "warning";
    }
    if (strcasecmp(level, "error") == 0 || strcasecmp(level, "err") == 0) {
        return "error";
    }
    if (strcasecmp(level, "critical") == 0 || strcasecmp(level, "fatal") == 0) {
        return "critical";
    }
    if (strcasecmp(level, "debug") == 0) {
        return "debug";
    }
    return "info";
}

typedef struct
{
    char * out;
    size_t cap; // room for characters, '\0' not counted
    size_t len;
} writer_t;

static void put(writer_t * w, const char * s, size_t n)
{
    if (w->len >= w->cap) {
        return;
    }
    if (n > w->cap - w->len) {
        n = w->cap - w->len;
    }
    memcpy(w->out + w->len, s, n);
    w->len += n;
}

static void put_str(writer_t * w, const char * s)
{
    put(w, s, strlen(s));
}

/** End of a JSON string that starts at `s` (just after the opening quote). */
static const char * string_end(const char * s)
{
    while (*s != '\0' && *s != '"') {
        if (*s == '\\' && s[1] != '\0') {
            s++;
        }
        s++;
    }
    return s;
}

/** Find `"params"` then `[` after `from`. Returns the character after `[`, or NULL. */
static const char * params_start(const char * from)
{
    const char * p = strstr(from, "\"params\"");
    if (p == NULL) {
        return NULL;
    }
    p = strchr(p, '[');
    return p == NULL ? NULL : p + 1;
}

/** Copy up to the first string in a params list, then hide it. Returns where to go on. */
static const char * mask_string_param(writer_t * w, const char * from, const char * start, bool keep_ends)
{
    const char * q = strchr(start, '"');
    if (q == NULL) {
        return from;
    }
    put(w, from, (size_t) (q + 1 - from));
    const char * value = q + 1;
    const char * end = string_end(value);
    const size_t n = (size_t) (end - value);
    if (keep_ends && n > 12) {
        put(w, value, 6);
        put_str(w, "...");
        put(w, end - 4, 4);
    } else {
        put_str(w, "***");
    }
    return end; // the closing quote is copied with the rest
}

static const char * mask_after(writer_t * w, const char * from, const char * key, bool to_eol)
{
    const char * k = strstr(from, key);
    if (k == NULL) {
        return NULL;
    }
    const char * value = k + strlen(key);
    put(w, from, (size_t) (value - from));
    if (*value == '"' || *value == '\'') {
        const char quote = *value;
        put(w, value, 1);
        put_str(w, "***");
        const char * end = value + 1;
        while (*end != '\0' && *end != quote && *end != '\n' && *end != '\r') {
            if (*end == '\\' && end[1] != '\0' && end[1] != '\n' && end[1] != '\r') {
                end++;
            }
            end++;
        }
        return end; // closing quote (if present) is copied with the rest
    }
    put_str(w, "***");
    const char * end = value;
    if (to_eol) {
        while (*end != '\0' && *end != '\n' && *end != '\r') {
            end++;
        }
    } else {
        while (*end != '\0' && *end != ' ' && *end != '\n' && *end != '\r' && *end != ',' && *end != '"') {
            end++;
        }
    }
    return end;
}

size_t log_mask_secrets(const char * in, char * out, size_t out_len)
{
    if (out == NULL || out_len == 0) {
        return 0;
    }
    writer_t w = {out, out_len - 1, 0};
    if (in == NULL) {
        out[0] = '\0';
        return 0;
    }

    const char * from = in;
    if (strstr(in, "\"mining.authorize\"") != NULL) {
        const char * start = params_start(in);
        if (start != NULL) {
            from = mask_string_param(&w, from, start, false);
            const char * comma = strchr(from, ',');
            if (comma != NULL) {
                from = mask_string_param(&w, from, comma, false);
            }
        }
    } else if (strstr(in, "\"mining.submit\"") != NULL) {
        const char * start = params_start(in);
        if (start != NULL) {
            from = mask_string_param(&w, from, start, true);
        }
    } else {
        static const struct {
            const char * key;
            bool to_eol;
        } keys[] = {
            {"Password: ", true},
            {"password: ", true},
            {"password=", false},
            {"pass=", false},
        };
        for (size_t i = 0; i < sizeof(keys) / sizeof(keys[0]); i++) {
            const char * next = mask_after(&w, from, keys[i].key, keys[i].to_eol);
            if (next != NULL) {
                from = next;
                break;
            }
        }
    }
    put_str(&w, from);
    out[w.len] = '\0';
    return w.len;
}
