from PIL import Image, ImageDraw

SRC = r"C:\Users\User\Documents\room-rental-manager\public\icons\icon-512.png"
DST32 = r"C:\Users\User\Documents\room-rental-manager\public\favicon-32.png"
DSTICO = r"C:\Users\User\Documents\room-rental-manager\public\favicon.ico"

# Circular-mask the house artwork at full size (smooth edge), then downscale.
src = Image.open(SRC).convert("RGBA")
S = src.size[0]
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).ellipse([S // 64, S // 64, S - 1 - S // 64, S - 1 - S // 64], fill=255)
src.putalpha(mask)

src.resize((32, 32), Image.LANCZOS).save(DST32)
src.resize((48, 48), Image.LANCZOS).save(DSTICO, sizes=[(16, 16), (32, 32), (48, 48)])

# Verify: corners transparent, center opaque.
chk = Image.open(DST32)
a = chk.getchannel("A")
print("favicon-32.png", chk.size, "corner alpha:", a.getpixel((0, 0)), "center alpha:", a.getpixel((16, 16)))
ico = Image.open(DSTICO)
print("favicon.ico", ico.size)
import os
print("sizes:", os.path.getsize(DST32), os.path.getsize(DSTICO))
