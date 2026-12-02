import asyncio
import json
import hmac
import ipaddress
import os
import re
import socket
from collections import OrderedDict
from typing import Any, Literal
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from selectolax.parser import HTMLParser

APP_NAME = "Veyr Utility Gateway"
USER_AGENT = "VeyrGateway/0.1 (+private utility gateway)"
TOKEN = os.getenv("GATEWAY_TOKEN", "").strip()
TIMEOUT = httpx.Timeout(20.0, connect=10.0)
MAX_DOWNLOAD = 2_000_000
TRACKING_PREFIXES = ("utm_",)
TRACKING_KEYS = {
    "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid",
    "spm", "from", "share_source", "share_medium", "share_plat",
}
ALLOWED_MEDIAWIKI = {
    "lexicanum": "https://wh40k.lexicanum.com/mediawiki/api.php",
    "fanlore": "https://fanlore.org/w/api.php",
    "wiktionary": "https://en.wiktionary.org/w/api.php",
}

app = FastAPI(
    title=APP_NAME,
    version="0.3.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

MAX_REQUEST_BODY = 128_000
SECURITY_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}

@app.middleware("http")
async def security_middleware(request: Request, call_next):
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_REQUEST_BODY:
                return JSONResponse(
                    {"detail": "Request body too large"},
                    status_code=413,
                    headers=SECURITY_HEADERS,
                )
        except ValueError:
            return JSONResponse(
                {"detail": "Invalid Content-Length"},
                status_code=400,
                headers=SECURITY_HEADERS,
            )

    response = await call_next(request)
    for key, value in SECURITY_HEADERS.items():
        response.headers.setdefault(key, value)
    return response

MCP_TOOL_DEFINITIONS = [
    {
        "name": "gateway_search",
        "description": (
            "Low-cost structured research fan-out. Query selected public sources concurrently "
            "(Lexicanum, Fanlore, Wiktionary, OpenAlex, Crossref) and return source text/metadata "
            "without LLM summarization. Community wiki/fandom sources are navigation evidence, "
            "not automatic primary authority."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "minLength": 1, "maxLength": 300},
                "sources": {
                    "type": "array",
                    "items": {"type": "string", "enum": ["lexicanum", "fanlore", "wiktionary", "openalex", "crossref"]},
                    "maxItems": 5,
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 10, "default": 4},
            },
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "gateway_fetch",
        "description": (
            "Read one public HTTP(S) page cheaply. Strips navigation/scripts and returns cleaned original "
            "text, or query-matched original passages when query is supplied. No LLM summary is generated."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "minLength": 8},
                "query": {"type": "string", "maxLength": 500},
                "max_chars": {"type": "integer", "minimum": 1000, "maximum": 30000, "default": 12000},
                "passage_chars": {"type": "integer", "minimum": 500, "maximum": 4000, "default": 1800},
                "max_passages": {"type": "integer", "minimum": 1, "maximum": 12, "default": 6},
            },
            "required": ["url"],
            "additionalProperties": False,
        },
    },
    {
        "name": "gateway_resolve",
        "description": "Expand a public URL, remove common tracking parameters, follow redirects, and return its canonical URL when present.",
        "inputSchema": {
            "type": "object",
            "properties": {"url": {"type": "string", "minLength": 8}},
            "required": ["url"],
            "additionalProperties": False,
        },
    },
    {
        "name": "gateway_source",
        "description": (
            "Query one structured source directly. Sources: lexicanum/fanlore/wiktionary/openalex/crossref. "
            "Useful when the desired source is already known and broad web discovery would waste tokens."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "source": {"type": "string", "enum": ["lexicanum", "fanlore", "wiktionary", "openalex", "crossref"]},
                "query": {"type": "string", "minLength": 1, "maxLength": 300},
                "limit": {"type": "integer", "minimum": 1, "maximum": 10, "default": 5},
            },
            "required": ["source", "query"],
            "additionalProperties": False,
        },
    },
]

