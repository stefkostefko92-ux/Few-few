# art/ — сцената „Ядрото“

Моделът, материалите, светлините и камерите са код: нула външни модели, текстури и HDRI. Панелът
тегли само готовите картинки от `public/core/`; тук се влиза само за да се направят наново.

```bash
python3.13 -m venv venv && venv/bin/pip install bpy==5.3.1 openimageio pillow numpy
venv/bin/python art/scene.py wide /tmp/core --s 24 --k 0.4        # чернова за секунди
venv/bin/python art/pack.py --look /tmp/core/wide.exr /tmp/a.png data=danger analysis=warn
```

Крайните кадри (4 ядра, без видеокарта: около 25 минути общо):

```bash
venv/bin/python art/scene.py wide /tmp/core --s 128 --k 0.8333
venv/bin/python art/scene.py tall /tmp/core --s 128 --k 1
for h in pulse work release data defense analysis control; do
  venv/bin/python art/scene.py close-$h /tmp/core --s 96 --k 0.8
  venv/bin/python art/scene.py icon-$h /tmp/core --s 96 --k 1
done
venv/bin/python art/pack.py /tmp/core public/core     # картинките + public/core3d-data.js
```

После: `node --test test/core3d.test.js` и `npm run sweep`. Смяна на цвят минава през `style.css`,
`TINT` в `public/core3d.js` и `TINT` в `art/pack.py` едновременно (М2 го пази).
