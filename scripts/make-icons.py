"""App icons from scripts/logo-seal.png (the wax seal, cut out, 662 px). Needs Pillow. Run: npm run icons"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
OUT = HERE.parent / 'public'
SEAL = Image.open(HERE / 'logo-seal.png').convert('RGBA')
NIGHT = '#0a0a0b'  # the app's dark background, as in vite.config.ts


def icon(name, size, fill, background=None):
    """The seal, `fill` of the width, on the background (none: see-through)."""
    tile = Image.new('RGBA', (size, size), background or (0, 0, 0, 0))
    side = round(size * fill)
    at = (size - side) // 2
    tile.alpha_composite(SEAL.resize((side, side), Image.LANCZOS), (at, at))
    (tile.convert('RGB') if background else tile).save(OUT / name, optimize=True)
    print(f'wrote public/{name} ({(OUT / name).stat().st_size} bytes)')


icon('favicon.png', 64, 1)
icon('icon-192.png', 192, 1)  # also the logo inside the app and on notifications
icon('icon-512.png', 512, 1)
icon('icon-maskable-512.png', 512, 0.78, NIGHT)  # Android cuts this one to a circle
icon('apple-touch-icon.png', 180, 0.9, NIGHT)  # iPhone rounds the corners itself and shows see-through as black