_cache: OrderedDict[str, Any] = OrderedDict()
CACHE_MAX = 128


class FetchRequest(BaseModel):
    url: str
    query: str | None = None
    max_chars: int = Field(default=12000, ge=1000, le=30000)
    passage_chars: int = Field(default=1800, ge=500, le=4000)
    max_passages: int = Field(default=6, ge=1, le=12)


class ResolveRequest(BaseModel):
    url: str


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=300)
    sources: list[Literal["lexicanum", "fanlore", "wiktionary", "openalex", "crossref"]] = Field(
        default_factory=lambda: ["lexicanum", "fanlore", "openalex", "crossref"]
    )
    limit: int = Field(default=4, ge=1, le=10)


class MediaWikiRequest(BaseModel):
    source: Literal["lexicanum", "fanlore", "wiktionary"]
    query: str = Field(min_length=1, max_length=300)
    limit: int = Field(default=5, ge=1, le=10)


class AcademicRequest(BaseModel):
    query: str = Field(min_length=1, max_length=300)
    limit: int = Field(default=5, ge=1, le=10)


def auth(authorization: str | None = Header(default=None)) -> None:
    if not TOKEN:
        raise HTTPException(503, "GATEWAY_TOKEN is not configured")
    supplied = authorization or ""
    expected = f"Bearer {TOKEN}"
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(401, "Unauthorized")


def _cache_get(key: str):
    if key not in _cache:
        return None
    value = _cache.pop(key)
    _cache[key] = value
    return value


def _cache_put(key: str, value: Any):
    _cache[key] = value
    _cache.move_to_end(key)
    while len(_cache) > CACHE_MAX:
        _cache.popitem(last=False)


def _validate_public_url(url: str) -> str:
    try:
        parts = urlsplit(url.strip())
    except Exception as exc:
        raise HTTPException(400, f"Invalid URL: {exc}")
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise HTTPException(400, "Only public http/https URLs are supported")
    if parts.username or parts.password:
        raise HTTPException(400, "URLs with embedded credentials are not supported")
    host = parts.hostname.lower().rstrip(".")
    if host in {"localhost", "localhost.localdomain"}:
        raise HTTPException(400, "Local addresses are blocked")
    try:
        infos = socket.getaddrinfo(host, parts.port or (443 if parts.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise HTTPException(400, "Hostname could not be resolved")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            raise HTTPException(400, "Private or non-public network targets are blocked")
    return urlunsplit(parts)


def _strip_tracking(url: str) -> str:
    parts = urlsplit(url)
    clean = []
    for k, v in parse_qsl(parts.query, keep_blank_values=True):
        lk = k.lower()
        if lk in TRACKING_KEYS or any(lk.startswith(p) for p in TRACKING_PREFIXES):
            continue
        clean.append((k, v))
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(clean, doseq=True), ""))


async def _request_public(url: str, method: str = "GET", max_redirects: int = 5) -> httpx.Response:
    current = _validate_public_url(url)
    async with httpx.AsyncClient(
        timeout=TIMEOUT,
        headers={"User-Agent": USER_AGENT},
        follow_redirects=False,
        trust_env=False,
    ) as client:
        for _ in range(max_redirects + 1):
            resp = await client.request(method, current)
            if resp.status_code in {301, 302, 303, 307, 308} and resp.headers.get("location"):
                current = _validate_public_url(urljoin(current, resp.headers["location"]))
                continue
            return resp
    raise HTTPException(508, "Too many redirects")


def _html_to_text(html: str) -> tuple[str, str | None]:
    tree = HTMLParser(html)
    canonical = None
    canon = tree.css_first('link[rel="canonical"]')
    if canon and canon.attributes.get("href"):
        canonical = canon.attributes["href"]
    for selector in ["script", "style", "noscript", "svg", "nav", "footer", "header", "aside", "form"]:
        for node in tree.css(selector):
            node.decompose()
    root = tree.css_first("article") or tree.css_first("main") or tree.body or tree.root
    text = root.text(separator="\n", strip=True) if root else ""
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    text = "\n".join(line for line in lines if line)
    return text, canonical


