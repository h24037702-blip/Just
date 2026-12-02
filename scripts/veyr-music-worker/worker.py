#!/usr/bin/env python3
"""
Veyr Music Worker for Windows/Linux.

This worker does not hard-code a private ncm-cli invocation.
It polls Veyr's existing Supabase music queues and delegates Netease-specific
work to local command adapters configured in worker.env.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
ENV_PATH = ROOT / "worker.env"


def load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if value and value[0:1] == value[-1:] and value[0] in {"'", '"'}:
            value = value[1:-1]
        os.environ.setdefault(key, value)


load_env_file(ENV_PATH)


def required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"缺少 {name}。请打开 {ENV_PATH.name} 按手册填写。")
    return value


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_now() -> str:
    return utc_now().isoformat().replace("+00:00", "Z")


def compact_error(error: BaseException) -> str:
    return str(error).replace("\r", " ").replace("\n", " ").strip()[:900]


@dataclass
class Config:
    supabase_url: str
    service_role_key: str
    search_command: str
    track_command: str
    sync_command: str
    poll_seconds: float
    batch_size: int

    @classmethod
    def from_env(cls) -> "Config":
        return cls(
            supabase_url=required_env("SUPABASE_URL").rstrip("/"),
            service_role_key=required_env("SUPABASE_SERVICE_ROLE_KEY"),
            search_command=os.environ.get("VEYR_NCM_SEARCH_COMMAND", "").strip(),
            track_command=os.environ.get("VEYR_NCM_TRACK_COMMAND", "").strip(),
            sync_command=os.environ.get("VEYR_NCM_SYNC_COMMAND", "").strip(),
            poll_seconds=max(2.0, float(os.environ.get("VEYR_MUSIC_POLL_SECONDS", "5"))),
            batch_size=max(1, min(20, int(os.environ.get("VEYR_MUSIC_BATCH_SIZE", "8")))),
        )


class SupabaseRest:
    def __init__(self, config: Config):
        self.base = f"{config.supabase_url}/rest/v1"
        self.key = config.service_role_key

    def request(self, method: str, path: str, *, query=None, body=None, prefer=None):
        url = f"{self.base}/{path.lstrip('/')}"
        if query:
            url += "?" + urllib.parse.urlencode(query, safe="(),.*:-")
        payload = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Accept": "application/json",
        }
        if payload is not None:
            headers["Content-Type"] = "application/json"
        if prefer:
            headers["Prefer"] = prefer
        request = urllib.request.Request(url, data=payload, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                text = response.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace")
            raise RuntimeError(f"Supabase HTTP {error.code}: {text[:500]}") from error
        return json.loads(text) if text.strip() else None

    def select(self, table: str, query: dict[str, str]) -> list[dict[str, Any]]:
        result = self.request("GET", table, query=query)
        return result if isinstance(result, list) else []

    def patch(self, table: str, filters: dict[str, str], body: dict[str, Any]) -> None:
        self.request("PATCH", table, query=dict(filters), body=body, prefer="return=minimal")


def run_adapter(
    command: str,
    *,
    env_values: dict[str, Any] | None = None,
    stdin_payload: Any | None = None,
) -> Any:
    if not command:
        raise RuntimeError("对应的网易云 adapter 命令还没有配置")
    env = os.environ.copy()
    for key, value in (env_values or {}).items():
        env[str(key)] = str(value)
    completed = subprocess.run(
        command,
        input=None if stdin_payload is None else json.dumps(stdin_payload, ensure_ascii=False),
        text=True,
        capture_output=True,
        timeout=45,
        shell=True,
        cwd=str(ROOT),
        env=env,
    )
    if completed.returncode != 0:
        stderr = completed.stderr.strip() or completed.stdout.strip()
        raise RuntimeError(f"adapter 退出码 {completed.returncode}: {stderr[:700]}")
    output = completed.stdout.strip()
    if not output:
        raise RuntimeError("adapter 没有输出 JSON")
    try:
        return json.loads(output)
    except json.JSONDecodeError as error:
        raise RuntimeError(f"adapter 输出不是 JSON: {output[:500]}") from error

def normalize_search_results(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        raise RuntimeError("搜歌 adapter 必须输出 JSON 数组")
    results = []
    for item in value[:50]:
        if not isinstance(item, dict):
            continue
        try:
            song_id = int(item.get("song_id"))
        except (TypeError, ValueError):
            continue
        title = str(item.get("title") or "").strip()
        if song_id <= 0 or not title:
            continue
        row = {
            "song_id": song_id,
            "title": title[:200],
            "artists": str(item.get("artists") or "")[:300] or None,
            "album": str(item.get("album") or "")[:200] or None,
            "cover_url": str(item.get("cover_url") or "")[:1000] or None,
            "duration_ms": int(item["duration_ms"]) if str(item.get("duration_ms") or "").isdigit() else None,
            "visible": item.get("visible") is not False,
        }
        encrypted_id = str(item.get("encrypted_id") or "").strip()
        if encrypted_id:
            row["encrypted_id"] = encrypted_id[:32]
        results.append(row)
    return results


def handle_search_requests(db: SupabaseRest, config: Config) -> int:
    rows = db.select("music_search_requests", {
        "select": "id,query,status,created_at",
        "status": "eq.pending",
        "order": "created_at.asc",
        "limit": str(config.batch_size),
    })
    handled = 0
    for row in rows:
        request_id = str(row.get("id") or "")
        query_text = str(row.get("query") or "").strip()
        if not request_id or not query_text:
            continue
        handled += 1
        try:
            raw = run_adapter(
                config.search_command,
                env_values={"VEYR_QUERY": query_text},
            )
            results = normalize_search_results(raw)
            db.patch("music_search_requests", {
                "id": f"eq.{request_id}",
                "status": "eq.pending",
            }, {
                "status": "done",
                "results": results,
                "error": None,
                "resolved_at": iso_now(),
            })
            print(f"[search] {query_text!r} -> {len(results)} results")
        except Exception as error:
            db.patch("music_search_requests", {
                "id": f"eq.{request_id}",
                "status": "eq.pending",
            }, {
                "status": "failed",
                "error": compact_error(error),
                "resolved_at": iso_now(),
            })
            print(f"[search] failed {query_text!r}: {compact_error(error)}", file=sys.stderr)
    return handled


def normalize_track_result(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("取播放地址 adapter 必须输出 JSON 对象")
    status = str(value.get("status") or "ready").strip().lower()
    if status not in {"ready", "unavailable", "failed"}:
        raise RuntimeError("track status 只能是 ready / unavailable / failed")
    if status == "ready":
        play_url = str(value.get("play_url") or "").strip()
        if not play_url:
            raise RuntimeError("status=ready 时必须提供 play_url")
        expires_at = str(value.get("url_expires_at") or "").strip()
        if not expires_at:
            expires_seconds = int(value.get("expires_in_seconds") or 600)
            expires_at = (utc_now() + timedelta(seconds=max(60, expires_seconds))).isoformat().replace("+00:00", "Z")
        return {
            "status": "ready",
            "play_url": play_url[:2000],
            "url_expires_at": expires_at,
            "quality": str(value.get("quality") or "")[:40] or None,
            "lyric": str(value.get("lyric") or "")[:50000] or None,
            "translated_lyric": str(value.get("translated_lyric") or "")[:50000] or None,
            "error": None,
            "resolved_at": iso_now(),
        }
    return {
        "status": status,
        "play_url": None,
        "url_expires_at": None,
        "quality": str(value.get("quality") or "")[:40] or None,
        "lyric": str(value.get("lyric") or "")[:50000] or None,
        "translated_lyric": str(value.get("translated_lyric") or "")[:50000] or None,
        "error": str(value.get("error") or status)[:1000],
        "resolved_at": iso_now(),
    }


def handle_track_requests(db: SupabaseRest, config: Config) -> int:
    rows = db.select("music_tracks", {
        "select": "user_id,song_id,status,attempts,requested_at",
        "status": "eq.pending",
        "order": "requested_at.asc",
        "limit": str(config.batch_size),
    })
    handled = 0
    for row in rows:
        try:
            song_id = int(row.get("song_id"))
        except (TypeError, ValueError):
            continue
        handled += 1
        user_id = str(row.get("user_id") or "")
        if not user_id:
            continue
        attempts = int(row.get("attempts") or 0) + 1
        try:
            raw = run_adapter(
                config.track_command,
                env_values={"VEYR_SONG_ID": song_id},
            )
            patch = normalize_track_result(raw)
            patch["attempts"] = attempts
            db.patch("music_tracks", {
                "user_id": f"eq.{user_id}",
                "song_id": f"eq.{song_id}",
                "status": "eq.pending",
            }, patch)
            print(f"[track] {song_id} -> {patch['status']}")
        except Exception as error:
            db.patch("music_tracks", {
                "user_id": f"eq.{user_id}",
                "song_id": f"eq.{song_id}",
                "status": "eq.pending",
            }, {
                "status": "failed",
                "play_url": None,
                "url_expires_at": None,
                "error": compact_error(error),
                "attempts": attempts,
                "resolved_at": iso_now(),
            })
            print(f"[track] failed {song_id}: {compact_error(error)}", file=sys.stderr)
    return handled


def handle_playlist_sync(db: SupabaseRest, config: Config) -> int:
    if not config.sync_command:
        return 0
    rows = db.select("music_song_picks", {
        "select": "id,song_id,encrypted_id,title,artists,status,playlist_sync_status",
        "playlist_sync_status": "eq.pending",
        "order": "created_at.asc",
        "limit": str(config.batch_size),
    })
    handled = 0
    for row in rows:
        pick_id = str(row.get("id") or "")
        if not pick_id:
            continue
        handled += 1
        try:
            run_adapter(
                config.sync_command,
                env_values={
                    "VEYR_SONG_ID": row.get("song_id"),
                    "VEYR_PICK_STATUS": row.get("status"),
                },
                stdin_payload=row,
            )
            db.patch("music_song_picks", {
                "id": f"eq.{pick_id}",
                "playlist_sync_status": "eq.pending",
            }, {
                "playlist_sync_status": "synced",
                "playlist_synced_at": iso_now(),
                "sync_error": None,
            })
            print(f"[sync] {row.get('title') or row.get('song_id')} -> synced")
        except Exception as error:
            db.patch("music_song_picks", {
                "id": f"eq.{pick_id}",
                "playlist_sync_status": "eq.pending",
            }, {
                "playlist_sync_status": "failed",
                "sync_error": compact_error(error),
            })
            print(f"[sync] failed {pick_id}: {compact_error(error)}", file=sys.stderr)
    return handled


def main() -> int:
    try:
        config = Config.from_env()
    except Exception as error:
        print(f"[config] {error}", file=sys.stderr)
        return 2

    db = SupabaseRest(config)
    print("Veyr Music Worker 已启动。Ctrl+C 可退出。")
    print(f"轮询间隔：{config.poll_seconds:g} 秒；批次：{config.batch_size}")
    print("搜歌 adapter：" + ("已配置" if config.search_command else "未配置"))
    print("播放地址 adapter：" + ("已配置" if config.track_command else "未配置"))
    print("歌单同步 adapter：" + ("已配置" if config.sync_command else "未配置（可选）"))

    try:
        while True:
            handled = 0
            if config.search_command:
                handled += handle_search_requests(db, config)
            if config.track_command:
                handled += handle_track_requests(db, config)
            if config.sync_command:
                handled += handle_playlist_sync(db, config)
            if handled == 0:
                time.sleep(config.poll_seconds)
    except KeyboardInterrupt:
        print("\nVeyr Music Worker 已停止。")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
