import os

os.environ["DJANGO_TESTING"] = "1"
# Blank (not unset) so values from a developer's backend/.env cannot leak into the tests.
for _k in ("GEMINI_API_KEY", "OPENAI_API_KEY", "AI_PROVIDER", "AI_MODEL", "DATABASE_URL", "REDIS_URL"):
    os.environ[_k] = ""
os.environ["ADMIN_ALLOWED_NETWORKS"] = "127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
os.environ["TRUSTED_PROXY_IPS"] = "127.0.0.1,::1"

from .settings import *  # noqa: E402,F401,F403

DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
REST_FRAMEWORK = {**REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": {k: "10000/min" for k in
                                                               REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]}}
