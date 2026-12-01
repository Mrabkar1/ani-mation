# AI
* `providers.py` — provider-agnostic LangChain model (`AI_PROVIDER` gemini | openai (+compatible) | ollama),
  hard timeout, `invoke_structured(schema, messages)`; the AI Studio placeholder key counts as empty.
* `prompts.py` — system prompts; user text always goes in a separate message as JSON data.
* `schemas.py` — Pydantic output models (field names = `src/types/animation.ts`).
* `commands.py` — converts agent output to `{type, payload}`, only for layers in `projectContext` / the active
  layer, clamps values, rejects non-hex colours; dropped commands are counted (`droppedCommands`).
* Background shapes: path data must match `[MLHVCSQTAZ…numbers]`, ≤6000 chars, hex fill; no markup is ever
  returned, and the UI renders paths as React attributes (no innerHTML).
* `lipsync.py` — rule-based visemes (Latin + Persian letters, fps-scaled timing) used only without a model,
  labelled `method: "rule-based"`.
* Not done: there is no animated camera in the viewport, so the agent is told to express camera-like motion as
  layer keyframes; `SET_CAMERA_KEYFRAME` is not offered.
