#!/usr/bin/env python3
"""Generate placeholder ClearBrowse icons (16/32/48/128 PNG) with stdlib only.

Design: deep-teal rounded square, white shield outline effect via a shield
silhouette, and a white check. Intentionally simple — replace with real
branding later. Supersampling: render at 4x then box-downsample for smooth edges.
"""
import struct
import zlib
from pathlib import Path

BG = (11, 110, 79, 255)        # #0b6e4f
WHITE = (255, 255, 255, 255)
TRANSPARENT = (0, 0, 0, 0)

SS = 4  # supersampling factor


def inside_rounded_rect(x, y, s, r):
    if x < r and y < r:
        cx, cy = r, r
    elif x > s - r and y < r:
        cx, cy = s - r, r
    elif x < r and y > s - r:
        cx, cy = r, s - r
    elif x > s - r and y > s - r:
        cx, cy = s - r, s - r
    else:
        return 0 <= x <= s and 0 <= y <= s
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def inside_shield(x, y, s):
    """Shield: flat top, sides curve to a bottom point. Coordinates normalized."""
    u, v = x / s, y / s
    if not (0.15 <= u <= 0.85 and 0.12 <= v <= 0.88):
        return False
    if v <= 0.55:
        return True
    # taper to bottom point
    half = 0.35 * (1 - (v - 0.55) / 0.33)
    return abs(u - 0.5) <= half


def on_check(x, y, s):
    """Check mark as two thick segments, normalized coords."""
    u, v = x / s, y / s
    def seg(px, py, qx, qy, t=0.075):
        dx, dy = qx - px, qy - py
        L2 = dx * dx + dy * dy
        tproj = max(0.0, min(1.0, ((u - px) * dx + (v - py) * dy) / L2))
        cx, cy = px + tproj * dx, py + tproj * dy
        return (u - cx) ** 2 + (v - cy) ** 2 <= t * t
    return seg(0.30, 0.50, 0.44, 0.64) or seg(0.44, 0.64, 0.72, 0.34)


def pixel(x, y, s):
    r = 0.22 * s
    if not inside_rounded_rect(x, y, s, r):
        return TRANSPARENT
    if on_check(x, y, s) and inside_shield(x, y, s):
        return BG
    if inside_shield(x, y, s):
        return WHITE
    return BG


def render(size):
    big = size * SS
    rows = []
    for by in range(size):
        row = bytearray()
        for bx in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    px, py, pz, pa = pixel(bx * SS + sx, by * SS + sy, big)
                    r += px; g += py; b += pz; a += pa
            n = SS * SS
            row += bytes([r // n, g // n, b // n, a // n])
        rows.append(b"\x00" + bytes(row))
    return b"".join(rows)


def chunk(kind, data):
    c = struct.pack(">I", len(data)) + kind + data
    return c + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def write_png(path, size):
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(render(size))) + chunk(b"IEND", b"")
    Path(path).write_bytes(png)
    print(f"wrote {path} ({size}x{size}, {len(png)} bytes)")


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for size in (16, 32, 48, 128):
        write_png(out / f"icon{size}.png", size)
