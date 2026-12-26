# Студио за картите — портретите J/Q/K, жокерът, асата и семената

Офлайн рендер с Blender Cycles (`bpy`, само CPU). Готовите WebP са в
`src/features/game/cards/img/` и се комитват; билдът и играчът не рендерират нищо.

| Файл | Какво прави |
|------|-------------|
| `human.py` | глава и рамене от CC0 модела на MakeHuman: морфове, очи, вежди, мигли |
| `hair.py` | коса, брада и хермелин като истински косми (водачи с колизии + кичури) |
| `kit.py`, `suits.py` | материали, светлини, скъпоценни камъни; контурите на четирите бои |
| `cast.py` | „актьорският състав“: 12 различни лица + шутът, цветовете по боя |
| `court.py` | една половина на фигура: корона/диадема/барета, мантия, бижута, фон |
| `gems.py` | семена (лак), аса (шлифован камък в обков), камъкът на преградата |
| `compose.py` | двете огледални половини + преграда → WebP; изчиства алфата на семената |

## Пускане

```bash
python3 -m venv v && v/bin/pip install bpy==5.0.1 numpy scipy shapely pillow   # Python 3.11
export MH_DIR=<папка с активите>     # a/ = разархивирани пакети, mp/ = mpfb2-master
v/bin/python court.py KH out/courts/KH.png --w 560 --spp 64     # KS … JC, XX (жокерът)
PX=224 v/bin/python gems.py out/gems pip-H pip-H-flip           # S H D C D4 C4
PX=560 v/bin/python gems.py out/gems ace-H                      # и medal-S/H/D/C/X
v/bin/python compose.py out ../../../src/features/game/cards/img
```

Дребна поправка по готов портрет: `court.py QH patch.png … --border 0.36,0.64,0,0.24` рендерира
само тази част (същите косми и светлина), после се слага върху стария кадър.

`D4`/`C4` са за четирицветното тесте (синьо каро, зелена спатия). `-flip` е семето с
главата надолу, осветено отгоре — затова обърнатите семена не се въртят с CSS.

## Активи и лицензи

Само **CC0** (без ограничения и без посочване), нищо от тях не е в репото:

- `makehuman_system_assets_cc0.zip` от files.makehumancommunity.org — кожи, очи, вежди, мигли;
- `mpfb2` (github.com/makehumancommunity/mpfb2) — само `data/3dobjs/base.obj`, `data/targets/`
  и `data/mesh_metadata/` (`LICENSE.ASSETS.md`: CC0). Кодът му е GPL и **не се ползва**.

В общностните пакети има и файлове под AGPL/CC-BY въпреки „cc0“ в името — проверявай
реда `license` във всеки `.mhclo`, преди да добавиш нов. Лицата са измислени (морфове),
не изобразяват реални хора.
