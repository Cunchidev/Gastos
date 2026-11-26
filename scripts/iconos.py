# Genera los PNG del icono (el mismo dibujo que docs/icono.svg) para instalar la aplicación.
# Uso: python scripts/iconos.py   (necesita Pillow)
from pathlib import Path
from PIL import Image, ImageDraw

DOCS = Path(__file__).resolve().parent.parent / 'docs'
AZUL = (47, 111, 219, 255)
BLANCO = (255, 255, 255, 255)
BARRAS = [(7, 17, 4, 8), (14, 11, 4, 14), (21, 7, 4, 18)]  # x, y, ancho, alto sobre 32


def icono(lado, maskable=False):
    # Se dibuja grande y se reduce para que los bordes salgan suaves.
    g = lado * 4
    img = Image.new('RGBA', (g, g), AZUL if maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # El maskable lleva el dibujo dentro de la zona segura (80 % del centro).
    escala, margen = (g * 0.8 / 32, g * 0.1) if maskable else (g / 32, 0)
    if not maskable:
        d.rounded_rectangle([1 * escala, 1 * escala, 31 * escala, 31 * escala], radius=7 * escala, fill=AZUL)
    for x, y, an, al in BARRAS:
        d.rounded_rectangle([margen + x * escala, margen + y * escala, margen + (x + an) * escala, margen + (y + al) * escala],
                            radius=1.5 * escala, fill=BLANCO)
    return img.resize((lado, lado), Image.LANCZOS)


icono(192).save(DOCS / 'icono-192.png')
icono(512).save(DOCS / 'icono-512.png')
icono(512, maskable=True).save(DOCS / 'icono-maskable-512.png')
print('iconos listos')