def _passages(text: str, query: str, passage_chars: int, max_passages: int) -> list[str]:
    terms = [t.lower() for t in re.findall(r"[\w\-']+", query, flags=re.UNICODE) if len(t) > 1]
    if not terms:
        return [text[: passage_chars * max_passages]] if text else []
    blocks = [b.strip() for b in re.split(r"\n+", text) if b.strip()]
    scored = []
    for i, block in enumerate(blocks):
        low = block.lower()
        score = sum(low.count(t) for t in terms)
        if score:
            context = "\n".join(blocks[max(0, i - 1): min(len(blocks), i + 2)])
            scored.append((score, i, context[:passage_chars]))
    scored.sort(key=lambda x: (-x[0], x[1]))
    seen, out = set(), []
    for _, _, p in scored:
        key = p[:160]
        if key in seen:
            continue
        seen.add(key)
        out.append(p)
        if len(out) >= max_passages:
            break
    return out


async def mediawiki_search(source: str, query: str, limit: int) -> dict[str, Any]:
    api = ALLOWED_MEDIAWIKI[source]
    cache_key = f"mw:{source}:{query}:{limit}"
    if cached := _cache_get(cache_key):
        return {**cached, "cached": True}
    params = {
        "action": "query", "format": "json", "generator": "search", "gsrsearch": query,
        "gsrlimit": str(limit), "prop": "extracts|info", "explaintext": "1", "exchars": "3500",
        "inprop": "url", "redirects": "1",
    }
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}, trust_env=False) as client:
        r = await client.get(api, params=params)
        r.raise_for_status()
        data = r.json()
    pages = list((data.get("query") or {}).get("pages", {}).values())
    pages.sort(key=lambda p: p.get("index", 999999))
    result = {
        "source": source,
        "results": [{
            "title": p.get("title"),
            "url": p.get("fullurl"),
            "pageid": p.get("pageid"),
            "extract": p.get("extract", ""),
        } for p in pages],
        "cached": False,
    }
    _cache_put(cache_key, result)
    return result


def _abstract_from_inverted(index: dict[str, list[int]] | None) -> str | None:
    if not index:
        return None
    positions = []
    for word, poss in index.items():
        for pos in poss:
            positions.append((pos, word))
    positions.sort()
    return " ".join(word for _, word in positions)


async def openalex_search(query: str, limit: int) -> dict[str, Any]:
    cache_key = f"oa:{query}:{limit}"
    if cached := _cache_get(cache_key):
        return {**cached, "cached": True}
    params = {"search": query, "per-page": str(limit)}
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}, trust_env=False) as client:
        r = await client.get("https://api.openalex.org/works", params=params)
        r.raise_for_status()
        data = r.json()
    results = []
    for w in data.get("results", []):
        primary = w.get("primary_location") or {}
        source = primary.get("source") or {}
        results.append({
            "title": w.get("title"), "year": w.get("publication_year"), "doi": w.get("doi"),
            "openalex_id": w.get("id"), "cited_by_count": w.get("cited_by_count"),
            "source": source.get("display_name"), "landing_page": primary.get("landing_page_url"),
            "abstract": _abstract_from_inverted(w.get("abstract_inverted_index")),
        })
    result = {"source": "openalex", "results": results, "cached": False}
    _cache_put(cache_key, result)
    return result


