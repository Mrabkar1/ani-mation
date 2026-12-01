"""Rule-based (letter -> viseme) lip-sync, used when no model is configured. It is labelled `method: rule-based`
in the response; it is a deterministic approximation, not speech analysis.

Fixes vs the old Node heuristic: 'a' was tested after 'ao' so it always produced O (A never appeared); timing was
fixed at 3 frames/letter regardless of fps; Persian/Arabic letters all became E."""
import re

LATIN = {**{c: "A" for c in "a"}, **{c: "E" for c in "eiy"}, **{c: "O" for c in "ouw"}, **{c: "M" for c in "bmp"}}
PERSIAN = {**{c: "A" for c in "اآأإ"}, **{c: "E" for c in "یيئى"}, **{c: "O" for c in "وؤ"},
           **{c: "M" for c in "بمپ"}}
DIACRITICS = re.compile(r"[\u064B-\u065F\u0670\u200c\u200d]")  # harakat, tanwin, ZWNJ/ZWJ
PAUSE = set(".,!?;:،؛؟…")


def rule_based(text: str, fps: int, start_frame: int) -> list[dict]:
    per_letter = max(1, round(fps * 0.11))   # ~9 letters/s
    word_gap = max(1, round(fps * 0.12))
    pause_gap = max(2, round(fps * 0.35))
    frame = start_frame
    keys: list[dict] = [{"frame": frame, "phoneme": "Rest"}]
    frame += max(1, round(fps * 0.08))
    for token in re.findall(r"\w+|[^\w\s]", DIACRITICS.sub("", text.lower())):
        if all(ch in PAUSE for ch in token):
            keys.append({"frame": frame, "phoneme": "Rest"})
            frame += pause_gap
            continue
        if not any(ch.isalnum() for ch in token):
            continue
        for ch in token:
            if ch.isdigit():
                ph = "E"
            else:
                ph = LATIN.get(ch) or PERSIAN.get(ch) or "E"  # other consonants: half-open, teeth visible
            keys.append({"frame": frame, "phoneme": ph})
            frame += per_letter
        keys.append({"frame": frame, "phoneme": "Rest"})
        frame += word_gap
    return compact(keys)


def compact(keys: list[dict]) -> list[dict]:
    """Sort, keep one key per frame (last wins), and drop keys that repeat the previous phoneme."""
    by_frame: dict[int, str] = {}
    for k in sorted(keys, key=lambda k: k["frame"]):
        by_frame[k["frame"]] = k["phoneme"]
    out: list[dict] = []
    for frame, ph in sorted(by_frame.items()):
        if out and out[-1]["phoneme"] == ph:
            continue
        out.append({"frame": frame, "phoneme": ph})
    return out
