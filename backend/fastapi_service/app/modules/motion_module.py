"""Studio Motion Engine module: keyframe easing & physics validation synchronized with frontend."""
from __future__ import annotations

import math

SUPPORTED_INTERPOLATIONS = (
    "linear",
    "easeIn",
    "easeOut",
    "easeInOut",
    "bounce",
    "elastic",
    "bezier",
    "hold",
)

SUPPORTED_RESOLUTIONS = ("360p", "480p", "720p", "1080p", "1440p", "4K", "Square", "Story")


def evaluate_easing(progress: float, interpolation: str = "linear") -> float:
    t = max(0.0, min(1.0, float(progress)))
    if interpolation == "linear":
        return t
    if interpolation == "easeIn":
        return t * t
    if interpolation == "easeOut":
        return 1.0 - (1.0 - t) ** 2
    if interpolation == "easeInOut":
        return 2.0 * t * t if t < 0.5 else 1.0 - ((-2.0 * t + 2.0) ** 2) / 2.0
    if interpolation == "bounce":
        n1, d1 = 7.5625, 2.75
        if t < 1.0 / d1:
            return n1 * t * t
        if t < 2.0 / d1:
            t -= 1.5 / d1
            return n1 * t * t + 0.75
        if t < 2.5 / d1:
            t -= 2.25 / d1
            return n1 * t * t + 0.9375
        t -= 2.625 / d1
        return n1 * t * t + 0.984375
    if interpolation == "elastic":
        if t == 0.0:
            return 0.0
        if t == 1.0:
            return 1.0
        c4 = (2.0 * math.pi) / 3.0
        return (2.0 ** (-10.0 * t)) * math.sin((t * 10.0 - 0.75) * c4) + 1.0
    if interpolation == "hold":
        return 1.0 if t >= 1.0 else 0.0
    return t


def validate_motion_spec(resolution: str, fps: int | float) -> dict[str, object]:
    res_ok = resolution in SUPPORTED_RESOLUTIONS
    fps_val = float(fps)
    fps_ok = 24.0 <= fps_val <= 120.0
    return {
        "valid": res_ok and fps_ok,
        "resolution": resolution,
        "resolution_valid": res_ok,
        "fps": fps_val,
        "fps_valid": fps_ok,
    }