async def crossref_search(query: str, limit: int) -> dict[str, Any]:
    cache_key = f"cr:{query}:{limit}"
    if cached := _cache_get(cache_key):
        return {**cached, "cached": True}
    params = {"query.bibliographic": query, "rows": str(limit), "select": "DOI,title,author,published,URL,container-title,type,abstract"}
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}, trust_env=False) as client:
        r = await client.get("https://api.crossref.org/works", params=params)
        r.raise_for_status()
        data = r.json()
    results = []
    for item in (data.get("message") or {}).get("items", []):
        authors = []
        for a in item.get("author", [])[:8]:
            name = " ".join(x for x in [a.get("given"), a.get("family")] if x)
            if name:
                authors.append(name)
        results.append({
            "title": (item.get("title") or [None])[0], "doi": item.get("DOI"), "url": item.get("URL"),
            "type": item.get("type"), "container": (item.get("container-title") or [None])[0],
            "authors": authors, "published": item.get("published"), "abstract": item.get("abstract"),
        })
    result = {"source": "crossref", "results": results, "cached": False}
    _cache_put(cache_key, result)
    return result


@app.get("/")
async def root():
    return {
        "ok": True,
        "service": APP_NAME,
        "mcp_endpoint": "/mcp",
        "health": "/healthz",
        "token_configured": bool(TOKEN),
        "token_length_ok": len(TOKEN) >= 32,
    }


@app.get("/healthz")
async def healthz():
    return {
        "ok": True,
        "service": APP_NAME,
        "mcp_endpoint": "/mcp",
        "token_configured": bool(TOKEN),
        "token_length_ok": len(TOKEN) >= 32,
    }


@app.post("/resolve", dependencies=[Depends(auth)])
async def resolve(req: ResolveRequest):
    initial = _strip_tracking(_validate_public_url(req.url))
    resp = await _request_public(initial, method="GET")
    final = _strip_tracking(str(resp.url))
    canonical = None
    if "text/html" in resp.headers.get("content-type", "") and len(resp.content) <= MAX_DOWNLOAD:
        _, canonical = _html_to_text(resp.text)
        if canonical:
            canonical = _strip_tracking(urljoin(final, canonical))
    return {"input": req.url, "normalized": initial, "final": final, "canonical": canonical or final, "status": resp.status_code}


@app.post("/fetch", dependencies=[Depends(auth)])
async def fetch(req: FetchRequest):
    url = _strip_tracking(_validate_public_url(req.url))
    cache_key = f"fetch:{url}"
    cached = _cache_get(cache_key)
    cache_hit = cached is not None
    if cached is None:
        resp = await _request_public(url)
        if resp.status_code >= 400:
            raise HTTPException(resp.status_code, f"Upstream returned HTTP {resp.status_code}")
        if len(resp.content) > MAX_DOWNLOAD:
            raise HTTPException(413, "Page is too large for the lightweight gateway")
        ctype = resp.headers.get("content-type", "")
        if "text/html" not in ctype and not ctype.startswith("text/"):
            raise HTTPException(415, f"Unsupported content type: {ctype}")
        if "text/html" in ctype:
            text, canonical = _html_to_text(resp.text)
            canonical = urljoin(str(resp.url), canonical) if canonical else str(resp.url)
        else:
            text, canonical = resp.text, str(resp.url)
        cached = {"url": str(resp.url), "canonical": _strip_tracking(canonical), "text": text}
        _cache_put(cache_key, cached)
    text = cached["text"]
    result = {
        "url": cached["url"], "canonical": cached["canonical"], "cleaned_chars": len(text),
        "cached": cache_hit,
    }
    if req.query:
        result["query"] = req.query
        result["passages"] = _passages(text, req.query, req.passage_chars, req.max_passages)
    else:
        result["text"] = text[:req.max_chars]
        result["truncated"] = len(text) > req.max_chars
    return result


@app.post("/source/mediawiki", dependencies=[Depends(auth)])
async def source_mediawiki(req: MediaWikiRequest):
    return await mediawiki_search(req.source, req.query, req.limit)


@app.post("/source/openalex", dependencies=[Depends(auth)])
async def source_openalex(req: AcademicRequest):
    return await openalex_search(req.query, req.limit)


