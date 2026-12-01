# API (all JSON; errors: `{success:false, error, code, request_id, details?}`)
| Method | Path | Body | Responses |
|---|---|---|---|
| POST | `/api/ai/agent` | `{prompt ≤2000, activeLayerId?, currentFrame?, projectContext?: {fps,totalFrames,width,height,layers:[{id,name,type}]}}` | 200 `{summary, explanation, commands:[{type,payload}], droppedCommands}`, 400, 429, 502, 503 |
| POST | `/api/ai/lip-sync` | `{text, fps=24, startFrame=0}` | 200 `{method: model\|rule-based, phonemeKeyframes:[{frame,phoneme}], totalDurationFrames}`, 400, 429, 502 |
| POST | `/api/ai/background` | `{prompt}` | 200 `{layerName, theme, primaryColor, secondaryColor, gradient:[top,bottom], width, height, shapes:[{d,fill,opacity}], droppedShapes}`, 400, 429, 502, 503 |
| POST | `/api/ai/decoupage` | `{scriptPrompt, directorStyle?, fps?}` | 200 `{sceneTitle, visualTheme, directorVision, atmosphere, shots:[Shot]}`, 400, 429, 502, 503 |
| GET | `/api/ai/status` | – | `{configured, provider, model, lipSyncFallback}` |
| POST | `/api/projects` | `{name, data: Project}` | 201 `{id, name, version, sizeBytes, updatedAt}`, 400, 429 |
| GET | `/api/projects/<uuid>` | – | 200 `{…meta, data}`, 404 |
| PUT | `/api/projects/<uuid>` | `{name, data, version}` | 200 meta, 400, 404, 409 `version_conflict`, 429 |
| GET | `/api/health` | – | liveness + DB + AI configured |

Command types: `ADD_KEYFRAME, MOVE_LAYER, SET_TRANSFORM, CREATE_LAYER (shape|text), APPLY_PRESET (bounceIn,
elasticScale, glitch, cameraShake, smoothFade), ADD_STORYBOARD_SHOT`. Full schemas: `/api/docs`.
