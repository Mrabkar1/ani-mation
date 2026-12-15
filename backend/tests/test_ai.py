"""AI endpoints: real model output is validated/converted; no canned answers when the model is missing/failing."""
import pytest
from langchain_core.messages import HumanMessage, SystemMessage

from apps.studio.lipsync import compact, rule_based
from apps.studio.models import GenerationLog

from .conftest import DECOUPAGE_OK

pytestmark = pytest.mark.django_db
CTX = {"fps": 24, "totalFrames": 240, "width": 960, "height": 540,
       "layers": [{"id": "layer-hero", "name": "Hero", "type": "character"}, {"id": "layer-title", "name": "Title"}]}


@pytest.mark.parametrize("url,body", [
    ("/api/ai/agent", {"prompt": "hop right"}),
    ("/api/ai/background", {"prompt": "synthwave sunset"}),
    ("/api/ai/decoupage", {"scriptPrompt": "a courier escapes drones"}),
])
def test_not_configured_is_503_not_canned_output(api, url, body):
    r = api.post(url, body, format="json")
    assert r.status_code == 503 and r.json()["code"] == "ai_not_configured" and r.json()["success"] is False
    assert "commands" not in r.json() and "shots" not in r.json() and "svgElements" not in r.json()
    assert GenerationLog.objects.get().status == "not_configured"


@pytest.mark.parametrize("url,body", [
    ("/api/ai/agent", {"prompt": "hop right"}),
    ("/api/ai/background", {"prompt": "x"}),
    ("/api/ai/decoupage", {"scriptPrompt": "x"}),
    ("/api/ai/lip-sync", {"text": "hello"}),
])
def test_model_failure_is_502(api, fake_model, url, body):
    fake_model(error=RuntimeError("upstream 500"))
    r = api.post(url, body, format="json")
    assert r.status_code == 502 and r.json()["code"] == "ai_error" and "upstream" not in r.json()["error"]
    assert GenerationLog.objects.get().error == "upstream 500"


@pytest.mark.parametrize("url,body", [
    ("/api/ai/agent", {}), ("/api/ai/agent", {"prompt": "x" * 16001}), ("/api/ai/lip-sync", {"text": ""}),
    ("/api/ai/decoupage", {"scriptPrompt": "ok", "fps": 0}), ("/api/ai/agent", {"prompt": "x", "currentFrame": -1}),
])
def test_validation(api, url, body):
    r = api.post(url, body, format="json")
    assert r.status_code == 400 and r.json()["code"] == "validation_error"


def test_agent_converts_valid_commands_and_drops_unusable_ones(api, fake_model):
    m = fake_model({"summary": "hop", "explanation": "anticipation then arc", "commands": [
        {"type": "ADD_KEYFRAME", "property": "y", "frame": 12, "value": 300, "interpolation": "easeOut"},
        {"type": "ADD_KEYFRAME", "layerId": "layer-title", "property": "opacity", "frame": 0, "value": 7},
        {"type": "ADD_KEYFRAME", "layerId": "layer-ghost", "property": "x", "frame": 0, "value": 1},  # unknown layer
        {"type": "ADD_KEYFRAME", "property": "x", "frame": 0},  # no value
        {"type": "MOVE_LAYER", "deltaX": 200, "startFrame": 0, "durationFrames": 24},
        {"type": "SET_TRANSFORM", "frame": 24, "rotation": 15, "scaleX": 1.2},
        {"type": "SET_TRANSFORM", "frame": 24},  # nothing to set
        {"type": "CREATE_LAYER", "name": "Sun", "layerType": "shape", "shapeSubtype": "circle", "x": 800, "y": 90,
         "fill": "url(javascript:alert(1))"},
        {"type": "CREATE_LAYER", "layerType": "text", "text": "  "},  # empty text
        {"type": "APPLY_PRESET", "presetName": "smoothFade", "startFrame": 30},
        {"type": "ADD_STORYBOARD_SHOT", "title": "Hop", "shotType": "Medium", "duration": 24, "action": "Hero hops"},
    ]})
    r = api.post("/api/ai/agent", {"prompt": "make the hero hop right", "activeLayerId": "layer-hero",
                                   "currentFrame": 6, "projectContext": CTX}, format="json")
    assert r.status_code == 200, r.content
    d = r.json()
    types = [c["type"] for c in d["commands"]]
    assert types == ["ADD_KEYFRAME", "ADD_KEYFRAME", "MOVE_LAYER", "SET_TRANSFORM", "CREATE_LAYER", "APPLY_PRESET",
                     "ADD_STORYBOARD_SHOT"]
    assert d["droppedCommands"] == 4
    assert d["commands"][0]["payload"]["layerId"] == "layer-hero"  # defaults to the active layer
    assert d["commands"][1]["payload"]["value"] == 1.0  # opacity clamped
    assert d["commands"][2]["payload"] == {"layerId": "layer-hero", "deltaX": 200, "deltaY": 0.0, "startFrame": 0,
                                           "durationFrames": 24, "interpolation": "easeInOut"}
    assert "fill" not in d["commands"][4]["payload"]["properties"]  # non-hex colour rejected
    assert d["summary"] == "hop" and d["provider"]
    # The user's text is passed as data in its own message, not spliced into the instructions.
    system, human = m.calls[0]
    assert isinstance(system, SystemMessage) and isinstance(human, HumanMessage)
    assert "make the hero hop right" in human.content and "make the hero hop right" not in system.content
    log = GenerationLog.objects.get()
    assert (log.status, log.items, log.dropped, log.prompt_chars) == ("ok", 7, 4, 23)


