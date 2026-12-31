#!/usr/bin/env python3
"""
Generate 256x256 progressive JPEG minimap thumbnails for all 24 illustrated worlds:
- 14 tiled worlds (column-major tile grids)
- 10 gradient+sprite worlds (composited directly from scene JS definitions)

Run from ARTWORLD_client/:
    python3 scripts/generateMinimapThumbnails.py
"""

from __future__ import annotations

import argparse
import json
import math
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPT_PATH = Path(__file__).resolve()
ASSETS_DIR = ROOT_DIR / "public" / "assets"
PUBLIC_DIR = ROOT_DIR / "public"
SCENES_DIR = ROOT_DIR / "src" / "routes" / "game" / "scenes"
CONSTANTS_PATH = ROOT_DIR / "src" / "constants.js"
OUTPUT_DIR = ASSETS_DIR / "minimaps"
MANIFEST_PATH = ROOT_DIR / "src" / "routes" / "game" / "minimapManifest.json"

TILE_THUMB_SIZE = 96
GRADIENT_CANVAS_SIZE = 550
FINAL_SIZE = 256


def _import_pil():
    try:
        from PIL import Image, ImageDraw
    except ImportError as exc:
        raise RuntimeError(
            "Pillow (PIL) is required to build missing/stale minimap thumbnails. "
            "Install it with: python3 -m pip install Pillow"
        ) from exc
    return Image, ImageDraw


@dataclass
class SpritePlacement:
    key: str
    x: float
    y: float
    scale_x: float = 1.0
    scale_y: float = 1.0
    rotation: float = 0.0
    flip_x: bool = False
    flip_y: bool = False
    alpha: float = 1.0
    depth: float = 0.0
    origin_x: float = 0.5
    origin_y: float = 0.5
    tint: Optional[int] = None
    display_width: Optional[float] = None
    order: int = 0
    is_portal: bool = False


@dataclass
class CurvePath:
    points: List[Tuple[float, float]] = field(default_factory=list)
    color: int = 0x000000
    line_width: float = 10.0
    alpha: float = 1.0
    depth: float = 0.0
    order: int = 0


def strip_js_comments(source: str) -> str:
    """Strip // and /* */ comments while preserving string/template literals."""
    result: List[str] = []
    i = 0
    n = len(source)
    while i < n:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < n else ""
        if ch in ("'", '"', "`"):
            quote = ch
            result.append(ch)
            i += 1
            while i < n:
                c = source[i]
                result.append(c)
                if c == "\\" and i + 1 < n:
                    result.append(source[i + 1])
                    i += 2
                    continue
                i += 1
                if c == quote:
                    break
        elif ch == "/" and nxt == "/":
            i += 2
            while i < n and source[i] != "\n":
                i += 1
        elif ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (source[i] == "*" and source[i + 1] == "/"):
                i += 1
            i += 2
        else:
            result.append(ch)
            i += 1
    return "".join(result)


def extract_method_body(source: str, method_name: str) -> str:
    """Extract the body of a class method (matching braces)."""
    match = re.search(rf"\b{re.escape(method_name)}\s*\([^)]*\)\s*\{{", source)
    if not match:
        return ""
    start = match.end()
    depth = 1
    i = start
    n = len(source)
    while i < n and depth > 0:
        if source[i] == "{":
            depth += 1
        elif source[i] == "}":
            depth -= 1
        i += 1
    return source[start : i - 1]


def parse_hex_color(value: str) -> int:
    value = value.strip().strip("'\"")
    if value.lower().startswith("0x"):
        return int(value, 16)
    if value.startswith("#"):
        return int(value[1:], 16)
    return int(value, 0)


def hex_to_rgb(color: int) -> Tuple[int, int, int]:
    return ((color >> 16) & 0xFF, (color >> 8) & 0xFF, color & 0xFF)


def resolve_asset_path(raw_path: str) -> Path:
    rel = raw_path.strip()
    if rel.startswith("./"):
        rel = rel[2:]
    elif rel.startswith("/"):
        rel = rel[1:]
    return PUBLIC_DIR / rel


