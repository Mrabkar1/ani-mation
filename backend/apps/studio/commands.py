"""Validate model output against what the studio can apply, and convert to the UI's {type, payload} shape.
Anything the UI could not apply (unknown layer, missing fields) is dropped and counted, never passed through."""
import re

from .schemas import PRESETS, AgentCommand

HEX = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
MAX_FRAME = 100_000


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def hex_or(value, default=None):
    return value if isinstance(value, str) and HEX.match(value) else default


def _frame(v, default):
    return int(clamp(v if v is not None else default, 0, MAX_FRAME))


def _prop_value(prop: str, v: float) -> float:
    if prop == "opacity":
        return clamp(v, 0.0, 1.0)
    if prop in ("scaleX", "scaleY"):
        return clamp(v, -20.0, 20.0)
    if prop == "rotation":
        return clamp(v, -36000.0, 36000.0)
    return clamp(v, -100_000.0, 100_000.0)


def _text(v, limit, default=""):
    return (v or default).strip()[:limit]


def convert(cmd: AgentCommand, active_layer: str | None, known_layers: set[str], current_frame: int):
    """Returns {type, payload} or None when the command cannot be applied."""
    def layer():
        lid = cmd.layerId or active_layer
        if not lid:
            return None
        if lid in known_layers or lid == active_layer:
            return lid
        return None

    interp = cmd.interpolation or "easeInOut"
    t = cmd.type
    if t == "ADD_KEYFRAME":
        lid = layer()
        if not lid or cmd.property is None or cmd.value is None:
            return None
        return {"type": t, "payload": {"layerId": lid, "property": cmd.property, "frame": _frame(cmd.frame, current_frame),
                                       "value": _prop_value(cmd.property, cmd.value), "interpolation": interp}}
    if t == "MOVE_LAYER":
        lid = layer()
        if not lid or (not cmd.deltaX and not cmd.deltaY):
            return None
        return {"type": t, "payload": {"layerId": lid, "deltaX": clamp(cmd.deltaX or 0.0, -20000, 20000),
                                       "deltaY": clamp(cmd.deltaY or 0.0, -20000, 20000),
                                       "startFrame": _frame(cmd.startFrame, current_frame),
                                       "durationFrames": int(clamp(cmd.durationFrames or 24, 1, 5000)),
                                       "interpolation": interp}}
    if t == "SET_TRANSFORM":
        lid = layer()
        props = {p: _prop_value(p, getattr(cmd, p)) for p in ("x", "y", "rotation", "scaleX", "scaleY", "opacity")
                 if getattr(cmd, p) is not None}
        if not lid or not props:
            return None
        return {"type": t, "payload": {"layerId": lid, "frame": _frame(cmd.frame, current_frame),
                                       "interpolation": interp, **props}}
    if t == "CREATE_LAYER":
        kind = cmd.layerType or ("text" if cmd.text else "shape")
        if kind == "text" and not (cmd.text or "").strip():
            return None
        props = {"x": clamp(cmd.x if cmd.x is not None else 480, -5000, 10000),
                 "y": clamp(cmd.y if cmd.y is not None else 270, -5000, 10000),
                 "width": clamp(cmd.width or 140, 1, 4000), "height": clamp(cmd.height or 140, 1, 4000)}
        if hex_or(cmd.fill):
            props["fill"] = cmd.fill
        if kind == "text":
            props["text"] = _text(cmd.text, 200)
        else:
            props["shapeSubtype"] = cmd.shapeSubtype or "rect"
        return {"type": t, "payload": {"name": _text(cmd.name, 80, f"AI {kind}"), "type": kind, "properties": props}}
    if t == "APPLY_PRESET":
        lid = layer()
        if not lid or cmd.presetName not in PRESETS:
            return None
        return {"type": t, "payload": {"layerId": lid, "presetName": cmd.presetName,
                                       "startFrame": _frame(cmd.startFrame, current_frame)}}
    if t == "ADD_STORYBOARD_SHOT":
        if not (cmd.title or "").strip() or not (cmd.action or "").strip():
            return None
        return {"type": t, "payload": {"title": _text(cmd.title, 120), "shotType": cmd.shotType or "Medium",
                                       "duration": int(clamp(cmd.duration or 36, 1, 5000)),
                                       "action": _text(cmd.action, 600), "cameraMove": _text(cmd.cameraMove, 120, "Static")}}
    return None
