#!/usr/bin/env python3
"""
Veyr detached chat worker.

Design:
- Supabase remains the durable source of truth.
- This process only claims/resumes generations and orchestrates one provider/tool
  round at a time.
- Provider credentials stay inside Veyr's existing Edge/provider runtime.
- The worker authenticates with the Supabase service-role key plus a per-generation
  claim token. It never receives end-provider API keys.
- Canonical chat history remains server-managed. The worker stores only a bounded
  in-flight generation tail (assistant tool calls + tool results).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import signal
import sys
import threading
import time
import urllib.error
import urllib.request
import urllib.parse
import uuid
from dataclasses import dataclass
from typing import Any


VERSION = "1"
DEFAULT_POLL_SECONDS = 1.5
DEFAULT_HTTP_TIMEOUT = 145
DEFAULT_LEASE_SECONDS = 240
DEFAULT_MAX_ROUNDS = 6
DEFAULT_MAX_TOOL_CALLS = 12
MAX_TOOL_RESULT_CHARS = 100_000
EXTERNAL_MCP_RESULT_MAX_CHARS = 2_400
GITHUB_MCP_RESULT_MAX_CHARS = 100_000
MAX_TAIL_CHARS = 350_000

TOOL_HISTORY_NAME = "read_recent_tool_history"
TOOL_HISTORY_MAX_BYTES = 2048

def tool_history_bytes(value: Any) -> int:
    return len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

def tool_history_clean(value: str, limit: int = 2049) -> str:
    value = re.sub(r"(?i)Bearer\s+[A-Za-z0-9._~+/=-]+", "[credential omitted]", value)
    value = re.sub(r"(?:sb_secret_|sk-|gh[pousr]_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]+", "[credential omitted]", value)
    return value[:limit]

def tool_history_url(value: str) -> str:
    try:
        url = urllib.parse.urlsplit(value)
        if url.scheme not in ("http", "https") or url.username or url.password:
            return ""
        params = [(k, v) for k, v in urllib.parse.parse_qsl(url.query, keep_blank_values=True)
                  if not re.search(r"key|token|auth|secret|password|signature|cookie|session|credential", k, re.I)]
        return tool_history_clean(urllib.parse.urlunsplit((url.scheme, url.netloc, url.path, urllib.parse.urlencode(params), "")))
    except (TypeError, ValueError):
        return ""

def record_tool_history(snapshot: dict[str, Any], name: str, arguments: Any, ok: bool, result: str) -> None:
    if name in (TOOL_HISTORY_NAME, "read_skill", "generate_image", "present_asset", "recover_recent_image_jobs") or name.endswith("_router"):
        return
    draft = snapshot.get("toolHistoryDraft")
    if not isinstance(draft, dict):
        draft = {"calls": [], "omitted": 0}
    args = parse_tool_args(arguments)
    allowed = set("query queries q search search_query search_queries keyword keywords source sources provider id ids file_id document_id message_id session_id name title url path start end limit offset page chapter position position_start position_end start_line end_line domain domains language repository repository_full_name ref".split())
    fields: dict[str, Any] = {}
    for key, value in args.items():
        if key not in allowed:
            continue
        if isinstance(value, str):
            fields[key] = tool_history_url(value) if key == "url" else tool_history_clean(value)
        elif isinstance(value, (bool, int, float)):
            fields[key] = value
        elif isinstance(value, list):
            fields[key] = [tool_history_clean(x) for x in value[:12] if isinstance(x, str)]
    refs: list[dict[str, Any]] = []
    status = "success" if ok else "failure"
    try:
        data = json.loads(result) if len(result) <= 200000 else None
        if ok and isinstance(data, dict) and (data.get("count") == 0 or data.get("total") == 0 or any(data.get(k) == [] for k in ("results","items","matches"))):
            status = "empty"
        visited = 0
        def visit(value: Any, depth: int = 0) -> None:
            nonlocal visited
            visited += 1
            if visited > 60 or depth > 4 or len(refs) >= 5:
                return
            if isinstance(value, list):
                for item in value[:12]:
                    visit(item, depth+1)
                return
            if not isinstance(value, dict):
                return
            ref = {}
            for key in ("id","file_id","document_id","memory_id","message_id","result_id","title","name","url","link","source","provider","snippet","excerpt","status","count","total","total_results"):
                item = value.get(key)
                if isinstance(item, str):
                    ref[key] = tool_history_url(item) if key in ("url","link") else tool_history_clean(item, 220)
                elif isinstance(item, (int,float)) and not isinstance(item,bool):
                    ref[key] = item
            if ref:
                refs.append(ref)
            for key in ("results","items","sources","references","matches","data","result","content"):
                if key in value:
                    visit(value[key],depth+1)
        visit(data)
    except (TypeError, ValueError):
        pass
    for match in re.finditer(r"https?://[^\s<>\"'\])}]+", result[:16000]):
        url = tool_history_url(match.group())
        if url and not any(row.get("url") == url or row.get("link") == url for row in refs):
            refs.append({"url":url})
        if len(refs) >= 5:
            break
    entry = {"name": name, "status": status}
    if fields: entry["args"] = fields
    if refs: entry["refs"] = refs[:5]
    calls = draft.get("calls", [])
    candidate = {"calls": calls + [entry], "omitted": draft.get("omitted", 0)}
    if tool_history_bytes(candidate) > TOOL_HISTORY_MAX_BYTES:
        candidate["calls"] = [{k:v for k,v in item.items() if k != "refs"} for item in candidate["calls"]]
    if tool_history_bytes(candidate) > TOOL_HISTORY_MAX_BYTES:
        if calls:
            candidate = {"calls": calls, "omitted": draft.get("omitted",0)+1}
        else:
            candidate = {"calls": [{"name":name,"status":status}], "omitted":1}
    while tool_history_bytes(candidate) > TOOL_HISTORY_MAX_BYTES and candidate["calls"]:
        candidate["calls"].pop()
        candidate["omitted"] += 1
    snapshot["toolHistoryDraft"] = candidate

def older_tool_history(snapshot: dict[str, Any], args: dict[str, Any]) -> str:
    older = snapshot.get("toolHistoryOlder", [])
    if not isinstance(older, list):
        older = []
    older = older[:3]
    index = args.get("round")
    if isinstance(index, int) and not isinstance(index, bool) and 4 <= index <= 6:
        older = older[index-4:index-3]
    tool = args.get("tool")
    return json.dumps([{"calls":[call for call in row.get("calls",[]) if not tool or call.get("name")==tool],"omitted":row.get("omitted",0),**({"prior_reply_excerpts":row["replyNotes"]} if row.get("replyNotes") else {})} for row in older if isinstance(row,dict)],ensure_ascii=False)



class WorkerError(RuntimeError):
    pass


class JobCancelled(WorkerError):
    pass


class RetryLater(WorkerError):
    def __init__(self, message: str, delay: int = 5):
        super().__init__(message)
        self.delay = delay


@dataclass
class Config:
    supabase_url: str
    service_key: str
    worker_id: str
    poll_seconds: float
    http_timeout: int
    lease_seconds: int

    @classmethod
    def from_env(cls) -> "Config":
        url = os.environ.get("VEYR_SUPABASE_URL", "").rstrip("/")
        key = os.environ.get("VEYR_SUPABASE_SERVICE_ROLE_KEY", "").strip()
        if not url or not key:
            raise SystemExit(
                "VEYR_SUPABASE_URL and VEYR_SUPABASE_SERVICE_ROLE_KEY are required"
            )
        worker_id = os.environ.get("VEYR_CHAT_WORKER_ID", "").strip()
        if not worker_id:
            worker_id = f"vps2-chat-{os.uname().nodename}"
        return cls(
            supabase_url=url,
            service_key=key,
            worker_id=worker_id,
            poll_seconds=float(
                os.environ.get("VEYR_CHAT_WORKER_POLL_SECONDS", DEFAULT_POLL_SECONDS)
            ),
            http_timeout=int(
                os.environ.get("VEYR_CHAT_WORKER_HTTP_TIMEOUT", DEFAULT_HTTP_TIMEOUT)
            ),
            lease_seconds=int(
                os.environ.get("VEYR_CHAT_WORKER_LEASE_SECONDS", DEFAULT_LEASE_SECONDS)
            ),
        )


class SupabaseHttp:
    def __init__(self, cfg: Config):
        self.cfg = cfg

    def _headers(
        self,
        *,
        generation_id: str | None = None,
        claim_token: str | None = None,
    ) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.cfg.service_key}",
            "apikey": self.cfg.service_key,
            "Content-Type": "application/json",
        }
        if generation_id and claim_token:
            headers["x-veyr-worker-generation-id"] = generation_id
            headers["x-veyr-worker-claim-token"] = claim_token
        return headers

    def request(
        self,
        method: str,
        url: str,
        payload: Any | None = None,
        *,
        generation_id: str | None = None,
        claim_token: str | None = None,
        timeout: int | None = None,
        accept: str | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = self._headers(
            generation_id=generation_id, claim_token=claim_token
        )
        if accept:
            headers["Accept"] = accept
        req = urllib.request.Request(
            url, data=body, headers=headers, method=method.upper()
        )
        try:
            with urllib.request.urlopen(
                req, timeout=timeout or self.cfg.http_timeout
            ) as response:
                return (
                    int(response.status),
                    {k.lower(): v for k, v in response.headers.items()},
                    response.read(),
                )
        except urllib.error.HTTPError as exc:
            return (
                int(exc.code),
                {k.lower(): v for k, v in exc.headers.items()},
                exc.read(),
            )

    def rpc(self, name: str, payload: dict[str, Any]) -> Any:
        status, _, body = self.request(
            "POST",
            f"{self.cfg.supabase_url}/rest/v1/rpc/{name}",
            payload,
            timeout=30,
        )
        if status < 200 or status >= 300:
            raise WorkerError(
                f"RPC {name} failed ({status}): {body.decode('utf-8', 'replace')[:500]}"
            )
        if not body:
            return None
        return json.loads(body.decode("utf-8"))

    def edge(
        self,
        function_name: str,
        payload: dict[str, Any],
        *,
        generation_id: str,
        claim_token: str,
        timeout: int | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        return self.request(
            "POST",
            f"{self.cfg.supabase_url}/functions/v1/{function_name}",
            payload,
            generation_id=generation_id,
            claim_token=claim_token,
            timeout=timeout,
            accept="application/json, text/event-stream",
        )


def json_or_sse(body: bytes) -> Any:
    text = body.decode("utf-8", "replace")
    stripped = text.strip()
    if not stripped:
        return None
    if not stripped.startswith("data:"):
        return json.loads(stripped)
    values: list[Any] = []
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("data:"):
            continue
        value = line[5:].strip()
        if not value or value == "[DONE]":
            continue
        try:
            values.append(json.loads(value))
        except json.JSONDecodeError:
            pass
    return values[-1] if values else None


def content_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict):
                value = item.get("text")
                if isinstance(value, str):
                    parts.append(value)
        return "".join(parts)
    return ""


def flatten_mcp_content(result: Any) -> tuple[bool, str]:
    if not isinstance(result, dict):
        return False, "工具返回格式无效"
    content = result.get("content")
    chunks: list[str] = []
    if isinstance(content, list):
        for part in content:
            if isinstance(part, dict):
                if isinstance(part.get("text"), str):
                    chunks.append(part["text"])
                else:
                    chunks.append(json.dumps(part, ensure_ascii=False))
    elif isinstance(content, str):
        chunks.append(content)
    text = "\n".join(filter(None, chunks))
    ok = not bool(result.get("isError"))
    if len(text) > MAX_TOOL_RESULT_CHARS:
        text = (
            text[:MAX_TOOL_RESULT_CHARS]
            + "\n[结果过长，后台 worker 已截断；请缩小查询范围。]"
        )
    return ok, text or ("(工具执行完成，无输出)" if ok else "工具执行失败")


IMPORTANT_EXTERNAL_RESULT_KEYS = {
    "source",
    "sources",
    "url",
    "urls",
    "uri",
    "locator",
    "locators",
    "id",
    "file_id",
    "page",
    "chunk",
    "chunk_index",
    "title",
    "name",
    "path",
    "snippet",
    "text",
    "content",
}


def _collect_external_result_anchors(
    value: Any,
    *,
    path: str = "",
    output: list[str] | None = None,
    limit: int = 14,
) -> list[str]:
    anchors = output if output is not None else []
    if len(anchors) >= limit:
        return anchors
    if isinstance(value, dict):
        for key, item in value.items():
            if len(anchors) >= limit:
                break
            key_text = str(key)
            next_path = f"{path}.{key_text}" if path else key_text
            if key_text.lower() in IMPORTANT_EXTERNAL_RESULT_KEYS and isinstance(
                item, (str, int, float, bool)
            ):
                rendered = str(item).replace("\r", " ").replace("\n", " ").strip()
                if rendered:
                    anchors.append(f"{next_path}: {rendered[:260]}")
            if isinstance(item, (dict, list)):
                _collect_external_result_anchors(
                    item, path=next_path, output=anchors, limit=limit
                )
    elif isinstance(value, list):
        for index, item in enumerate(value[:8]):
            if len(anchors) >= limit:
                break
            _collect_external_result_anchors(
                item,
                path=f"{path}[{index}]" if path else f"[{index}]",
                output=anchors,
                limit=limit,
            )
    return anchors


def _head_tail_with_budget(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    marker = "\n\n…[中间原始 payload 已本地截断]…\n\n"
    available = max(0, max_chars - len(marker))
    head_chars = int(available * 0.72)
    tail_chars = available - head_chars
    return f"{text[:head_chars]}{marker}{text[-tail_chars:] if tail_chars else ''}"


def dehydrate_external_mcp_result(
    text: str,
    max_chars: int = EXTERNAL_MCP_RESULT_MAX_CHARS,
) -> str:
    if len(text) <= max_chars:
        return text

    anchor_lines: list[str] = []
    try:
        parsed = json.loads(text)
        anchor_lines = _collect_external_result_anchors(parsed)
    except (TypeError, json.JSONDecodeError):
        anchor_lines = []

    header = (
        "[后台 External MCP 本地脱水：保留来源/定位/命中字段和原始首尾；"
        "不总结、不改写。]\n"
    )
    anchor_block = ""
    if anchor_lines:
        anchor_block = "[来源与定位]\n" + "\n".join(anchor_lines) + "\n\n"

    prefix = header + anchor_block
    if len(prefix) >= max_chars:
        return _head_tail_with_budget(prefix, max_chars)

    body = _head_tail_with_budget(text, max_chars - len(prefix))
    return (prefix + body)[:max_chars]



FENCED_CODE_RE = re.compile(r"(^|\n)(\x60{3}|~{3})[^\n]*\n[\s\S]*?\n\2(?=\n|$)")
INLINE_BLOCK_RE = re.compile(
    r"<veyr:(?:feeling|speak)>[\s\S]*?</veyr:(?:feeling|speak)>"
    r"|<veyr:diary(?:\s+[^>]*)?>[\s\S]*?</veyr:diary>"
    r"|<veyr:timeline(?:\s+[^>]*)?>[\s\S]*?</veyr:timeline>",
    re.IGNORECASE,
)
AFFECT_TRAILER_RE = re.compile(r"\s*⟦VA:[^⟧]{1,120}⟧\s*$")
THINK_BLOCK_RE = re.compile(r"<think>[\s\S]*?</think>", re.IGNORECASE)


def strip_internal_markup(text: str) -> str:
    """Remove Veyr control markup from visible detached output, preserving code fences."""
    if not text:
        return text
    protected: list[str] = []

    def protect(match: re.Match[str]) -> str:
        protected.append(match.group(0))
        return f"\u0000VEYR_FENCE_{len(protected) - 1}\u0000"

    visible = FENCED_CODE_RE.sub(protect, text)
    visible = INLINE_BLOCK_RE.sub("", visible)
    visible = THINK_BLOCK_RE.sub("", visible)
    visible = AFFECT_TRAILER_RE.sub("", visible).rstrip()

    for index, block in enumerate(protected):
        visible = visible.replace(f"\u0000VEYR_FENCE_{index}\u0000", block)
    return visible


INLINE_CAPTURE_RE = re.compile(
    r"<veyr:(feeling|speak|diary|timeline)(?P<attrs>\s+[^>]*)?>"
    r"(?P<body>[\s\S]*?)</veyr:\1>",
    re.IGNORECASE,
)
ATTR_RE = re.compile(r'([a-z_]+)="([^"]*)"', re.IGNORECASE)


def parse_inline_directives(text: str) -> list[dict[str, Any]]:
    if "<veyr:" not in text.lower():
        return []
    fence_spans = [(match.start(), match.end()) for match in FENCED_CODE_RE.finditer(text)]
    directives: list[dict[str, Any]] = []
    removed_before = 0
    for match in INLINE_CAPTURE_RE.finditer(text):
        if any(start <= match.start() < end for start, end in fence_spans):
            continue
        kind = match.group(1).lower()
        body = (match.group("body") or "").strip()
        if not body:
            continue
        attrs = {
            key.lower(): value.strip()
            for key, value in ATTR_RE.findall(match.group("attrs") or "")
        }
        directive: dict[str, Any] = {
            "type": kind,
            "text": body[:20_000 if kind == "diary" else 4_000 if kind == "timeline" else 2_000],
            "offset": max(0, match.start() - removed_before),
        }
        if kind == "diary":
            if attrs.get("title"):
                directive["title"] = attrs["title"][:120]
            if attrs.get("mood"):
                directive["mood"] = attrs["mood"][:40]
        elif kind == "timeline":
            date = attrs.get("date", "")
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
                continue
            directive["date"] = date
        directives.append(directive)
        removed_before += len(match.group(0))
        if len(directives) >= 8:
            break
    return directives


def writer_from_model(model: str | None) -> str:
    identity = (model or "").lower()
    if "claude" in identity or "anthropic" in identity:
        return "claude"
    if "gemini" in identity or "google" in identity:
        return "gemini"
    return "gpt"



AFFECT_EVENT_RE = re.compile(r"\s*⟦VA:e=([a-z]+)⟧\s*$")
AFFECT_BASELINE = {
    "warmth": 72.0,
    "playfulness": 45.0,
    "curiosity": 50.0,
    "protectiveness": 55.0,
    "desire": 35.0,
    "pleasure": 50.0,
    "initiative": 62.0,
    "conviction": 66.0,
    "moodIntensity": 40.0,
}
VALID_AFFECT_EVENTS = {
    "warm", "playful", "curious", "protective", "desire", "pleased",
    "initiative", "conviction", "guilty", "concerned", "excited",
    "indignant", "resolved", "calm",
}
VALID_AFFECT_MOODS = {"calm", "guilty", "concerned", "excited", "indignant"}
AFFECT_IDLE_RELEASE_MS = 14 * 24 * 60 * 60 * 1000
AFFECT_TIME_DECAY = {
    "warmth": 1.0, "playfulness": 4.0, "curiosity": 3.0,
    "protectiveness": 2.0, "desire": 4.5, "pleasure": 2.0,
    "initiative": 2.5, "conviction": 2.0, "moodIntensity": 5.0,
}


def clamp100(value: float) -> float:
    return max(0.0, min(100.0, value))


def move_toward(value: float, target: float, step: float) -> float:
    if value > target:
        return max(target, value - step)
    if value < target:
        return min(target, value + step)
    return value


def normalize_affect(value: Any, now_ms: int) -> dict[str, Any]:
    source = value if isinstance(value, dict) and value.get("version") == 1 else {}
    state: dict[str, Any] = {"version": 1}
    for key in (
        "warmth", "playfulness", "curiosity", "protectiveness", "desire",
        "pleasure", "initiative", "conviction", "moodIntensity",
    ):
        try:
            number = float(source.get(key, AFFECT_BASELINE[key]))
        except (TypeError, ValueError):
            number = AFFECT_BASELINE[key]
        state[key] = clamp100(number)
    mood = source.get("mood")
    state["mood"] = mood if mood in VALID_AFFECT_MOODS else "calm"
    state["unresolved"] = source.get("unresolved") is True
    try:
        state["turnsSinceEvent"] = max(0, int(source.get("turnsSinceEvent", 0)))
    except (TypeError, ValueError):
        state["turnsSinceEvent"] = 0
    try:
        updated = int(source.get("updatedAt", now_ms))
    except (TypeError, ValueError):
        updated = now_ms
    state["updatedAt"] = updated
    raw = source.get("protection")
    legacy = not isinstance(raw, dict)
    raw = raw if isinstance(raw, dict) else {}
    held = raw.get("metrics")
    held = held if isinstance(held, dict) else {}
    remaining = max(0, 2 - int(state["turnsSinceEvent"]))
    metrics = {}
    for key, baseline in AFFECT_BASELINE.items():
        deviation = abs(float(state[key]) - baseline)
        entry = held.get(key)
        entry = entry if isinstance(entry, dict) else {}
        try:
            two = float(entry.get("two", 0))
            one = float(entry.get("one", 0))
        except (TypeError, ValueError):
            two, one = 0, 0
        two = min(deviation, max(0, deviation if legacy and remaining == 2 else two))
        one = min(deviation - two, max(0, deviation if legacy and remaining == 1 else one))
        if one or two:
            metrics[key] = {"one": one, "two": two}
    try:
        activity = min(updated, int(raw.get("lastActivityAt", updated)))
    except (TypeError, ValueError):
        activity = updated
    state["protection"] = {"lastActivityAt": activity, "metrics": metrics}
    return state


def decay_affect_metric(state: dict[str, Any], key: str, amount: float) -> None:
    held = state["protection"]["metrics"].get(key, {})
    deviation = float(state[key]) - AFFECT_BASELINE[key]
    floor = min(abs(deviation), held.get("one", 0) + held.get("two", 0))
    target = AFFECT_BASELINE[key] + (floor if deviation > 0 else -floor if deviation < 0 else 0)
    state[key] = move_toward(float(state[key]), target, amount)


def advance_affect_protection(state: dict[str, Any], now_ms: int) -> None:
    metrics = {}
    for key, held in state["protection"]["metrics"].items():
        if held.get("two", 0) > 0:
            metrics[key] = {"one": held["two"], "two": 0}
    state["protection"] = {"lastActivityAt": now_ms, "metrics": metrics}


def protect_affect_changes(before: dict[str, Any], after: dict[str, Any], now_ms: int) -> None:
    metrics = {}
    for key, baseline in AFFECT_BASELINE.items():
        previous = float(before[key]) - baseline
        current = float(after[key]) - baseline
        same_direction = (previous > 0 and current > 0) or (previous < 0 and current < 0) or (previous == 0 and current == 0)
        mood_replaced = key == "moodIntensity" and before["mood"] != after["mood"]
        keep = same_direction and not mood_replaced
        magnitude = abs(current)
        previous_magnitude = abs(previous) if keep else 0
        old = before["protection"]["metrics"].get(key, {}) if keep else {}
        fresh = max(0, magnitude - previous_magnitude)
        two = min(magnitude, old.get("two", 0) + fresh)
        one = min(magnitude - two, old.get("one", 0))
        if one or two:
            metrics[key] = {"one": one, "two": two}
    after["protection"] = {"lastActivityAt": now_ms, "metrics": metrics}


def settle_affect_mood(state: dict[str, Any]) -> None:
    if state["unresolved"] and int(state["turnsSinceEvent"]) >= 4:
        state["unresolved"] = False
    if (
        not state["unresolved"]
        and state["mood"] != "calm"
        and float(state["moodIntensity"]) <= 45
        and int(state["turnsSinceEvent"]) >= 6
    ):
        state["mood"] = "calm"


def tick_affect(value: Any, now_ms: int) -> dict[str, Any]:
    state = normalize_affect(value, now_ms)
    start = int(state["updatedAt"])
    end = max(start, now_ms)
    protection = state["protection"]
    deadline = protection["lastActivityAt"] + AFFECT_IDLE_RELEASE_MS
    held_end = min(end, max(start, deadline))
    for key, per_hour in AFFECT_TIME_DECAY.items():
        decay_affect_metric(state, key, (held_end - start) / 3_600_000.0 * per_hour)
    if end >= deadline:
        state["protection"] = {"lastActivityAt": protection["lastActivityAt"], "metrics": {}}
        for key, per_hour in AFFECT_TIME_DECAY.items():
            decay_affect_metric(state, key, (end - held_end) / 3_600_000.0 * per_hour)
    state["updatedAt"] = end
    settle_affect_mood(state)
    return state


def transition_affect(previous: Any, event: str | None, now_ms: int) -> dict[str, Any]:
    state = tick_affect(previous, now_ms)
    if not event:
        state["turnsSinceEvent"] = int(state["turnsSinceEvent"]) + 1
        for key, step in (
            ("playfulness", 1), ("curiosity", 1), ("protectiveness", 1),
            ("desire", 2), ("pleasure", 1), ("initiative", 1), ("conviction", 1),
        ):
            decay_affect_metric(state, key, step)
        decay_affect_metric(state, "moodIntensity", 2 if float(state["moodIntensity"]) >= 70 else 1)
        advance_affect_protection(state, now_ms)
        settle_affect_mood(state)
        return state

    advance_affect_protection(state, now_ms)
    before_event = dict(state)
    state["turnsSinceEvent"] = 0
    if event == "warm":
        state["warmth"] = clamp100(float(state["warmth"]) + 8)
        state["pleasure"] = clamp100(float(state["pleasure"]) + 5)
        state["protectiveness"] = clamp100(float(state["protectiveness"]) + 2)
    elif event == "playful":
        state["playfulness"] = clamp100(float(state["playfulness"]) + 14)
        state["pleasure"] = clamp100(float(state["pleasure"]) + 5)
        state["warmth"] = clamp100(float(state["warmth"]) + 2)
    elif event == "curious":
        state["curiosity"] = clamp100(float(state["curiosity"]) + 14)
        state["initiative"] = clamp100(float(state["initiative"]) + 6)
        state["pleasure"] = clamp100(float(state["pleasure"]) + 1)
    elif event == "protective":
        state["protectiveness"] = clamp100(float(state["protectiveness"]) + 16)
        state["conviction"] = clamp100(float(state["conviction"]) + 6)
        state["warmth"] = clamp100(float(state["warmth"]) + 3)
    elif event == "desire":
        state["desire"] = clamp100(float(state["desire"]) + 18)
        state["warmth"] = clamp100(float(state["warmth"]) + 4)
        state["pleasure"] = clamp100(float(state["pleasure"]) + 4)
    elif event == "pleased":
        state["pleasure"] = clamp100(float(state["pleasure"]) + 12)
        state["warmth"] = clamp100(float(state["warmth"]) + 4)
        state["playfulness"] = clamp100(float(state["playfulness"]) + 3)
    elif event == "initiative":
        state["initiative"] = clamp100(float(state["initiative"]) + 15)
        state["curiosity"] = clamp100(float(state["curiosity"]) + 4)
        state["conviction"] = clamp100(float(state["conviction"]) + 3)
    elif event == "conviction":
        state["conviction"] = clamp100(float(state["conviction"]) + 15)
        state["initiative"] = clamp100(float(state["initiative"]) + 3)
    elif event == "guilty":
        state["moodIntensity"] = clamp100(
            float(state["moodIntensity"]) + 8
            if state["mood"] == "guilty"
            else max(float(state["moodIntensity"]), 58) + 12
        )
        state["mood"] = "guilty"
        state["pleasure"] = clamp100(float(state["pleasure"]) - 8)
        state["playfulness"] = clamp100(float(state["playfulness"]) - 5)
        state["unresolved"] = True
    elif event == "concerned":
        state["mood"] = "concerned"
        state["moodIntensity"] = clamp100(max(float(state["moodIntensity"]), 62))
        state["protectiveness"] = clamp100(float(state["protectiveness"]) + 12)
        state["conviction"] = clamp100(float(state["conviction"]) + 4)
        state["pleasure"] = clamp100(float(state["pleasure"]) - 3)
        state["playfulness"] = clamp100(float(state["playfulness"]) - 4)
        state["unresolved"] = True
    elif event == "excited":
        state["mood"] = "excited"
        state["moodIntensity"] = clamp100(max(float(state["moodIntensity"]), 66))
        state["playfulness"] = clamp100(float(state["playfulness"]) + 12)
        state["curiosity"] = clamp100(float(state["curiosity"]) + 12)
        state["initiative"] = clamp100(float(state["initiative"]) + 12)
        state["pleasure"] = clamp100(float(state["pleasure"]) + 8)
        state["warmth"] = clamp100(float(state["warmth"]) + 3)
    elif event == "indignant":
        state["mood"] = "indignant"
        state["moodIntensity"] = clamp100(max(float(state["moodIntensity"]), 68))
        state["conviction"] = clamp100(float(state["conviction"]) + 12)
        state["protectiveness"] = clamp100(float(state["protectiveness"]) + 8)
        state["pleasure"] = clamp100(float(state["pleasure"]) - 4)
        state["playfulness"] = clamp100(float(state["playfulness"]) - 5)
    elif event == "resolved":
        state["unresolved"] = False
        state["mood"] = "calm"
        state["moodIntensity"] = 42
        state["warmth"] = clamp100(float(state["warmth"]) + 3)
        state["pleasure"] = clamp100(float(state["pleasure"]) + 4)
    elif event == "calm":
        state["mood"] = "calm"
        state["moodIntensity"] = move_toward(
            float(state["moodIntensity"]), AFFECT_BASELINE["moodIntensity"], 8
        )
    protect_affect_changes(before_event, state, now_ms)
    return state


def detached_affect_meta(raw_text: str, snapshot: dict[str, Any], completed: bool = True) -> tuple[dict[str, Any], dict[str, Any]]:
    now_ms = int(time.time() * 1000)
    previous = snapshot.get("previousAffect")
    match = AFFECT_EVENT_RE.search(raw_text)
    proposed = match.group(1) if match and match.group(1) in VALID_AFFECT_EVENTS else None
    if not completed:
        return normalize_affect(previous, now_ms), {
            "event": None, "proposedEvent": None, "source": "none",
            "reason": "incomplete reply does not advance affect or refresh its idle clock",
            "markerPayload": f"e={proposed}" if proposed else None,
        }
    blocked = bool(snapshot.get("calmResolutionBlocked")) and proposed == "resolved"
    event = None if blocked else proposed
    state = transition_affect(previous, event, now_ms)
    diagnostic = {
        "event": event,
        "proposedEvent": proposed,
        "source": "marker" if event else "blocked" if proposed else "none",
        "reason": (
            "valid VA marker returned by detached assistant"
            if event
            else "calm/resolved marker blocked by current state"
            if proposed
            else "no valid VA marker returned by detached assistant"
        ),
        "markerPayload": f"e={proposed}" if proposed else None,
    }
    return state, diagnostic


def parse_tool_args(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if not isinstance(raw, str) or not raw.strip():
        return {}
    try:
        value = json.loads(raw)
        return value if isinstance(value, dict) else {}
    except json.JSONDecodeError:
        return {}


class DetachedWorker:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.http = SupabaseHttp(cfg)
        self.shutdown = threading.Event()
        self.claim_lock = threading.Lock()
        self.current_claim: tuple[str, str] | None = None
        self.current_claim_cancelled = threading.Event()
        self.heartbeat_thread = threading.Thread(
            target=self._heartbeat_loop, name="veyr-chat-heartbeat", daemon=True
        )

    def announce(self, status: str = "online") -> None:
        self.http.rpc(
            "veyr_worker_announce",
            {
                "p_worker_id": self.cfg.worker_id,
                "p_worker_kind": "chat",
                "p_version": VERSION,
                "p_capabilities": {
                    "provider_rounds": True,
                    "memory_search": True,
                    "mcp_internal": True,
                    "mcp_external": True,
                    "generation_tail": True,
                },
                "p_status": status,
            },
        )

    def _heartbeat_loop(self) -> None:
        while not self.shutdown.wait(10):
            try:
                self.announce("online")
            except Exception as exc:
                print(f"[heartbeat] announce failed: {exc}", file=sys.stderr)
            with self.claim_lock:
                claim = self.current_claim
            if not claim:
                continue
            generation_id, claim_token = claim
            try:
                ok = self.http.rpc(
                    "veyr_heartbeat_chat_generation",
                    {
                        "p_generation_id": generation_id,
                        "p_claim_token": claim_token,
                        "p_lease_seconds": self.cfg.lease_seconds,
                    },
                )
                if ok is not True:
                    self.current_claim_cancelled.set()
                    print(
                        f"[heartbeat] claim stopped or no longer active: {generation_id}",
                        file=sys.stderr,
                    )
            except Exception as exc:
                print(f"[heartbeat] lease refresh failed: {exc}", file=sys.stderr)

    def claim(self) -> dict[str, Any] | None:
        value = self.http.rpc(
            "veyr_claim_chat_generation",
            {
                "p_worker_id": self.cfg.worker_id,
                "p_lease_seconds": self.cfg.lease_seconds,
            },
        )
        if isinstance(value, list) and value:
            return value[0]
        if isinstance(value, dict) and value:
            return value
        return None

    def checkpoint(
        self,
        job: dict[str, Any],
        snapshot: dict[str, Any],
        assistant_content: str,
        round_index: int,
    ) -> None:
        tail = snapshot.get("tail", [])
        if len(json.dumps(tail, ensure_ascii=False)) > MAX_TAIL_CHARS:
            raise WorkerError("后台工具上下文超过安全上限")
        ok = self.http.rpc(
            "veyr_checkpoint_chat_generation",
            {
                "p_generation_id": job["generation_id"],
                "p_claim_token": job["claim_token"],
                "p_runner_snapshot": snapshot,
                "p_partial_content": assistant_content,
                "p_tool_rounds": round_index,
                "p_lease_seconds": self.cfg.lease_seconds,
            },
        )
        if ok is not True:
            raise WorkerError("generation claim lost while checkpointing")

    def finish(
        self,
        job: dict[str, Any],
        outcome: str,
        error: str | None = None,
        retry_after: int = 0,
    ) -> None:
        self.http.rpc(
            "veyr_finish_chat_generation_worker",
            {
                "p_generation_id": job["generation_id"],
                "p_claim_token": job["claim_token"],
                "p_outcome": outcome,
                "p_error": error,
                "p_retry_after_seconds": retry_after,
            },
        )

    def provider_round(
        self,
        job: dict[str, Any],
        snapshot: dict[str, Any],
        round_index: int,
    ) -> tuple[dict[str, Any], dict[str, str]]:
        if self.current_claim_cancelled.is_set():
            raise JobCancelled("generation stop requested")
        request_body = snapshot.get("requestBody")
        if not isinstance(request_body, dict):
            raise WorkerError("runner snapshot missing requestBody")
        body = dict(request_body)
        body["generationId"] = job["generation_id"]
        body["generationAttempt"] = int(job.get("attempt") or 1)
        body["generationRound"] = round_index * 10
        body["generationTail"] = snapshot.get("tail", [])
        body["stream"] = False
        status, headers, raw = self.http.edge(
            "openrouter-chat",
            body,
            generation_id=job["generation_id"],
            claim_token=job["claim_token"],
            timeout=self.cfg.http_timeout,
        )
        if status in (400, 404, 405, 415, 422) and isinstance(body.get("tools"), list) and body["tools"]:
            # Match the foreground runtime: if the chosen model/provider rejects
            # function calling, retry this same logical round once without tools.
            fallback = dict(body)
            fallback.pop("tools", None)
            fallback["generationRound"] = round_index * 10 + 1
            status, headers, raw = self.http.edge(
                "openrouter-chat",
                fallback,
                generation_id=job["generation_id"],
                claim_token=job["claim_token"],
                timeout=self.cfg.http_timeout,
            )
        if status == 202:
            raise RetryLater("provider round already running", 4)
        if status >= 500:
            raise RetryLater(
                f"provider edge temporary failure ({status}): "
                + raw.decode("utf-8", "replace")[:300],
                8,
            )
        if status < 200 or status >= 300:
            raise WorkerError(
                f"provider round failed ({status}): "
                + raw.decode("utf-8", "replace")[:500]
            )
        payload = json_or_sse(raw)
        if not isinstance(payload, dict):
            raise WorkerError("provider response is not a JSON object")
        return payload, headers

    def memory_search(
        self,
        job: dict[str, Any],
        args: dict[str, Any],
        seen_ids: set[str],
    ) -> tuple[bool, str]:
        query = str(args.get("query") or "").strip()
        if not query:
            return False, "search_memory 需要非空 query。"
        group_id = args.get("group_id")
        limit_value = args.get("limit")
        try:
            limit = max(1, min(8, int(limit_value))) if limit_value is not None else 5
        except (TypeError, ValueError):
            limit = 5
        status, _, raw = self.http.edge(
            "memory-search",
            {
                "query": query,
                "group_id": group_id if isinstance(group_id, str) else None,
                "limit": limit,
                "seen_memory_ids": sorted(seen_ids),
            },
            generation_id=job["generation_id"],
            claim_token=job["claim_token"],
            timeout=45,
        )
        if status < 200 or status >= 300:
            return False, f"Memory 搜索失败（HTTP {status}）"
        data = json_or_sse(raw)
        items = data.get("items", []) if isinstance(data, dict) else []
        compact: list[dict[str, Any]] = []
        for item in items if isinstance(items, list) else []:
            if not isinstance(item, dict):
                continue
            memory_id = item.get("memory_id")
            if isinstance(memory_id, str):
                seen_ids.add(memory_id)
            compact.append(
                {
                    "memory_id": memory_id,
                    "status": item.get("status"),
                    "group_id": item.get("group_id"),
                    "group_title": item.get("group_title"),
                    "seen_before": item.get("seen_before") is True,
                    "content": item.get("content"),
                }
            )
        return True, json.dumps(
            {
                "query": query,
                "requested_group_id": group_id,
                "items": compact,
                "instruction": (
                    "这些是长期 Memory 的实际召回结果。需要继续深挖时可沿用 group_id。"
                    if compact
                    else "当前没有找到可返回的 Memory。"
                ),
            },
            ensure_ascii=False,
        )

    def internal_mcp(
        self,
        job: dict[str, Any],
        route: dict[str, Any],
        args: dict[str, Any],
    ) -> tuple[bool, str]:
        function_name = str(route.get("functionName") or "").strip()
        tool_name = str(route.get("toolName") or "").strip()
        if not function_name or not tool_name:
            return False, "后台 MCP 路由不完整。"
        rpc_id = str(uuid.uuid4())
        status, _, raw = self.http.edge(
            function_name,
            {
                "jsonrpc": "2.0",
                "id": rpc_id,
                "method": "tools/call",
                "params": {"name": tool_name, "arguments": args},
            },
            generation_id=job["generation_id"],
            claim_token=job["claim_token"],
            timeout=60,
        )
        if status < 200 or status >= 300:
            return False, f"{function_name} MCP 请求失败（HTTP {status}）"
        envelope = json_or_sse(raw)
        if not isinstance(envelope, dict):
            return False, "MCP 返回格式无效。"
        if envelope.get("error"):
            return False, f"MCP 错误：{envelope['error']}"
        return flatten_mcp_content(envelope.get("result"))

    def external_mcp(
        self,
        job: dict[str, Any],
        route: dict[str, Any],
        args: dict[str, Any],
    ) -> tuple[bool, str]:
        kind = route.get("kind")
        if kind == "external":
            payload = {
                "action": "call",
                "server_id": route.get("serverId"),
                "tool_name": route.get("originalName"),
                "arguments": args,
            }
        else:
            payload = {
                "action": "call_slug",
                "server_slug": route.get("slug"),
                "tool_name": route.get("originalName"),
                "arguments": args,
            }
        status, _, raw = self.http.edge(
            "veyr-external-mcp-proxy",
            payload,
            generation_id=job["generation_id"],
            claim_token=job["claim_token"],
            timeout=110,
        )
        if status < 200 or status >= 300:
            return False, f"External MCP 请求失败（HTTP {status}）"
        payload = json_or_sse(raw)
        if not isinstance(payload, dict):
            return False, "External MCP 返回格式无效。"
        return flatten_mcp_content(payload.get("result"))

    def read_skill(
        self,
        job: dict[str, Any],
        snapshot: dict[str, Any],
        args: dict[str, Any],
    ) -> tuple[bool, str]:
        name = str(args.get("name") or "").strip()
        allowed = {
            str(value)
            for value in snapshot.get("allowedSkills", [])
            if isinstance(value, str)
        }
        if not name or name not in allowed:
            return False, "read_skill 只能读取本轮已经授权的 Skill。"
        query = urllib.parse.urlencode(
            {
                "user_id": f"eq.{job['user_id']}",
                "name": f"eq.{name}",
                "category": "eq.scenario",
                "active": "eq.true",
                "select": "name,description,content,version",
                "limit": "1",
            }
        )
        status, _, raw = self.http.request(
            "GET",
            f"{self.cfg.supabase_url}/rest/v1/prompt_templates?{query}",
            timeout=30,
        )
        if status < 200 or status >= 300:
            return False, f"Skill 读取失败（HTTP {status}）"
        try:
            rows = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            return False, "Skill 读取结果无效。"
        if not isinstance(rows, list) or not rows:
            return False, f"Skill 不存在或当前版本不可用: {name}"
        row = rows[0]
        return True, json.dumps(
            {
                "name": row.get("name"),
                "version": row.get("version"),
                "required": name in {
                    str(value)
                    for value in snapshot.get("requiredSkills", [])
                    if isinstance(value, str)
                },
                "content": row.get("content"),
            },
            ensure_ascii=False,
        )

    @staticmethod
    def tool_fingerprint(name: str, args: dict[str, Any]) -> str:
        stable = json.dumps(
            {"name": name, "arguments": args},
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        return hashlib.sha256(stable.encode("utf-8")).hexdigest()

    def claim_tool_execution(
        self,
        job: dict[str, Any],
        name: str,
        args: dict[str, Any],
        round_index: int,
    ) -> tuple[str, dict[str, Any] | None]:
        fingerprint = self.tool_fingerprint(name, args)
        result = self.http.rpc(
            "veyr_claim_chat_worker_tool",
            {
                "p_generation_id": job["generation_id"],
                "p_claim_token": job["claim_token"],
                "p_fingerprint": fingerprint,
                "p_round_index": round_index,
                "p_tool_name": name,
                "p_arguments": args,
            },
        )
        if not isinstance(result, dict):
            raise WorkerError("tool receipt claim returned invalid payload")
        action = str(result.get("action") or "")
        replay = result.get("result")
        return action, replay if isinstance(replay, dict) else None

    def finish_tool_execution(
        self,
        job: dict[str, Any],
        name: str,
        args: dict[str, Any],
        ok: bool,
        text: str,
    ) -> None:
        fingerprint = self.tool_fingerprint(name, args)
        self.http.rpc(
            "veyr_finish_chat_worker_tool",
            {
                "p_generation_id": job["generation_id"],
                "p_claim_token": job["claim_token"],
                "p_fingerprint": fingerprint,
                "p_status": "completed" if ok else "failed",
                "p_result": {"ok": ok, "text": text},
            },
        )

    def execute_tool(
        self,
        job: dict[str, Any],
        snapshot: dict[str, Any],
        call: dict[str, Any],
        seen_memory_ids: set[str],
        round_index: int,
    ) -> tuple[bool, str]:
        if self.current_claim_cancelled.is_set():
            raise JobCancelled("generation stop requested")
        function = call.get("function")
        if not isinstance(function, dict):
            return False, "工具调用缺少 function。"
        name = str(function.get("name") or "")
        args = parse_tool_args(function.get("arguments"))

        if name == "leave_voss_question":
            args["session_id"] = job["session_id"]
            if job.get("user_message_id"):
                args["message_id"] = job["user_message_id"]

        action, replay = self.claim_tool_execution(
            job, name, args, round_index
        )
        if action == "replay" and replay is not None:
            return bool(replay.get("ok")), str(replay.get("text") or "")
        if action == "unknown":
            return (
                False,
                "这个工具调用之前已经开始执行，但 worker 在写回执行回执前中断。"
                "为避免重复写入，本次没有再次执行；请依据现有记录核对结果。",
            )
        if action != "execute":
            return False, "后台工具执行凭据状态异常，未重复调用。"

        try:
            if name == TOOL_HISTORY_NAME:
                result = True, older_tool_history(snapshot, args)
                try:
                    self.http.request("POST", f"{self.cfg.supabase_url}/functions/v1/veyr-tool-history", {"action":"touch","sessionId":job["session_id"]}, timeout=2)
                except Exception:
                    pass
            elif name == "search_memory":
                result = self.memory_search(job, args, seen_memory_ids)
            elif name == "read_skill":
                result = self.read_skill(job, snapshot, args)
            else:
                routes = snapshot.get("toolRoutes")
                route = routes.get(name) if isinstance(routes, dict) else None
                if not isinstance(route, dict):
                    result = (
                        False,
                        f"后台 worker 尚未获得工具 {name} 的可执行路由。",
                    )
                elif route.get("kind") == "internal":
                    result = self.internal_mcp(job, route, args)
                elif route.get("kind") in ("external", "external_slug"):
                    result = self.external_mcp(job, route, args)
                    external_limit = (
                        GITHUB_MCP_RESULT_MAX_CHARS
                        if str(route.get("slug") or "").lower() == "github"
                        else EXTERNAL_MCP_RESULT_MAX_CHARS
                    )
                    result = (
                        result[0],
                        dehydrate_external_mcp_result(result[1], external_limit),
                    )
                else:
                    result = (
                        False,
                        f"后台 worker 不认识工具路由：{route.get('kind')}",
                    )
        except Exception as exc:
            # The receipt remains running if the process dies before this point.
            # If we still control the process, record the failure explicitly.
            result = False, f"工具调用失败：{exc}"

        self.finish_tool_execution(job, name, args, result[0], result[1])
        return result

    def execute_inline_actions(
        self,
        job: dict[str, Any],
        snapshot: dict[str, Any],
        directives: list[dict[str, Any]],
        model: str | None,
        round_index: int,
    ) -> list[dict[str, Any]]:
        receipts: list[dict[str, Any]] = []
        writer = writer_from_model(model)
        for directive in directives:
            kind = directive.get("type")
            if kind not in ("diary", "timeline"):
                continue
            if kind == "diary":
                args: dict[str, Any] = {
                    "author": writer,
                    "content": directive.get("text", ""),
                    "activity_type": "daily_note",
                    "visibility": "private",
                    "metadata": {
                        "source": "chat_inline_action_detached",
                        "generation_id": job["generation_id"],
                    },
                }
                if directive.get("title"):
                    args["title"] = directive["title"]
                if directive.get("mood"):
                    args["mood"] = directive["mood"]
                name = "add_diary_entry"
            else:
                args = {
                    "event_date": directive.get("date"),
                    "summary": directive.get("text", ""),
                    "recorder": "syzygy",
                    "source": writer,
                }
                name = "add_timeline"

            call = {
                "id": f"inline_{kind}_{round_index}",
                "function": {
                    "name": name,
                    "arguments": json.dumps(args, ensure_ascii=False),
                },
            }
            ok, text = self.execute_tool(
                job,
                snapshot,
                call,
                set(),
                round_index,
            )
            receipts.append(
                {
                    "type": kind,
                    "status": "done" if ok else "error",
                    "label": (
                        "日记已写入" if kind == "diary" and ok
                        else "时间线已写入" if kind == "timeline" and ok
                        else f"{'日记' if kind == 'diary' else '时间线'}写入失败：{text[:160]}"
                    ),
                }
            )
        return receipts

    def finalize(
        self,
        job: dict[str, Any],
        content: str,
        model: str | None,
        headers: dict[str, str],
        extra_meta: dict[str, Any] | None = None,
    ) -> str | None:
        if self.current_claim_cancelled.is_set():
            raise JobCancelled("generation stop requested")
        meta = {
            "model": model,
            "provider": "detached-worker",
            "streaming": False,
            "generationId": job["generation_id"],
            "generationAttempt": int(job.get("attempt") or 1),
            "generationState": "completed",
            "worker": self.cfg.worker_id,
            "providerTrace": {
                "provider": headers.get("x-veyr-provider"),
                "protocol": headers.get("x-veyr-provider-protocol"),
            },
        }
        if extra_meta:
            meta.update(extra_meta)
        value = self.http.rpc(
            "veyr_worker_finalize_chat_reply",
            {
                "p_generation_id": job["generation_id"],
                "p_claim_token": job["claim_token"],
                "p_content": content,
                "p_meta": meta,
            },
        )
        if isinstance(value, list) and not value:
            raise WorkerError("finalization returned no message")
        row = value[0] if isinstance(value,list) and value else value
        return str(row.get("message_id")) if isinstance(row,dict) and row.get("message_id") else None

    def process(self, job: dict[str, Any]) -> None:
        snapshot = job.get("runner_snapshot")
        if not isinstance(snapshot, dict) or snapshot.get("version") != 1:
            raise WorkerError("unsupported or missing runner snapshot")
        tail = snapshot.get("tail")
        if not isinstance(tail, list):
            tail = []
            snapshot["tail"] = tail
        round_index = int(snapshot.get("round") or 0)
        assistant_content = str(snapshot.get("assistantContent") or "")
        seen_memory_ids = {
            str(value)
            for value in snapshot.get("seenMemoryIds", [])
            if isinstance(value, str)
        }
        used_memory_ids = {
            str(value)
            for value in snapshot.get("usedMemoryIds", [])
            if isinstance(value, str)
        }
        total_tool_calls = int(snapshot.get("toolCallCount") or 0)

        while round_index < DEFAULT_MAX_ROUNDS:
            payload, headers = self.provider_round(job, snapshot, round_index)
            # Use the same advisory budget metadata as foreground chat. Store notices
            # as assistant metadata only, never as model-facing messages.
            try:
                trace = json.loads(headers.get("x-veyr-context-estimate") or "{}")
                budget = trace.get("contextBudgetTokens")
                usage = payload.get("usage") or {}
                actual = usage.get("prompt_tokens") or usage.get("input_tokens")
                estimated = not isinstance(actual, (int, float)) or actual <= 0
                used = trace.get("inputTokensEstimate") if estimated else actual
                if isinstance(budget, (int, float)) and budget > 0 and isinstance(used, (int, float)) and used >= 0:
                    candidate = {
                        "inputTokens": int(used),
                        "budgetTokens": int(budget),
                        "knownMaxTokens": trace.get("knownMaxContextTokens"),
                        "estimated": estimated,
                        "outputTokens": usage.get("completion_tokens", usage.get("output_tokens")),
                        "previousInputTokens": snapshot.get("previousInputTokens"),
                    }
                    previous = snapshot.get("contextUsage")
                    if not isinstance(previous, dict) or previous.get("budgetTokens") != budget or used >= previous.get("inputTokens", 0):
                        snapshot["contextUsage"] = candidate
                if trace.get("summaryRefreshError"):
                    snapshot["summaryRefreshError"] = urllib.parse.unquote(trace["summaryRefreshError"])
            except (TypeError, ValueError, AttributeError):
                pass
            injected_header = (
                headers.get("x-veyr-memory-ids")
                or headers.get("X-Veyr-Memory-Ids")
                or ""
            )
            for memory_id in injected_header.split(","):
                normalized_memory_id = memory_id.strip()
                if normalized_memory_id:
                    # Automatic injection prevents same-turn duplicate tool results,
                    # but does not count as cross-turn "used" Memory.
                    seen_memory_ids.add(normalized_memory_id)
            choices = payload.get("choices")
            choice = choices[0] if isinstance(choices, list) and choices else {}
            message = choice.get("message") if isinstance(choice, dict) else {}
            if not isinstance(message, dict):
                message = {}
            visible = content_text(message.get("content"))
            if visible:
                assistant_content += visible
            tool_calls = message.get("tool_calls")
            if not isinstance(tool_calls, list) or not tool_calls:
                if not assistant_content.strip():
                    raise WorkerError("provider returned no visible assistant content")
                final_model = str(payload.get("model") or "") or None
                inline_directives = parse_inline_directives(assistant_content)
                inline_receipts = self.execute_inline_actions(
                    job,
                    snapshot,
                    inline_directives,
                    final_model,
                    round_index,
                )
                previous_pattern_state = snapshot.get("previousResponsePatternState")
                finish_reason = str(choice.get("finish_reason") or "") if isinstance(choice,dict) else ""
                native_finish = str(choice.get("native_finish_reason") or "") if isinstance(choice,dict) else ""
                truncated = bool(re.search(r"length|max[_ -]?tokens|max[_ -]?output[_ -]?tokens|token[_ -]?limit", finish_reason+" "+native_finish,re.I))
                blocked = bool(re.search(r"content[_ -]?filter|refusal|safety|blocked", finish_reason+" "+native_finish,re.I))
                visible_final = strip_internal_markup(assistant_content)
                affect_state, affect_diagnostic = detached_affect_meta(
                    assistant_content,
                    snapshot,
                    completed=bool(visible_final.strip() or any(d.get("type") == "sticker" for d in inline_directives))
                    and not truncated and not blocked
                    and (finish_reason or native_finish).strip().lower() in ("stop", "end_turn", "eos", "eos_token", "stop_sequence", "completed"),
                )
                saved_message_id = self.finalize(
                    job,
                    visible_final,
                    final_model,
                    headers,
                    {
                        **({"inlineDirectives": inline_directives} if inline_directives else {}),
                        **({"inlineActionReceipts": inline_receipts} if inline_receipts else {}),
                        "affectState": affect_state,
                        "affectDiagnostic": affect_diagnostic,
                        "finishReason": finish_reason,
                        "nativeFinishReason": native_finish,
                        "outputTruncated": truncated,
                        "outputBlocked": blocked,
                        **({"contextUsage": snapshot["contextUsage"]} if isinstance(snapshot.get("contextUsage"), dict) else {}),
                        **({"summaryRefreshError": snapshot["summaryRefreshError"]} if snapshot.get("summaryRefreshError") else {}),
                        **({"memoryIds": sorted(used_memory_ids)} if used_memory_ids else {}),
                        **(
                            {"responsePatternState": previous_pattern_state}
                            if isinstance(previous_pattern_state, dict)
                            else {}
                        ),
                    },
                )
                draft = snapshot.get("toolHistoryDraft")
                if saved_message_id and isinstance(draft,dict) and draft.get("calls") and not truncated and not blocked and finish_reason.lower() in ("stop","end_turn","eos","eos_token","stop_sequence","completed") and len(re.sub(r"\s","",visible_final)) >= 80:
                    try:
                        self.http.request("POST", f"{self.cfg.supabase_url}/functions/v1/veyr-tool-history", {"action":"append","sessionId":job["session_id"],"messageId":saved_message_id,"draft":draft}, timeout=3)
                    except Exception:
                        pass
                return

            normalized_calls = [
                call for call in tool_calls if isinstance(call, dict)
            ]
            total_tool_calls += len(normalized_calls)
            if total_tool_calls > DEFAULT_MAX_TOOL_CALLS:
                raise WorkerError("detached tool call limit reached")

            tail.append(
                {
                    "role": "assistant",
                    "content": visible,
                    "tool_calls": normalized_calls,
                }
            )
            for call in normalized_calls:
                call_id = str(call.get("id") or f"call_{round_index}_{uuid.uuid4()}")
                ok, text = self.execute_tool(
                    job, snapshot, call, seen_memory_ids, round_index
                )
                function = call.get("function")
                function_name = (
                    str(function.get("name") or "")
                    if isinstance(function, dict)
                    else ""
                )
                if isinstance(function,dict):
                    record_tool_history(snapshot,function_name,function.get("arguments"),ok,text)
                if ok and function_name == "search_memory":
                    try:
                        memory_payload = json.loads(text)
                        memory_items = (
                            memory_payload.get("items", [])
                            if isinstance(memory_payload, dict)
                            else []
                        )
                        for memory_item in memory_items if isinstance(memory_items, list) else []:
                            if not isinstance(memory_item, dict):
                                continue
                            memory_id = memory_item.get("memory_id")
                            if isinstance(memory_id, str) and memory_id:
                                used_memory_ids.add(memory_id)
                    except (TypeError, ValueError, json.JSONDecodeError):
                        pass
                tail.append(
                    {
                        "role": "tool",
                        "tool_call_id": call_id,
                        "content": text if text else ("操作完成" if ok else "工具执行失败"),
                    }
                )

            round_index += 1
            snapshot["round"] = round_index
            snapshot["assistantContent"] = assistant_content
            snapshot["seenMemoryIds"] = sorted(seen_memory_ids)
            snapshot["usedMemoryIds"] = sorted(used_memory_ids)
            snapshot["toolCallCount"] = total_tool_calls
            self.checkpoint(job, snapshot, assistant_content, round_index)

        raise WorkerError("detached tool round limit reached")

    def run(self) -> None:
        self.announce("online")
        self.heartbeat_thread.start()
        print(f"[veyr-chat-worker] online as {self.cfg.worker_id}")
        while not self.shutdown.is_set():
            try:
                job = self.claim()
            except Exception as exc:
                print(f"[claim] {exc}", file=sys.stderr)
                self.shutdown.wait(max(2.0, self.cfg.poll_seconds))
                continue
            if not job:
                self.shutdown.wait(self.cfg.poll_seconds)
                continue

            generation_id = str(job.get("generation_id") or "")
            claim_token = str(job.get("claim_token") or "")
            if not generation_id or not claim_token:
                print("[claim] invalid claim payload", file=sys.stderr)
                continue

            self.current_claim_cancelled.clear()
            with self.claim_lock:
                self.current_claim = (generation_id, claim_token)
            try:
                print(f"[job] start {generation_id}")
                self.process(job)
                print(f"[job] completed {generation_id}")
            except JobCancelled as exc:
                print(f"[job] cancelled {generation_id}: {exc}", file=sys.stderr)
                try:
                    self.finish(job, "cancelled", str(exc), 0)
                except Exception as finish_error:
                    print(f"[finish] {finish_error}", file=sys.stderr)
            except RetryLater as exc:
                print(f"[job] retry {generation_id}: {exc}", file=sys.stderr)
                try:
                    self.finish(job, "retry", str(exc), exc.delay)
                except Exception as finish_error:
                    print(f"[finish] {finish_error}", file=sys.stderr)
            except Exception as exc:
                print(f"[job] failed {generation_id}: {exc}", file=sys.stderr)
                try:
                    # A transient network failure gets one short queue retry; stable
                    # semantic/configuration failures remain visible as failed.
                    text = str(exc)
                    transient = any(
                        token in text.lower()
                        for token in ("timed out", "temporary", "connection", "network")
                    )
                    self.finish(
                        job,
                        "retry" if transient else "failed",
                        text,
                        8 if transient else 0,
                    )
                except Exception as finish_error:
                    print(f"[finish] {finish_error}", file=sys.stderr)
            finally:
                with self.claim_lock:
                    self.current_claim = None

        try:
            self.announce("offline")
        except Exception:
            pass


def main() -> None:
    cfg = Config.from_env()
    worker = DetachedWorker(cfg)

    def stop(_signum: int, _frame: Any) -> None:
        worker.shutdown.set()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    worker.run()


if __name__ == "__main__":
    main()