def test_agent_without_known_layers_only_targets_active_layer(api, fake_model):
    fake_model({"summary": "s", "explanation": "e", "commands": [
        {"type": "ADD_KEYFRAME", "layerId": "layer-x", "property": "x", "frame": 0, "value": 5}]})
    r = api.post("/api/ai/agent", {"prompt": "p", "activeLayerId": "layer-hero"}, format="json")
    assert r.json()["commands"] == [] and r.json()["droppedCommands"] == 1
    assert GenerationLog.objects.get().status == "empty"


def test_lipsync_rule_based_is_labelled_and_produces_A(api):
    r = api.post("/api/ai/lip-sync", {"text": "Mama, bob!", "fps": 24, "startFrame": 10}, format="json")
    d = r.json()
    assert r.status_code == 200 and d["method"] == "rule-based" and d["provider"] is None
    phon = [k["phoneme"] for k in d["phonemeKeyframes"]]
    assert phon[0] == "Rest" and phon[-1] == "Rest" and "A" in phon and "M" in phon and "O" in phon
    frames = [k["frame"] for k in d["phonemeKeyframes"]]
    assert frames == sorted(set(frames)) and frames[0] == 10 and d["totalDurationFrames"] == frames[-1] - 10
    assert GenerationLog.objects.get().status == "rule_based"


def test_lipsync_rule_based_persian_and_fps_scaling():
    keys = rule_based("سلام بابا", 24, 0)
    assert {"A", "M"} <= {k["phoneme"] for k in keys}
    assert rule_based("hello world", 60, 0)[-1]["frame"] > rule_based("hello world", 24, 0)[-1]["frame"]
    assert compact([{"frame": 5, "phoneme": "A"}, {"frame": 1, "phoneme": "A"}, {"frame": 5, "phoneme": "M"}]) == [
        {"frame": 1, "phoneme": "A"}, {"frame": 5, "phoneme": "M"}]


def test_lipsync_model_output_is_sorted_and_bounded(api, fake_model):
    fake_model({"phonemeKeyframes": [{"frame": 30, "phoneme": "O"}, {"frame": 2, "phoneme": "A"},
                                     {"frame": 20, "phoneme": "E"}, {"frame": 21, "phoneme": "E"}]})
    d = api.post("/api/ai/lip-sync", {"text": "hi", "startFrame": 10}, format="json").json()
    assert d["method"] == "model"
    assert d["phonemeKeyframes"] == [{"frame": 20, "phoneme": "E"}, {"frame": 30, "phoneme": "O"}]


def test_lipsync_model_relative_frames_are_offset(api, fake_model):
    fake_model({"phonemeKeyframes": [{"frame": 0, "phoneme": "Rest"}, {"frame": 3, "phoneme": "A"}]})
    d = api.post("/api/ai/lip-sync", {"text": "ah", "startFrame": 32}, format="json").json()
    assert d["phonemeKeyframes"] == [{"frame": 32, "phoneme": "Rest"}, {"frame": 35, "phoneme": "A"}]


def test_background_returns_validated_shapes_only(api, fake_model):
    fake_model({"layerName": "Synthwave", "theme": "retro", "primaryColor": "#ff00aa", "secondaryColor": "bad",
                "skyTop": "#0f0c1b", "skyBottom": "#64147d", "shapes": [
                    {"d": "M0,320 L960,280 L960,540 L0,540 Z", "fill": "#140727", "opacity": 0.8},
                    {"d": "M0 0 L10 10\"/><script>alert(1)</script>", "fill": "#000000", "opacity": 1},
                    {"d": "M0,0 L1,1 Z", "fill": "red", "opacity": 1},
                ]})
    d = api.post("/api/ai/background", {"prompt": "synthwave"}, format="json").json()
    assert d["shapes"] == [{"d": "M0,320 L960,280 L960,540 L0,540 Z", "fill": "#140727", "opacity": 0.8}]
    assert d["droppedShapes"] == 2 and d["secondaryColor"] == "#06b6d4" and d["gradient"] == ["#0f0c1b", "#64147d"]
    assert "svgElements" not in d


def test_background_all_shapes_invalid_is_502(api, fake_model):
    fake_model({"layerName": "x", "theme": "x", "primaryColor": "#000000", "secondaryColor": "#000000",
                "skyTop": "#000000", "skyBottom": "#000000", "shapes": [{"d": "<svg/>", "fill": "#000000"}]})
    r = api.post("/api/ai/background", {"prompt": "x"}, format="json")
    assert r.status_code == 502 and GenerationLog.objects.get().status == "empty"


def test_decoupage_normalises_shots(api, fake_model):
    fake_model(DECOUPAGE_OK)
    d = api.post("/api/ai/decoupage", {"scriptPrompt": "escape", "directorStyle": "Noir", "fps": 24},
                 format="json").json()
    assert [s["shotNumber"] for s in d["shots"]] == [1, 2]
    assert d["shots"][0]["thumbnailColor"] == "#1e1b4b" and d["shots"][1]["duration"] == 5000
    assert d["shots"][0]["id"] != d["shots"][1]["id"] and d["shots"][0]["id"].startswith("shot-ai-")
    assert d["atmosphere"]["lighting"] == "noir-contrast" and d["directorVision"] == "Tension rises"


def test_status_reports_configuration_without_secrets(api, settings, fake_model):
    settings.GEMINI_API_KEY = "super-secret-key-value"
    for url in ("/api/ai/status", "/api/health"):
        r = api.get(url)
        assert r.status_code == 200 and "super-secret-key-value" not in r.content.decode()
    assert api.get("/api/ai/status").json()["configured"] is True