@app.post("/source/crossref", dependencies=[Depends(auth)])
async def source_crossref(req: AcademicRequest):
    return await crossref_search(req.query, req.limit)


@app.post("/search", dependencies=[Depends(auth)])
async def search(req: SearchRequest):
    calls = []
    names = []
    for source in req.sources:
        names.append(source)
        if source in ALLOWED_MEDIAWIKI:
            calls.append(mediawiki_search(source, req.query, req.limit))
        elif source == "openalex":
            calls.append(openalex_search(req.query, req.limit))
        elif source == "crossref":
            calls.append(crossref_search(req.query, req.limit))
    raw = await asyncio.gather(*calls, return_exceptions=True)
    out = {}
    for name, item in zip(names, raw):
        if isinstance(item, Exception):
            out[name] = {"error": str(item)}
        else:
            out[name] = item
    return {"query": req.query, "sources": out}


def _jsonrpc_result(request_id: Any, result: dict[str, Any]) -> JSONResponse:
    return JSONResponse({"jsonrpc": "2.0", "id": request_id, "result": result})


def _jsonrpc_error(request_id: Any, code: int, message: str) -> JSONResponse:
    return JSONResponse({"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}})


def _mcp_content(payload: Any, is_error: bool = False) -> dict[str, Any]:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), default=str)
    return {"content": [{"type": "text", "text": text}], "isError": is_error}


async def _call_gateway_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    if name == "gateway_search":
        req = SearchRequest(**arguments)
        return await search(req)
    if name == "gateway_fetch":
        req = FetchRequest(**arguments)
        return await fetch(req)
    if name == "gateway_resolve":
        req = ResolveRequest(**arguments)
        return await resolve(req)
    if name == "gateway_source":
        source = str(arguments.get("source", "")).strip().lower()
        query = str(arguments.get("query", "")).strip()
        limit = max(1, min(int(arguments.get("limit", 5)), 10))
        if not query:
            raise ValueError("query is required")
        if source in ALLOWED_MEDIAWIKI:
            return await mediawiki_search(source, query, limit)
        if source == "openalex":
            return await openalex_search(query, limit)
        if source == "crossref":
            return await crossref_search(query, limit)
        raise ValueError("unsupported source")
    raise ValueError(f"unknown tool: {name}")


@app.post("/mcp")
@app.post("/mcp/")
async def mcp_endpoint(request: Request, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        raw_body = await request.body()
        if len(raw_body) > MAX_REQUEST_BODY:
            return JSONResponse(
                {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Request body too large"}},
                status_code=413,
            )
        envelope = json.loads(raw_body)
    except Exception:
        return _jsonrpc_error(None, -32700, "Parse error")
    if not isinstance(envelope, dict):
        return _jsonrpc_error(None, -32600, "Invalid Request")

    request_id = envelope.get("id")
    method = envelope.get("method")

    if method == "initialize":
        return _jsonrpc_result(request_id, {
            "protocolVersion": "2025-11-25",
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": APP_NAME, "version": "0.2.1"},
        })

    if method == "notifications/initialized":
        return Response(status_code=202)

    if method == "ping":
        return _jsonrpc_result(request_id, {})

    if method == "tools/list":
        return _jsonrpc_result(request_id, {"tools": MCP_TOOL_DEFINITIONS})

    if method == "tools/call":
        params = envelope.get("params")
        if not isinstance(params, dict):
            return _jsonrpc_error(request_id, -32602, "Invalid params")
        name = params.get("name")
        arguments = params.get("arguments") or {}
        if not isinstance(name, str) or not isinstance(arguments, dict):
            return _jsonrpc_error(request_id, -32602, "Invalid tool call")
        try:
            payload = await _call_gateway_tool(name, arguments)
            return _jsonrpc_result(request_id, _mcp_content(payload))
        except Exception as exc:
            return _jsonrpc_result(request_id, _mcp_content({"error": str(exc)}, is_error=True))

    return _jsonrpc_error(request_id, -32601, "Method not found")
