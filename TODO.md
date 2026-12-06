# TODO

## Priority Features

- [ ] [p:med] [src:wrap-up] [2026-12-06] Add a host test app (ESP-IDF `linux` target) for `components/stratum`, run it in CI, so firmware tests stop needing a board

## Bugs / Fix

- [ ] [p:high] [src:wrap-up] [2026-12-06] Fix clang-tidy setup: `idf.py clang-check` ignores `.clang-tidy` (reports readability-* and easily-swappable-parameters) and `HeaderFilterRegex` matches `~/esp/esp-idf/components/` (340k lines of IDF noise). `CLAUDE.md` wrongly says clang-check uses `.clang-tidy`; correct it in the same change
- [ ] [p:med] [src:wrap-up] [2026-12-06] Fix `test/CMakeLists.txt` default `TEST_COMPONENTS` ("bm1397 stratum"): `bm1397` no longer exists, so the `asic` tests never build by default

## Chores

- [ ] [p:med] [src:wrap-up] [2026-12-06] Clean up the 40 ESLint errors in `main/http_server/acs-os` (30 no-unused-vars, 7 no-undef, 3 no-case-declarations), then add `npm run lint` to `build.yml`. Coordinate with `origin/web/eslint-refactor`
- [ ] [p:low] [src:wrap-up] [2026-12-06] Run `npm run format` once in `acs-os` (27 files) in its own commit, add it to `.git-blame-ignore-revs`, then add `format:check` to CI
- [ ] [p:med] [src:wrap-up] [2026-12-06] Upgrade workflow actions off Node 20 (`actions/checkout`, `setup-node`, `setup-python`, `upload-artifact`) in all workflows; GitHub now forces them onto Node 24
- [ ] [p:low] [src:wrap-up] [2026-12-06] Fix the stale `idf5.1_py3.8_env` Python path in `.devcontainer/devcontainer.json` (image is `espressif/idf:v5.4`)
- [ ] [p:low] [src:wrap-up] [2026-12-06] Remove the legacy GNU Make `Makefile` (`PROJECT_NAME := i2c-simple`); the project builds with CMake

## Research