def parse_scene_info_from_constants(scene_name: str) -> Dict:
    """Extract sizeX, sizeY, and optional FireWorld portal/assets from constants.js."""
    text = strip_js_comments(CONSTANTS_PATH.read_text(encoding="utf-8"))
    marker = re.search(rf"scene\s*:\s*['\"]{re.escape(scene_name)}['\"]", text)
    if not marker:
        return {"sizeX": 5500, "sizeY": 5500}

    # Walk backwards to find opening brace of this scene entry
    open_idx = text.rfind("{", 0, marker.start())
    depth = 0
    end_idx = open_idx
    for i in range(open_idx, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                end_idx = i + 1
                break
    block = text[open_idx:end_idx]

    info: Dict = {}
    mx = re.search(r"sizeX\s*:\s*(\d+)", block)
    my = re.search(r"sizeY\s*:\s*(\d+)", block)
    info["sizeX"] = int(mx.group(1)) if mx else 5500
    info["sizeY"] = int(my.group(1)) if my else 5500

    portal_key = re.search(r"artworldPortal\s*:\s*\{", block)
    if portal_key:
        p_open = portal_key.end() - 1
        p_depth = 0
        p_end = p_open
        for i in range(p_open, len(block)):
            if block[i] == "{":
                p_depth += 1
            elif block[i] == "}":
                p_depth -= 1
                if p_depth == 0:
                    p_end = i + 1
                    break
        pb = block[p_open:p_end]
        path_m = re.search(r"path\s*:\s*['\"]([^'\"]+)['\"]", pb)
        pos_m = re.search(r"position\s*:\s*\{\s*x\s*:\s*(-?[\d.]+)\s*,\s*y\s*:\s*(-?[\d.]+)\s*\}", pb)
        if path_m:
            info["portal_path"] = path_m.group(1)
        if pos_m:
            info["portal_pos"] = (float(pos_m.group(1)), float(pos_m.group(2)))

    bg_m = re.search(r"background_assets\s*:\s*\{([^}]*)\}", block, re.S)
    if bg_m:
        assets: Dict[str, str] = {}
        for k, v in re.findall(r"(\w+)\s*:\s*['\"]([^'\"]+)['\"]", bg_m.group(1)):
            assets[k] = v
        info["background_assets"] = assets

    return info


def parse_preload_assets(preload_body: str, scene_name: str, scene_info: Dict) -> Dict[str, Path]:
    assets: Dict[str, Path] = {}

    folder_m = re.search(r"folderPath\s*=\s*['\"]([^'\"]+)['\"]", preload_body)
    folder_path = folder_m.group(1) if folder_m else ""

    for m in re.finditer(
        r"this\.load\.image\(\s*(['\"`])([^'\"`]+)\1\s*,\s*(['\"`])([^'\"`]+)\3\s*\)",
        preload_body,
    ):
        key = m.group(2)
        raw = m.group(4).replace("${folderPath}", folder_path)
        if "${this.scene.key}" in key:
            key = key.replace("${this.scene.key}", scene_name)
        assets[key] = resolve_asset_path(raw)

    # FireWorld loads assets dynamically from SCENE_INFO
    if "background_assets" in scene_info:
        for key, raw in scene_info["background_assets"].items():
            assets[key] = resolve_asset_path(raw)
    if "portal_path" in scene_info:
        assets[f"artworldPortal_{scene_name}"] = resolve_asset_path(scene_info["portal_path"])

    return assets


def parse_gradient(create_body: str) -> Tuple[int, int]:
    m = re.search(
        r"Background\.gradientStretchedToFitWorld\(\s*\{(.*?)\}\s*\)",
        create_body,
        re.S,
    )
    if not m:
        raise ValueError("Could not find Background.gradientStretchedToFitWorld config")
    cfg = m.group(1)
    c1_m = re.search(r"gradientColor1\s*:\s*(0x[0-9a-fA-F]+|\d+)", cfg)
    c2_m = re.search(r"gradientColor2\s*:\s*(0x[0-9a-fA-F]+|\d+)", cfg)
    if not c1_m or not c2_m:
        raise ValueError("Missing gradientColor1/gradientColor2")
    return parse_hex_color(c1_m.group(1)), parse_hex_color(c2_m.group(1))


def parse_background_rectangle(create_body: str, world_w: float, world_h: float) -> Optional[Dict]:
    """Parse optional Background.rectangle (e.g. UnderwaterWorld sky band)."""
    m = re.search(r"Background\.rectangle\(\s*\{(.*?)\}\s*\)", create_body, re.S)
    if not m:
        return None
    cfg = m.group(1)
    g1 = parse_hex_color(re.search(r"gradient1\s*:\s*(0x[0-9a-fA-F]+|\d+)", cfg).group(1))
    g3 = parse_hex_color(re.search(r"gradient3\s*:\s*(0x[0-9a-fA-F]+|\d+)", cfg).group(1))
    alpha_m = re.search(r"alpha\s*:\s*([\d.]+)", cfg)
    alpha = float(alpha_m.group(1)) if alpha_m else 1.0
    name_m = re.search(r"name\s*:\s*['\"]([^'\"]+)['\"]", cfg)
    name = name_m.group(1) if name_m else None

    def eval_simple_expr(expr: str) -> float:
        expr = expr.strip()
        expr = expr.replace("this.worldSize.x", str(world_w))
        expr = expr.replace("this.worldSize.y", str(world_h))
        if not re.fullmatch(r"[\d.\s+\-*/()]+", expr):
            raise ValueError(f"Unsupported expression in Background.rectangle: {expr}")
        return float(eval(expr, {"__builtins__": {}}, {}))

    pos_x = eval_simple_expr(re.search(r"posX\s*:\s*([^,\n]+)", cfg).group(1))
    pos_y = eval_simple_expr(re.search(r"posY\s*:\s*([^,\n]+)", cfg).group(1))
    width = eval_simple_expr(re.search(r"width\s*:\s*([^,\n]+)", cfg).group(1))
    height = eval_simple_expr(re.search(r"height\s*:\s*([^,\n]+)", cfg).group(1))

    if name:
        dw_m = re.search(rf"this\.{re.escape(name)}\.displayWidth\s*=\s*([^;\n]+);", create_body)
        dh_m = re.search(rf"this\.{re.escape(name)}\.displayHeight\s*=\s*([^;\n]+);", create_body)
        if dw_m:
            width = eval_simple_expr(dw_m.group(1))
        if dh_m:
            height = eval_simple_expr(dh_m.group(1))

    return {
        "top_color": g1,
        "bottom_color": g3,
        "alpha": alpha,
        "pos_x": pos_x,
        "pos_y": pos_y,
        "width": width,
        "height": height,
    }


def apply_chained_modifiers(sprite: SpritePlacement, chain: str) -> None:
    """Apply Phaser chained setter calls like .setScale(1.5).setFlipX(true)."""
    for m in re.finditer(r"\.(setScale|setFlipX|setFlipY|setRotation|setAngle|setAlpha|setDepth|setOrigin|setTint)\(([^)]*)\)", chain):
        method = m.group(1)
        args = [a.strip() for a in m.group(2).split(",") if a.strip()]
        if method == "setScale" and args:
            sx = float(args[0])
            sy = float(args[1]) if len(args) > 1 else sx
            sprite.scale_x = sx
            sprite.scale_y = sy
        elif method == "setFlipX" and args:
            sprite.flip_x = args[0].lower() == "true"
        elif method == "setFlipY" and args:
            sprite.flip_y = args[0].lower() == "true"
        elif method == "setRotation" and args:
            sprite.rotation = float(args[0])
        elif method == "setAngle" and args:
            sprite.rotation = math.radians(float(args[0]))
        elif method == "setAlpha" and args:
            sprite.alpha = float(args[0])
        elif method == "setDepth" and args:
            sprite.depth = float(args[0])
        elif method == "setOrigin" and args:
            ox = float(args[0])
            oy = float(args[1]) if len(args) > 1 else ox
            sprite.origin_x = ox
            sprite.origin_y = oy
        elif method == "setTint" and args:
            sprite.tint = parse_hex_color(args[0])


def parse_make_world_elements(
    body: str,
    world_w: float,
    world_h: float,
    start_order: int = 0,
) -> Tuple[List[SpritePlacement], List[CurvePath], int]:
    sprites: List[SpritePlacement] = []
    curves: List[CurvePath] = []
    order = start_order

    # 1. PlaceElement.image({ ... })
    for m in re.finditer(r"PlaceElement\.image\(\s*\{(.*?)\}\s*\)", body, re.S):
        cfg = m.group(1)
        x_m = re.search(r"\bx\s*:\s*(-?[\d.]+)", cfg)
        y_m = re.search(r"\by\s*:\s*(-?[\d.]+)", cfg)
        file_m = re.search(r"\b(?:file|asset)\s*:\s*['\"]([^'\"]+)['\"]", cfg)
        if not (x_m and y_m and file_m):
            continue
        sp = SpritePlacement(
            key=file_m.group(1),
            x=float(x_m.group(1)),
            y=float(y_m.group(1)),
            order=order,
        )
        order += 1

        scale_m = re.search(r"\bscale\s*:\s*(-?[\d.]+)", cfg)
        if scale_m:
            s = float(scale_m.group(1))
            sp.scale_x = s
            sp.scale_y = s
        rot_m = re.search(r"\brotation\s*:\s*(-?[\d.]+)", cfg)
        if rot_m:
            sp.rotation = float(rot_m.group(1))
        ang_m = re.search(r"\bangle\s*:\s*(-?[\d.]+)", cfg)
        if ang_m:
            sp.rotation = math.radians(float(ang_m.group(1)))
        alpha_m = re.search(r"\balpha\s*:\s*(-?[\d.]+)", cfg)
        if alpha_m:
            sp.alpha = float(alpha_m.group(1))
        tint_m = re.search(r"\btint\s*:\s*(0x[0-9a-fA-F]+|\d+)", cfg)
        if tint_m:
            sp.tint = parse_hex_color(tint_m.group(1))
        flipx_m = re.search(r"\bflipX\s*:\s*(true|false)", cfg)
        if flipx_m:
            sp.flip_x = flipx_m.group(1) == "true"
        flipy_m = re.search(r"\bflipY\s*:\s*(true|false)", cfg)
        if flipy_m:
            sp.flip_y = flipy_m.group(1) == "true"
        depth_m = re.search(r"\bdepth\s*:\s*(-?[\d.]+)", cfg)
        if depth_m:
            sp.depth = float(depth_m.group(1))
        sprites.append(sp)

    # 2. this.<var> = this.add.image(artworldToPhaser2DX(..., x), artworldToPhaser2DY(..., y), 'key')
    var_to_sprite: Dict[str, SpritePlacement] = {}
    add_pattern = re.compile(
        r"this\.(\w+)\s*=\s*this\.add\.image\s*\(\s*"
        r"(?:CoordinatesTranslator\.)?artworldToPhaser2DX\([^,]+,\s*(-?[\d.]+)\s*\)\s*,\s*"
        r"(?:CoordinatesTranslator\.)?artworldToPhaser2DY\([^,]+,\s*(-?[\d.]+)\s*\)\s*,\s*"
        r"['\"]([^'\"]+)['\"]\s*\)"
        r"((?:\s*\.\w+\([^)]*\))*)",
        re.S,
    )
    for m in add_pattern.finditer(body):
        var_name = m.group(1)
        x = float(m.group(2))
        y = float(m.group(3))
        key = m.group(4)
        chain = m.group(5) or ""
        sp = SpritePlacement(key=key, x=x, y=y, order=order)
        order += 1
        apply_chained_modifiers(sp, chain)
        sprites.append(sp)
        var_to_sprite[var_name] = sp

    # Apply subsequent property / setter statements on tracked vars
    for var_name, sp in var_to_sprite.items():
        for m in re.finditer(
            rf"this\.{re.escape(var_name)}\.(setScale|setFlipX|setFlipY|setRotation|setAngle|setAlpha|setDepth|setOrigin|setTint)\(([^)]*)\)",
            body,
        ):
            apply_chained_modifiers(sp, f".{m.group(1)}({m.group(2)})")

        for prop, attr in (
            ("rotation", "rotation"),
            ("angle", "rotation"),
            ("alpha", "alpha"),
            ("depth", "depth"),
            ("flipX", "flip_x"),
            ("flipY", "flip_y"),
            ("tint", "tint"),
        ):
            for m in re.finditer(rf"this\.{re.escape(var_name)}\.{prop}\s*=\s*([^;\n]+);", body):
                val = m.group(1).strip()
                if attr in ("flip_x", "flip_y"):
                    setattr(sp, attr, val.lower() == "true")
                elif attr == "tint":
                    setattr(sp, attr, parse_hex_color(val))
                elif prop == "angle":
                    setattr(sp, attr, math.radians(float(val)))
                else:
                    setattr(sp, attr, float(val))

    # 3. Spline curve paths (used by RobotWorld)
    curve_points: Dict[str, List[Tuple[float, float]]] = {}
    for m in re.finditer(r"this\.(\w+)\s*=\s*\[(.*?)\];", body, re.S):
        cname = m.group(1)
        pts_block = m.group(2)
        pts: List[Tuple[float, float]] = []
        for pm in re.finditer(
            r"artworldToPhaser2DX\([^,]+,\s*(-?[\d.]+)\s*\)\s*,\s*"
            r"(?:CoordinatesTranslator\.)?artworldToPhaser2DY\([^,]+,\s*(-?[\d.]+)\s*\)",
            pts_block,
            re.S,
        ):
            pts.append((float(pm.group(1)), float(pm.group(2))))
        if pts:
            curve_points[cname] = pts

    for m in re.finditer(r"this\.createCurveWithHandles\(\s*\{(.*?)\}\s*\)", body, re.S):
        cfg = m.group(1)
        pts_ref = re.search(r"points\s*:\s*this\.(\w+)", cfg)
        if not pts_ref or pts_ref.group(1) not in curve_points:
            continue
        color_m = re.search(r"color1\s*:\s*['\"]?(0x[0-9a-fA-F]+|\d+)['\"]?", cfg)
        width_m = re.search(r"lineWidth\s*:\s*(-?[\d.]+)", cfg)
        alpha_m = re.search(r"lineAlpha\s*:\s*(-?[\d.]+)", cfg)
        curves.append(
            CurvePath(
                points=curve_points[pts_ref.group(1)],
                color=parse_hex_color(color_m.group(1)) if color_m else 0x000000,
                line_width=float(width_m.group(1)) if width_m else 10.0,
                alpha=float(alpha_m.group(1)) if alpha_m else 1.0,
                depth=0.0,
                order=order,
            )
        )
        order += 1

    return sprites, curves, order


def parse_portal(
    body: str,
    scene_name: str,
    scene_info: Dict,
    order: int,
) -> Tuple[Optional[SpritePlacement], int]:
    """Parse return portal from generateLocations()."""
    pos_m = re.search(
        r"new\s+Phaser\.Math\.Vector2\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)",
        body,
    )
    if pos_m:
        px, py = float(pos_m.group(1)), float(pos_m.group(2))
    elif "portal_pos" in scene_info:
        px, py = scene_info["portal_pos"]
    else:
        return None, order

    gen_m = re.search(
        r"this\.(\w+)\s*=\s*new\s+GenerateLocation\(\s*\{(.*?)\}\s*\)",
        body,
        re.S,
    )
    if not gen_m:
        return None, order
    var_name = gen_m.group(1)
    cfg = gen_m.group(2)

    img_m = re.search(r"locationImage\s*:\s*(['\"`])([^'\"`]+)\1", cfg)
    if not img_m:
        return None, order
    key = img_m.group(2).replace("${this.scene.key}", scene_name)

    size_m = re.search(r"\bsize\s*:\s*(-?[\d.]+)", cfg)
    base_size = float(size_m.group(1)) if size_m else 200.0

    container_scale = 1.0
    sc_m = re.search(rf"this\.{re.escape(var_name)}\.setScale\(\s*(-?[\d.]+)\s*\)", body)
    if sc_m:
        container_scale = float(sc_m.group(1))

    rotation = 0.0
    rot_m = re.search(rf"this\.{re.escape(var_name)}\.rotation\s*=\s*(-?[\d.]+)", body)
    if rot_m:
        rotation = float(rot_m.group(1))
    srot_m = re.search(rf"this\.{re.escape(var_name)}\.setRotation\(\s*(-?[\d.]+)\s*\)", body)
    if srot_m:
        rotation = float(srot_m.group(1))

    portal = SpritePlacement(
        key=key,
        x=px,
        y=py,
        display_width=base_size * container_scale,
        rotation=rotation,
        depth=0.0,
        order=order,
        is_portal=True,
    )
    return portal, order + 1


def make_vertical_gradient(
    width: int,
    height: int,
    top_color: int,
    bottom_color: int,
    alpha: float = 1.0,
) -> Any:
    Image, _ = _import_pil()
    tr, tg, tb = hex_to_rgb(top_color)
    br, bg, bb = hex_to_rgb(bottom_color)
    a = int(round(max(0.0, min(1.0, alpha)) * 255))

    strip = Image.new("RGBA", (1, height))
    pixels = strip.load()
    denom = max(1, height - 1)
    for y in range(height):
        t = y / denom
        r = int(round(tr + (br - tr) * t))
        g = int(round(tg + (bg - tg) * t))
        b = int(round(tb + (bb - tb) * t))
        pixels[0, y] = (r, g, b, a)
    return strip.resize((width, height), Image.Resampling.NEAREST)


def apply_tint(img: Any, tint_color: int) -> Any:
    Image, _ = _import_pil()
    tr, tg, tb = hex_to_rgb(tint_color)
    r, g, b, a = img.split()
    r = r.point(lambda p: (p * tr) // 255)
    g = g.point(lambda p: (p * tg) // 255)
    b = b.point(lambda p: (p * tb) // 255)
    return Image.merge("RGBA", (r, g, b, a))


def apply_alpha(img: Any, alpha: float) -> Any:
    Image, _ = _import_pil()
    r, g, b, a = img.split()
    a = a.point(lambda p: int(round(p * alpha)))
    return Image.merge("RGBA", (r, g, b, a))


def composite_sprite(
    canvas: Any,
    sprite_path: Path,
    sp: SpritePlacement,
    world_w: float,
    world_h: float,
    scale_factor: float,
) -> None:
    Image, _ = _import_pil()
    if not sprite_path.exists():
        raise FileNotFoundError(f"Missing sprite asset: {sprite_path} (key={sp.key})")

    with Image.open(sprite_path) as raw:
        img = raw.convert("RGBA")

    w, h = img.size
    if sp.display_width is not None:
        sx = sy = sp.display_width / w
    else:
        sx, sy = sp.scale_x, sp.scale_y

    if sp.flip_x:
        img = img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if sp.flip_y:
        img = img.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    if sp.tint is not None:
        img = apply_tint(img, sp.tint)
    if sp.alpha < 1.0:
        img = apply_alpha(img, max(0.0, sp.alpha))

    scaled_w = max(1, int(round(w * sx * scale_factor)))
    scaled_h = max(1, int(round(h * sy * scale_factor)))
    img = img.resize((scaled_w, scaled_h), Image.Resampling.LANCZOS)

    # Artworld -> Phaser 2D -> canvas pixels
    cx = (sp.x + world_w / 2.0) * scale_factor
    cy = (world_h / 2.0 - sp.y) * scale_factor

    dx = (0.5 - sp.origin_x) * scaled_w
    dy = (0.5 - sp.origin_y) * scaled_h

    if sp.rotation != 0.0:
        # Phaser rotation is clockwise in radians; PIL rotate is CCW in degrees
        cos_r = math.cos(sp.rotation)
        sin_r = math.sin(sp.rotation)
        rdx = dx * cos_r - dy * sin_r
        rdy = dx * sin_r + dy * cos_r
        img = img.rotate(
            -math.degrees(sp.rotation),
            resample=Image.Resampling.BICUBIC,
            expand=True,
        )
        cx += rdx
        cy += rdy
    else:
        cx += dx
        cy += dy

    left = int(round(cx - img.width / 2.0))
    top = int(round(cy - img.height / 2.0))

    # Clip to canvas bounds for clean alpha compositing
    cw, ch = canvas.size
    if left >= cw or top >= ch or left + img.width <= 0 or top + img.height <= 0:
        return

    src_left = max(0, -left)
    src_top = max(0, -top)
    src_right = min(img.width, cw - left)
    src_bottom = min(img.height, ch - top)
    dest_left = max(0, left)
    dest_top = max(0, top)

    cropped = img.crop((src_left, src_top, src_right, src_bottom))
    canvas.alpha_composite(cropped, dest=(dest_left, dest_top))


def composite_curve(
    canvas: Any,
    curve: CurvePath,
    world_w: float,
    world_h: float,
    scale_factor: float,
) -> None:
    if len(curve.points) < 2:
        return
    Image, ImageDraw = _import_pil()
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    r, g, b = hex_to_rgb(curve.color)
    a = int(round(max(0.0, min(1.0, curve.alpha)) * 255))
    pts = [
        ((x + world_w / 2.0) * scale_factor, (world_h / 2.0 - y) * scale_factor)
        for x, y in curve.points
    ]
    width = max(1, int(round(curve.line_width * scale_factor)))
    draw.line(pts, fill=(r, g, b, a), width=width, joint="curve")
    canvas.alpha_composite(overlay)


def composite_gradient_world(scene_name: str) -> Tuple[Path, Dict]:
    scene_path = SCENES_DIR / f"{scene_name}.js"
    raw_source = scene_path.read_text(encoding="utf-8")
    source = strip_js_comments(raw_source)

    scene_info = parse_scene_info_from_constants(scene_name)
    world_w = float(scene_info["sizeX"])
    world_h = float(scene_info["sizeY"])
    scale_factor = GRADIENT_CANVAS_SIZE / max(world_w, world_h)
    canvas_w = int(round(world_w * scale_factor))
    canvas_h = int(round(world_h * scale_factor))

    preload_body = extract_method_body(source, "preload")
    create_body = extract_method_body(source, "create")
    elements_body = extract_method_body(source, "makeWorldElements")
    locations_body = extract_method_body(source, "generateLocations")

    assets = parse_preload_assets(preload_body, scene_name, scene_info)
    color1, color2 = parse_gradient(create_body)

    canvas = make_vertical_gradient(canvas_w, canvas_h, color1, color2, alpha=1.0)

    # Optional Background.rectangle (e.g. UnderwaterWorld sky band)
    bg_rect = parse_background_rectangle(create_body, world_w, world_h)
    if bg_rect:
        rw = max(1, int(round(bg_rect["width"] * scale_factor)))
        rh = max(1, int(round(bg_rect["height"] * scale_factor)))
        rect_img = make_vertical_gradient(
            rw,
            rh,
            bg_rect["top_color"],
            bg_rect["bottom_color"],
            alpha=bg_rect["alpha"],
        )
        left = int(round((bg_rect["pos_x"] - bg_rect["width"] / 2.0) * scale_factor))
        top = int(round((bg_rect["pos_y"] - bg_rect["height"] / 2.0) * scale_factor))
        src_left = max(0, -left)
        src_top = max(0, -top)
        src_right = min(rect_img.width, canvas_w - left)
        src_bottom = min(rect_img.height, canvas_h - top)
        if src_right > src_left and src_bottom > src_top:
            canvas.alpha_composite(
                rect_img.crop((src_left, src_top, src_right, src_bottom)),
                dest=(max(0, left), max(0, top)),
            )

    # Respect create() call order between generateLocations and makeWorldElements
    loc_call = create_body.find("this.generateLocations()")
    elem_call = create_body.find("this.makeWorldElements()")
    portal_first = loc_call != -1 and (elem_call == -1 or loc_call < elem_call)

    order = 0
    portal: Optional[SpritePlacement] = None
    sprites: List[SpritePlacement] = []
    curves: List[CurvePath] = []

    if portal_first:
        portal, order = parse_portal(locations_body, scene_name, scene_info, order)
        sprites, curves, order = parse_make_world_elements(elements_body, world_w, world_h, order)
    else:
        sprites, curves, order = parse_make_world_elements(elements_body, world_w, world_h, order)
        portal, order = parse_portal(locations_body, scene_name, scene_info, order)

    drawables: List[Tuple[float, int, str, object]] = []
    for sp in sprites:
        drawables.append((sp.depth, sp.order, "sprite", sp))
    for cv in curves:
        drawables.append((cv.depth, cv.order, "curve", cv))
    if portal is not None:
        drawables.append((portal.depth, portal.order, "sprite", portal))

    drawables.sort(key=lambda item: (item[0], item[1]))

    for _, _, kind, obj in drawables:
        if kind == "sprite":
            sp = obj  # type: ignore[assignment]
            if sp.key not in assets:
                raise KeyError(f"{scene_name}: sprite key '{sp.key}' not found in preload assets")
            composite_sprite(canvas, assets[sp.key], sp, world_w, world_h, scale_factor)
        elif kind == "curve":
            composite_curve(canvas, obj, world_w, world_h, scale_factor)  # type: ignore[arg-type]

    final_img = canvas.convert("RGB").resize((FINAL_SIZE, FINAL_SIZE), _import_pil()[0].Resampling.LANCZOS)
    output_path = OUTPUT_DIR / f"{scene_name}.jpg"
    final_img.save(output_path, format="JPEG", quality=80, optimize=True, progressive=True)

    stats = {
        "sprites": len(sprites),
        "curves": len(curves),
        "has_portal": portal is not None,
        "has_bg_rect": bg_rect is not None,
    }
    return output_path, stats


def stitch_world(scene_name: str, folder: str, grid: int) -> Path:
    Image, _ = _import_pil()
    folder_path = ASSETS_DIR / folder
    canvas_size = grid * TILE_THUMB_SIZE
    stitched = Image.new("RGB", (canvas_size, canvas_size))

    idx = 0
    for col in range(grid):
        for row in range(grid):
            tile_path = folder_path / f"image_part_{idx}.jpeg"
            if not tile_path.exists():
                raise FileNotFoundError(f"Missing tile for {scene_name}: {tile_path}")
            with Image.open(tile_path) as tile:
                resized = tile.convert("RGB").resize(
                    (TILE_THUMB_SIZE, TILE_THUMB_SIZE),
                    Image.Resampling.LANCZOS,
                )
                stitched.paste(resized, (col * TILE_THUMB_SIZE, row * TILE_THUMB_SIZE))
            idx += 1

    final_img = stitched.resize((FINAL_SIZE, FINAL_SIZE), Image.Resampling.LANCZOS)
    output_path = OUTPUT_DIR / f"{scene_name}.jpg"
    final_img.save(output_path, format="JPEG", quality=80, optimize=True, progressive=True)
    return output_path


def discover_scene_names_from_constants() -> List[str]:
    """Extract all navigable scene keys declared in SCENE_INFO."""
    source = strip_js_comments(CONSTANTS_PATH.read_text(encoding="utf-8"))
    info_match = re.search(r"export\s+const\s+SCENE_INFO\s*=\s*\[", source)
    if not info_match:
        return []
    start = info_match.end() - 1
    depth = 0
    end = start
    for idx in range(start, len(source)):
        if source[idx] == "[":
            depth += 1
        elif source[idx] == "]":
            depth -= 1
            if depth == 0:
                end = idx + 1
                break
    block = source[start:end]
    seen = set()
    scenes: List[str] = []
    for match in re.finditer(r"\bscene\s*:\s*['\"]([^'\"]+)['\"]", block):
        name = match.group(1)
        if name not in seen:
            seen.add(name)
            scenes.append(name)
    return scenes


def discover_worlds() -> Tuple[List[Tuple[str, str, int, List[Path]]], List[Tuple[str, str, str, List[Path]]]]:
    """
    Auto-discover all tiled and gradient+sprite worlds from SCENE_INFO + scene JS files.
    Returns:
      - tiled_worlds: [(scene_name, folder_name, grid, input_paths)]
      - gradient_worlds: [(scene_name, hex_from, hex_to, input_paths)]
    """
    tiled_worlds: List[Tuple[str, str, int, List[Path]]] = []
    gradient_worlds: List[Tuple[str, str, str, List[Path]]] = []

    for scene_name in discover_scene_names_from_constants():
        scene_path = SCENES_DIR / f"{scene_name}.js"
        if not scene_path.exists():
            continue
        source = strip_js_comments(scene_path.read_text(encoding="utf-8"))
        preload_body = extract_method_body(source, "preload")
        create_body = extract_method_body(source, "create")

        if "image_part_" in preload_body:
            folder_m = re.search(r"folderPath\s*=\s*['\"`]([^'\"`]+)['\"`]", preload_body)
            if not folder_m:
                continue
            rel_folder = folder_m.group(1).lstrip("./").rstrip("/")
            if rel_folder.startswith("assets/"):
                rel_folder = rel_folder[len("assets/"):]
            folder_path = ASSETS_DIR / rel_folder
            tile_paths = sorted(folder_path.glob("image_part_*.jpeg"))
            if not tile_paths:
                continue
            grid = math.isqrt(len(tile_paths))
            if grid * grid != len(tile_paths):
                continue
            inputs = [SCRIPT_PATH, scene_path, *tile_paths]
            tiled_worlds.append((scene_name, rel_folder, grid, inputs))
        elif "gradientStretchedToFitWorld" in create_body:
            color1, color2 = parse_gradient(create_body)
            hex_from = f"#{color1:06x}"
            hex_to = f"#{color2:06x}"
            scene_info = parse_scene_info_from_constants(scene_name)
            assets = parse_preload_assets(preload_body, scene_name, scene_info)
            inputs = [SCRIPT_PATH, scene_path, CONSTANTS_PATH, *assets.values()]
            gradient_worlds.append((scene_name, hex_from, hex_to, inputs))

    return tiled_worlds, gradient_worlds


def needs_rebuild(output_path: Path, input_paths: List[Path], force: bool) -> bool:
    if force or not output_path.exists():
        return True
    out_mtime = output_path.stat().st_mtime
    for path in input_paths:
        if path.exists() and path.stat().st_mtime > out_mtime:
            return True
    return False


def write_manifest_if_changed(
    tiled_worlds: List[Tuple[str, str, int, List[Path]]],
    gradient_worlds: List[Tuple[str, str, str, List[Path]]],
) -> bool:
    thumbnails: Dict[str, str] = {}
    for scene_name, _, _, _ in tiled_worlds:
        thumbnails[scene_name] = f"/assets/minimaps/{scene_name}.jpg"
    for scene_name, _, _, _ in gradient_worlds:
        thumbnails[scene_name] = f"/assets/minimaps/{scene_name}.jpg"

    gradients: Dict[str, Dict[str, str]] = {
        scene_name: {"from": hex_from, "to": hex_to}
        for scene_name, hex_from, hex_to, _ in sorted(gradient_worlds, key=lambda x: x[0])
    }

    manifest = {
        "thumbnails": dict(sorted(thumbnails.items())),
        "gradients": gradients,
    }
    serialized = json.dumps(manifest, indent=2) + "\n"
    if MANIFEST_PATH.exists() and MANIFEST_PATH.read_text(encoding="utf-8") == serialized:
        return False
    MANIFEST_PATH.write_text(serialized, encoding="utf-8")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Build minimap thumbnails incrementally.")
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rebuild all thumbnails even if they are already up to date.",
    )
    args = parser.parse_args()

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    tiled_worlds, gradient_worlds = discover_worlds()

    built_count = 0
    total_count = len(tiled_worlds) + len(gradient_worlds)

    for scene_name, folder, grid, inputs in tiled_worlds:
        output_path = OUTPUT_DIR / f"{scene_name}.jpg"
        if not needs_rebuild(output_path, inputs, args.force):
            continue
        out = stitch_world(scene_name, folder, grid)
        size_kb = out.stat().st_size / 1024
        print(f"Generated {out.relative_to(ROOT_DIR)} ({size_kb:.1f} KB) [tiled {grid}x{grid}]")
        built_count += 1

    for scene_name, _, _, inputs in gradient_worlds:
        output_path = OUTPUT_DIR / f"{scene_name}.jpg"
        if not needs_rebuild(output_path, inputs, args.force):
            continue
        out, stats = composite_gradient_world(scene_name)
        size_kb = out.stat().st_size / 1024
        extras = []
        if stats["has_portal"]:
            extras.append("portal")
        if stats["curves"]:
            extras.append(f"{stats['curves']} curves")
        if stats["has_bg_rect"]:
            extras.append("sky rect")
        extra_str = f", {', '.join(extras)}" if extras else ""
        print(
            f"Generated {out.relative_to(ROOT_DIR)} ({size_kb:.1f} KB) "
            f"[composited {stats['sprites']} sprites{extra_str}]"
        )
        built_count += 1

    manifest_updated = write_manifest_if_changed(tiled_worlds, gradient_worlds)
    if manifest_updated:
        print(f"Updated {MANIFEST_PATH.relative_to(ROOT_DIR)}")

    if built_count == 0 and not manifest_updated:
        print(f"Minimaps up to date ({total_count} thumbnails).")


if __name__ == "__main__":
    main()
