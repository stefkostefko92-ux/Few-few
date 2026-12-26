# Трети страни в APK-то (активи)

| Актив | Файл | Лиценз | Източник |
| --- | --- | --- | --- |
| Golos Text (променлив, wght 400–900) | `app/src/main/res/font/golos_text.ttf` | SIL OFL 1.1 — `GolosText-OFL.txt` | github.com/google/fonts, `ofl/golostext` |
| Material Symbols Rounded (статичен екземпляр FILL 1, wght 500, opsz 24; само използваните глифове) | `app/src/main/res/font/material_symbols.ttf` | Apache 2.0 — `MaterialSymbols-Apache-2.0.txt` | github.com/google/material-design-icons, `variablefont/` |

Шрифтът с иконите се прави наново с `tools/subset_symbols.py` (fonttools), иконата на приложението и тази в
известието — с `tools/make_launcher_icon.py` (Pillow). Никъде няма SVG (правило на репото).

Библиотеките (AndroidX, OkHttp, kotlinx, Haze, Google Play services) идват от Gradle; техните лицензи са в
`gradle/libs.versions.toml` по координати и се показват в Play Console при нужда.
