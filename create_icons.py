#!/usr/bin/env python3
from PIL import Image, ImageDraw
import os

BASE = r"C:\Users\User\Documents\room-rental-manager\public"

def make_gold_logo(size, filename, maskable=False):
    """Create a circular gold-ring logo of given size, save to public/<filename>."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    brass = (209, 169, 97, 255)
    
    if maskable:
        # Maskable icons: only the ring edges (no central filled area)
        # The maskable purpose expects the icon to look correct when masked into a circle
        # Draw four ring segments at the edges
        ring_thick = size // 10
        inner = size // 2 - ring_thick // 2
        # Top ring
        draw.rectangle([inner, inner, size - 1 - inner, inner + ring_thick], fill=brass)
        # Bottom ring
        draw.rectangle([inner, size - 1 - ring_thick, size - 1 - inner, size - 1], fill=brass)
        # Left ring
        draw.rectangle([inner, inner, inner + ring_thick, size - 1 - inner], fill=brass)
        # Right ring
        draw.rectangle([size - 1 - ring_thick, inner, size - 1, size - 1 - inner], fill=brass)
    else:
        # Standard solid gold circle with a transparent center "ring" area
        # Fill the outer area
        draw.rectangle([0, 0, size-1, size-1], fill=brass)
        # Transparent center "ring" - leave as is (already transparent)
        # Add a thinner gold ring inside
        inset = size // 8
        draw.rectangle([inset, inset, size-inset-1, size-inset-1], fill=brass)
    
    out_path = os.path.join(BASE, filename)
    img.save(out_path)
    return out_path

# Create favicon-32.png (standard, non-maskable)
make_gold_logo(32, "favicon-32.png")
print("Created favicon-32.png")

# Create favicon.ico (Windows icon - include 16x16 and 32x32)
# Create 16x16
img16 = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
draw16 = ImageDraw.Draw(img16)
draw16.rectangle([0, 0, 15, 15], fill=(209, 169, 97, 255))
# Inner cutout for ring effect
draw16.rectangle([3, 3, 12, 12], fill=(0, 0, 0, 0))
img16.save(os.path.join(BASE, "favicon.ico"))
print("Created favicon.ico (16x16 included)")

# Also add 32x32 by saving the favicon-32.png as part of ICO
# PIL ICO save: let's create a multi-size ICO
ico_img = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
draw_ico = ImageDraw.Draw(ico_img)
draw_ico.rectangle([0, 0, 31, 31], fill=(209, 169, 97, 255))
draw_ico.rectangle([4, 4, 27, 27], fill=(0, 0, 0, 0))
ico_img.save(os.path.join(BASE, "favicon.ico"), formats=[None], sizes=[(16,16), (32,32)])
print("Created favicon.ico (multi-size: 16x16, 32x32)")

# Create PWA icons (standard, non-maskable)
for size, fname in [(192, "icons/icon-192.png"), (512, "icons/icon-512.png")]:
    make_gold_logo(size, fname)
    print(f"Created {fname}")

# Create maskable PWA icons
for size, fname in [(192, "icons/icon-192-maskable.png"), (512, "icons/icon-512-maskable.png")]:
    make_gold_logo(size, fname, maskable=True)
    print(f"Created {fname}")

# Create apple-touch-icon
make_gold_logo(180, "icons/apple-touch-icon.png", maskable=False)
print("Created icons/apple-touch-icon.png")

print("\nAll icons created successfully!")