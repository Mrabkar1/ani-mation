import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.studio import providers


class FakeChatModel:
    """Stands in for a LangChain chat model: records the messages and returns a structured payload."""

    def __init__(self, payload=None, error=None):
        self.payload, self.error, self.calls = payload, error, []

    def with_structured_output(self, schema):
        fake = self

        class _Chain:
            def invoke(self, messages):
                fake.calls.append(messages)
                if fake.error:
                    raise fake.error
                return schema.model_validate(fake.payload)

        return _Chain()


@pytest.fixture(autouse=True)
def _clean():
    cache.clear()
    providers.set_test_model(None)
    yield
    providers.set_test_model(None)


@pytest.fixture(autouse=True)
def _no_real_provider(settings):
    # Never let a developer's real key leak into a test run.
    settings.GEMINI_API_KEY = settings.OPENAI_API_KEY = settings.AI_PROVIDER = ""


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def fake_model():
    def _make(payload=None, error=None):
        m = FakeChatModel(payload, error)
        providers.set_test_model(m)
        return m
    return _make


SHOT = {
    "shotNumber": 7, "title": "Rooftop", "shotType": "Wide", "duration": 48, "action": "Runner looks over the city",
    "dialogue": "", "cameraMove": "Slow crane down", "thumbnailColor": "not-a-colour", "characters": ["Runner"],
    "cameraSetup": {"angleName": "High angle", "focalLength": 24, "aperture": 4.0, "movementType": "crane-down",
                    "framingRule": "golden-ratio", "cameraCoords": {"x": 480, "y": 120, "z": -350},
                    "targetCoords": {"x": 480, "y": 320, "z": 0}, "fov": 65},
    "decoupageNotes": {"visualIntent": "scale", "transition": "cut", "lightingScheme": "backlight",
                       "soundCue": "wind", "characterBlocking": "still"},
}
DECOUPAGE_OK = {"sceneTitle": "Escape", "visualTheme": "Noir", "directorVision": "Tension rises",
                "atmosphere": {"lighting": "noir-contrast", "ambientColor": "#112233", "fogDensity": 0.3, "vignette": 0.4},
                "shots": [SHOT, {**SHOT, "title": "Jump", "shotType": "Close-Up", "duration": 9999999}]}
