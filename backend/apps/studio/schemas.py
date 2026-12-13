"""Pydantic output schemas for LangChain `with_structured_output`. Field names follow src/types/animation.ts."""
from typing import Literal, Optional

from pydantic import BaseModel, Field

Interp = Literal["linear", "easeIn", "easeOut", "easeInOut", "bounce", "elastic", "bezier", "hold"]
Prop = Literal["x", "y", "scaleX", "scaleY", "rotation", "opacity"]
ShotType = Literal["Wide", "Medium", "Close-Up", "Extreme Close-Up", "Over-the-Shoulder", "Crane"]
Phoneme = Literal["Rest", "A", "E", "O", "M"]
PRESETS = ("bounceIn", "elasticScale", "glitch", "cameraShake", "smoothFade")  # = MotionPresetsPanel ids


# ---- agent ---------------------------------------------------------------------------------------------------
class AgentCommand(BaseModel):
    """One studio command. Flat on purpose (structured output handles flat optional fields reliably);
    the server checks the fields each `type` needs and converts to the UI's {type, payload} shape."""

    type: Literal["ADD_KEYFRAME", "MOVE_LAYER", "SET_TRANSFORM", "CREATE_LAYER", "APPLY_PRESET", "ADD_STORYBOARD_SHOT"]
    layerId: Optional[str] = Field(None, description="target layer id; omit to use the active layer")
    property: Optional[Prop] = Field(None, description="ADD_KEYFRAME")
    frame: Optional[int] = Field(None, description="ADD_KEYFRAME / SET_TRANSFORM frame")
    value: Optional[float] = Field(None, description="ADD_KEYFRAME value (px, degrees, scale factor or 0-1 opacity)")
    interpolation: Optional[Interp] = None
    deltaX: Optional[float] = Field(None, description="MOVE_LAYER offset in px")
    deltaY: Optional[float] = None
    startFrame: Optional[int] = Field(None, description="MOVE_LAYER / APPLY_PRESET start")
    durationFrames: Optional[int] = Field(None, description="MOVE_LAYER duration")
    x: Optional[float] = Field(None, description="SET_TRANSFORM / CREATE_LAYER position (canvas px)")
    y: Optional[float] = None
    rotation: Optional[float] = None
    scaleX: Optional[float] = None
    scaleY: Optional[float] = None
    opacity: Optional[float] = None
    name: Optional[str] = Field(None, description="CREATE_LAYER name")
    layerType: Optional[Literal["shape", "text"]] = Field(None, description="CREATE_LAYER type")
    shapeSubtype: Optional[Literal["rect", "circle", "polygon"]] = None
    width: Optional[float] = None
    height: Optional[float] = None
    fill: Optional[str] = Field(None, description="#rrggbb")
    text: Optional[str] = Field(None, description="CREATE_LAYER text content")
    presetName: Optional[Literal["bounceIn", "elasticScale", "glitch", "cameraShake", "smoothFade"]] = None
    title: Optional[str] = Field(None, description="ADD_STORYBOARD_SHOT")
    shotType: Optional[ShotType] = None
    duration: Optional[int] = Field(None, description="ADD_STORYBOARD_SHOT duration in frames")
    action: Optional[str] = None
    cameraMove: Optional[str] = None


class AgentPlan(BaseModel):
    summary: str = Field(description="one line: what the commands do")
    explanation: str = Field(description="animation principles used (easing, anticipation, squash & stretch...)")
    commands: list[AgentCommand] = Field(default_factory=list, max_length=60)


# ---- lip sync ------------------------------------------------------------------------------------------------
class PhonemeKey(BaseModel):
    frame: int
    phoneme: Phoneme


class LipSyncResult(BaseModel):
    phonemeKeyframes: list[PhonemeKey] = Field(max_length=2000)


# ---- background ----------------------------------------------------------------------------------------------
class BgShape(BaseModel):
    d: str = Field(description="SVG path data in a 960x540 viewBox (M/L/H/V/C/Q/A/Z commands and numbers only)")
    fill: str = Field(description="#rrggbb")
    opacity: float = Field(1.0, ge=0, le=1)


class BackgroundResult(BaseModel):
    layerName: str
    theme: str
    primaryColor: str = Field(description="#rrggbb")
    secondaryColor: str = Field(description="#rrggbb")
    skyTop: str = Field(description="#rrggbb, top of the vertical background gradient")
    skyBottom: str = Field(description="#rrggbb, bottom of the vertical background gradient")
    shapes: list[BgShape] = Field(description="2-24 layered silhouettes / shapes, back to front", max_length=40)


# ---- decoupage -----------------------------------------------------------------------------------------------
class Vec3(BaseModel):
    x: float
    y: float
    z: float


class CameraSetup(BaseModel):
    angleName: str
    focalLength: Literal[18, 24, 35, 50, 85, 135]
    aperture: float = Field(ge=0.7, le=32)
    movementType: Literal["static", "pan", "tilt", "dolly-in", "dolly-out", "crane-up", "crane-down", "tracking",
                          "whip-pan", "handheld"]
    framingRule: Literal["rule-of-thirds", "center", "golden-ratio", "dutch-angle", "lead-room"]
    cameraCoords: Vec3
    targetCoords: Vec3
    fov: float = Field(ge=5, le=150)


class DecoupageNotes(BaseModel):
    visualIntent: str
    transition: Literal["cut", "whip-pan", "dissolve", "match-cut", "fade-to-black"]
    lightingScheme: str
    soundCue: str
    characterBlocking: str


class DecoupageShot(BaseModel):
    shotNumber: int
    title: str
    shotType: ShotType
    duration: int = Field(description="frames")
    action: str
    dialogue: str = ""
    cameraMove: str
    thumbnailColor: str = Field(description="#rrggbb")
    characters: list[str] = Field(default_factory=list, max_length=12)
    cameraSetup: CameraSetup
    decoupageNotes: DecoupageNotes


class Atmosphere(BaseModel):
    lighting: Literal["neon-cyberpunk", "noir-contrast", "golden-hour", "foggy-night", "daylight-highkey"]
    ambientColor: str = Field(description="#rrggbb")
    fogDensity: float = Field(ge=0, le=1)
    vignette: float = Field(ge=0, le=1)


class DecoupageResult(BaseModel):
    sceneTitle: str
    visualTheme: str
    directorVision: str
    atmosphere: Atmosphere
    shots: list[DecoupageShot] = Field(min_length=1, max_length=16)
