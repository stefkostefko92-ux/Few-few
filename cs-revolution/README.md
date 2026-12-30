# Carbon Stealth — фирменият сайт

Статичен сайт на три езика (IT/EN/BG, около 427 страници) за https://carbonstealth.eu, с PHP API за формата, статистиката
и анализа на сайтове и отделен админ панел.

## Стартиране

```bash
npm install
npm run dev                 # страниците и админ панелът локално (без PHP)
bash scripts/regen.sh       # страниците наново след промяна в текст, скрипт, стил или картинка
npx vite build              # → dist/
```

## Къде какво е

| Път | Какво |
|---|---|
| `scripts/home/` · `scripts/generate-home.py` | текстът и страницата на трите начални |
| `scripts/site_shell.py` · `scripts/static-theme.py` | менюто, футърът, формата и видът на вътрешните страници |
| `scripts/generate-*.py` | съдържанието по раздели |
| `public/` | готовите страници, стилове, скриптове, картинки |
| `admin/` · `src/` | админ панелът (React); `src/pricing.json` — цените |
| `api/` · `server/` · `tests/` | PHP: форма, вход, статистика, срокове за пазене |
| `marketing/blender/` | 3D сцените и как се рендерират |

## Още

- Правила, дизайн, гейт и ред на веригата → [`CLAUDE.md`](CLAUDE.md)
- Деплой и поддръжка → [`docs/OPERATIONS-RUNBOOK.md`](docs/OPERATIONS-RUNBOOK.md)
- Ключови думи → [`docs/KEYWORDS.md`](docs/KEYWORDS.md)
