"""Loopback-only Admin API routes for the Obsidian Vault knowledge base."""

import asyncio
import contextlib
import html
import re
import uuid
from pathlib import Path
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from uni_claude.api.admin_cache import attach_admin_no_store
from uni_claude.api.admin_security import require_loopback_admin
from uni_claude.api.dependencies import get_services
from uni_claude.api.ports import ApiServices
from uni_claude.core.json_types import JsonObject
from uni_claude.harnesses.obsidian_vault import (
    ObsidianConfig,
    build_obsidian_context_block,
    import_gemini_brain,
    list_vault_notes,
    load_obsidian_config,
    read_vault_note,
    save_obsidian_config,
    save_vault_note,
    search_vault_notes,
    seed_starter_knowledge_base,
    vault_graph,
    vault_status,
)

router = APIRouter()


def _no_store(payload: JsonObject) -> JSONResponse:
    response = JSONResponse(content=payload)
    attach_admin_no_store(response, path="/admin/api/obsidian")
    return response


class ObsidianConfigPayload(BaseModel):
    enabled: bool | None = None
    vault_path: str | None = None
    include_folders: list[str] | None = None
    exclude_folders: list[str] | None = None
    exclude_tags: list[str] | None = None
    max_injected_notes: int | None = Field(default=None, ge=1, le=8)
    max_context_chars: int | None = Field(default=None, ge=500, le=16000)
    min_relevance_score: float | None = Field(default=None, ge=0.1, le=20.0)
    save_memories_folder: str | None = None
    inject_mode: str | None = None
    ai_instructions: str | None = None
    compact_mode: bool | None = None


class ObsidianSearchPayload(BaseModel):
    query: str = ""
    top_k: int | None = Field(default=None, ge=1, le=12)


class ObsidianSaveNotePayload(BaseModel):
    title: str
    content: str
    folder: str | None = None
    tags: list[str] = Field(default_factory=list)


class ObsidianResearchPayload(BaseModel):
    query: str
    mode: str = "fast"
    source_scope: str = "web"
    folder: str | None = None
    tags: list[str] = Field(default_factory=list)


class ObsidianUrlSourcePayload(BaseModel):
    url: str
    summarize: bool = True
    folder: str | None = None
    tags: list[str] = Field(default_factory=list)


class ObsidianTextSourcePayload(BaseModel):
    title: str | None = None
    content: str
    kind: str = "copied_text"
    summarize: bool = False
    folder: str | None = None
    tags: list[str] = Field(default_factory=list)


_SCRIPT_STYLE_RE = re.compile(
    r"<(script|style|noscript|svg)[^>]*>.*?</\1>", re.DOTALL | re.IGNORECASE
)
_TAG_STRIP_RE = re.compile(r"<[^>]+>")
_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.DOTALL | re.IGNORECASE)
_WS_RE = re.compile(r"\s+")


_MD_CHARS_RE = re.compile(r"[`*_~]+")
_NON_TITLE_PREFIX_RE = re.compile(r"^[^A-Za-z0-9]+")


def _clean_note_title(raw: str, fallback: str) -> str:
    cleaned = _MD_CHARS_RE.sub("", raw.strip())
    cleaned = _NON_TITLE_PREFIX_RE.sub("", cleaned).strip()
    cleaned = _WS_RE.sub(" ", cleaned)
    if len(cleaned) < 3:
        return fallback[:72].strip()
    return cleaned[:72].strip()


def _related_wikilinks(query: str, *, exclude_title: str = "") -> list[str]:
    hits = search_vault_notes(query, top_k=5, min_score=2.0)
    links: list[str] = []
    exc = exclude_title.strip().lower()
    for hit in hits:
        title = str(hit.get("title", "")).strip()
        if title and title.lower() != exc and title not in links:
            links.append(title)
        if len(links) >= 4:
            break
    return links


def _wire_into_vault(
    new_title: str,
    related_titles: list[str],
    *,
    source_kind: str = "source",
) -> list[str]:
    """Bidirectionally wire a newly added source into Sources Index and related notes."""
    cfg = load_obsidian_config()
    if not cfg.vault_path:
        return []
    root = Path(cfg.vault_path)
    if not root.is_dir():
        return []

    wired: list[str] = []
    link_token = f"[[{new_title}]]"

    # 1. Keep Sources/Sources Index.md updated as a live Map of Content.
    index_path = root / "Sources" / "Sources Index.md"
    try:
        index_path.parent.mkdir(parents=True, exist_ok=True)
        if index_path.exists():
            idx_text = index_path.read_text(encoding="utf-8", errors="ignore")
        else:
            idx_text = (
                "---\ntags:\n  - moc\n  - sources\n---\n\n"
                "# Sources Index\n\n"
                "Auto-maintained hub connecting AI-researched notes, web captures, and uploaded files.\n\n"
            )
        if link_token not in idx_text:
            rel_str = (
                " · ".join(f"[[{t}]]" for t in related_titles[:3])
                if related_titles
                else ""
            )
            suffix = f" — linked to {rel_str}" if rel_str else ""
            entry = f"- {link_token} `{source_kind}`{suffix}\n"
            if not idx_text.endswith("\n"):
                idx_text += "\n"
            index_path.write_text(idx_text + entry, encoding="utf-8")
            wired.append("Sources Index")
    except OSError:
        pass

    # 2. Add idempotent backlinks to matched existing notes.
    if not related_titles:
        return wired

    wanted = {t.lower(): t for t in related_titles if t.lower() != new_title.lower()}
    candidates: list[JsonObject] = []
    with contextlib.suppress(OSError):
        candidates = list_vault_notes(limit=400)

    for meta in candidates:
        title = str(meta.get("title", "")).strip()
        rel_path = str(meta.get("path", "")).strip()
        if not title or not rel_path or title.lower() not in wanted:
            continue
        if rel_path.replace("\\", "/") == "Sources/Sources Index.md":
            continue
        note_path = root / rel_path
        try:
            resolved = note_path.resolve()
            if root.resolve() not in resolved.parents or not resolved.is_file():
                continue
            text = resolved.read_text(encoding="utf-8", errors="ignore")
            if link_token in text:
                wired.append(title)
                continue
            if "Related:" in text:
                updated = re.sub(
                    r"(Related:\s*[^\n]+)",
                    lambda m: f"{m.group(1).rstrip()} · {link_token}",
                    text,
                    count=1,
                )
            else:
                sep = "" if text.endswith("\n\n") else ("\n" if text.endswith("\n") else "\n\n")
                updated = f"{text}{sep}---\nRelated: {link_token}\n"
            resolved.write_text(updated, encoding="utf-8")
            wired.append(title)
        except OSError:
            continue
    return wired


async def _synthesize_with_ai(
    services: ApiServices,
    prompt: str,
    *,
    deep: bool | None = None,
) -> tuple[str, str]:
    import json

    from uni_claude.api.handlers.chat import ChatHandler
    from uni_claude.application.routing import ModelRouter
    from uni_claude.core.chat_completions.request import ChatRequest

    is_deep = (
        deep if deep is not None else "deep" in prompt[:120].lower()
    )
    lease = await services.requests.acquire()
    try:
        settings = lease.settings
        if is_deep:
            raw_candidates = [
                settings.model_opus,
                settings.model_fable,
                "groq/qwen/qwen3.8-27b",
                "gemini/gemini-2.5-flash-lite",
                "nvidia_nim/qwen/qwen4-35b-a3b",
                settings.model_sonnet,
                settings.model,
            ]
        else:
            raw_candidates = [
                "groq/qwen/qwen3.8-27b",
                "gemini/gemini-2.5-flash-lite",
                "groq/openai/gpt-oss-20b",
                settings.model_fable,
                settings.model_haiku,
                "nvidia_nim/qwen/qwen4-35b-a3b",
                settings.model_sonnet,
                settings.model,
            ]
        candidates = list(dict.fromkeys(m for m in raw_candidates if m))
        handler = ChatHandler(
            settings,
            lambda p, kn: lease.resolve_provider(p, kn),
            generation_id=lease.generation_id,
            model_router=ModelRouter(settings),
        )
        per_timeout = 35.0 if is_deep else 18.0
        max_tokens = 3200 if is_deep else 1800
        effort = "low" if is_deep else "none"
        last_err = "All AI candidates returned empty content."

        for model_ref in candidates:
            req = ChatRequest.model_validate(
                {
                    "model": model_ref,
                    "messages": [
                        {
                            "role": "system",
                            "content": (
                                "You are a concise technical knowledge-base writer. "
                                "Output ONLY the final Markdown note directly with zero preamble."
                            ),
                        },
                        {"role": "user", "content": prompt},
                    ],
                    "stream": False,
                    "max_tokens": max_tokens,
                    "reasoning_effort": effort,
                }
            )
            try:
                resp = await asyncio.wait_for(
                    handler.create(
                        req, request_id=f"vault_src_{uuid.uuid4().hex[:10]}"
                    ),
                    timeout=per_timeout,
                )
            except TimeoutError:
                last_err = f"{model_ref} timed out after {int(per_timeout)}s"
                continue
            except Exception as exc:
                last_err = f"{model_ref} failed: {exc}"
                continue

            if not isinstance(resp, JSONResponse) or resp.status_code >= 400:
                status = resp.status_code if isinstance(resp, JSONResponse) else "?"
                last_err = f"{model_ref} returned HTTP {status}"
                continue

            parsed: object = json.loads(bytes(resp.body).decode("utf-8"))
            if isinstance(parsed, dict):
                choices = parsed.get("choices")
                if (
                    isinstance(choices, list)
                    and choices
                    and isinstance(choices[0], dict)
                ):
                    msg = choices[0].get("message")
                    if isinstance(msg, dict):
                        content = msg.get("content")
                        if isinstance(content, str) and content.strip():
                            return content.strip(), model_ref
            last_err = f"{model_ref} returned empty content (reasoning-only)"
        return "", last_err
    finally:
        await lease.release()


@router.get("/admin/api/obsidian/status")
async def get_obsidian_status(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    return _no_store(vault_status(force_scan=False))


@router.post("/admin/api/obsidian/scan")
async def scan_obsidian_vault(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    return _no_store(vault_status(force_scan=True))


@router.post("/admin/api/obsidian/seed")
async def seed_obsidian_vault(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    try:
        return _no_store(seed_starter_knowledge_base(overwrite=False))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/admin/api/obsidian/import-brain")
async def import_brain_endpoint(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    try:
        return _no_store(import_gemini_brain())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/admin/api/obsidian/sources/research")
async def add_obsidian_research_source(
    payload: ObsidianResearchPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
) -> JSONResponse:
    require_loopback_admin(request)
    topic = payload.query.strip()
    if not topic:
        raise HTTPException(status_code=400, detail="Enter a research topic.")
    is_deep = payload.mode.strip().lower() == "deep"
    is_vault_scope = payload.source_scope.strip().lower() == "vault"
    related = _related_wikilinks(topic)
    related_ctx = ""
    if related:
        related_ctx = (
            "\nExisting related notes in the user's vault: "
            + ", ".join(f"[[{t}]]" for t in related)
            + ". Reference them inline where relevant."
        )
    if is_vault_scope and related:
        vault_snippets = build_obsidian_context_block(topic)
        if vault_snippets:
            related_ctx += f"\n\nRelevant excerpts from vault:\n{vault_snippets[:2400]}"
    if is_deep:
        scope_label = "Vault + AI Deep Synthesis" if is_vault_scope else "Deep Research"
        prompt = (
            f"{scope_label} task: write an in-depth, well-structured Markdown knowledge note about:\n"
            f"{topic}\n\n"
            "Include: a clear H1 title, Executive Summary, Core Concepts & Architecture, "
            "Practical Examples or Steps, Trade-offs & Pitfalls, and Key Takeaways. "
            "Stay accurate and concise with zero fluff."
            f"{related_ctx}"
        )
    else:
        scope_label = "Vault + AI Quick Synthesis" if is_vault_scope else "Fast research"
        prompt = (
            f"{scope_label} task: write a crisp, high-signal Markdown reference note about:\n"
            f"{topic}\n\n"
            "Include: a clear H1 title, concise overview, bulleted key facts/commands, "
            "and practical tips. Keep it compact and token-efficient."
            f"{related_ctx}"
        )
    synthesized, model_or_err = await _synthesize_with_ai(
        services, prompt, deep=is_deep
    )
    if not synthesized:
        raise HTTPException(
            status_code=502,
            detail=f"AI research failed ({model_or_err}). Check provider health.",
        )
    title = _clean_note_title(topic, topic.title())
    for line in synthesized.splitlines()[:10]:
        if line.strip().startswith("# "):
            candidate = _clean_note_title(line.strip()[2:], title)
            if 3 <= len(candidate) <= 72:
                title = candidate
            break
    if related:
        synthesized += "\n\n---\nRelated: " + " · ".join(f"[[{t}]]" for t in related) + "\n"
    tags = list(
        dict.fromkeys(
            [
                "source",
                "deep-research" if is_deep else "fast-research",
                *(["vault-synthesis"] if is_vault_scope else []),
                *(t.strip().lstrip("#") for t in payload.tags if t.strip()),
            ]
        )
    )
    folder = (payload.folder or "").strip() or "Sources"
    try:
        saved = save_vault_note(title=title, content=synthesized, folder=folder, tags=tags)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    wired = _wire_into_vault(
        str(saved["title"]),
        related,
        source_kind="deep" if is_deep else "fast",
    )
    return _no_store(
        {
            "ok": True,
            "path": saved["path"],
            "title": saved["title"],
            "mode": "deep" if is_deep else "fast",
            "source_scope": "vault" if is_vault_scope else "web",
            "related": related,
            "wired_backlinks": wired,
            "status": vault_status(force_scan=True),
        }
    )


@router.post("/admin/api/obsidian/sources/url")
async def add_obsidian_url_source(
    payload: ObsidianUrlSourcePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
) -> JSONResponse:
    require_loopback_admin(request)
    raw_url = payload.url.strip()
    parsed = urlparse(raw_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Enter a valid http:// or https:// URL.")
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=15.0) as client:
            resp = await client.get(
                raw_url,
                headers={"User-Agent": "Uni-Claude-Vault/1.0"},
            )
            resp.raise_for_status()
            raw_html = resp.text[:300_000]
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not fetch URL: {exc}") from exc

    title_match = _TITLE_RE.search(raw_html)
    page_title = (
        html.unescape(_WS_RE.sub(" ", title_match.group(1)).strip())
        if title_match
        else parsed.netloc
    )
    stripped = _SCRIPT_STYLE_RE.sub(" ", raw_html)
    text_body = html.unescape(_WS_RE.sub(" ", _TAG_STRIP_RE.sub(" ", stripped)).strip())
    if len(text_body) < 40:
        raise HTTPException(status_code=400, detail="Page returned too little readable text.")
    clipped = text_body[:10_000]
    related = _related_wikilinks(f"{page_title} {clipped[:500]}")

    if payload.summarize:
        prompt = (
            f"Summarize this web source into a clean, compact Markdown knowledge note titled '# {page_title}'.\n"
            f"Source URL: {raw_url}\n\n"
            "Extract key facts, steps, specs, and takeaways as concise bullets. Omit boilerplate navigation text.\n\n"
            f"Content:\n{clipped}"
        )
        summarized_body, _ = await _synthesize_with_ai(services, prompt)
        body = summarized_body or f"# {page_title}\n\nSource: {raw_url}\n\n{clipped[:4000]}"
    else:
        body = f"# {page_title}\n\nSource: {raw_url}\n\n{clipped[:6000]}"

    if related:
        body += "\n\n---\nRelated: " + " · ".join(f"[[{t}]]" for t in related) + "\n"
    tags = list(
        dict.fromkeys(["source", "web", *(t.strip().lstrip("#") for t in payload.tags if t.strip())])
    )
    folder = (payload.folder or "").strip() or "Sources"
    try:
        saved = save_vault_note(title=_clean_note_title(page_title, parsed.netloc), content=body, folder=folder, tags=tags)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    wired = _wire_into_vault(str(saved["title"]), related, source_kind="web")
    return _no_store(
        {
            "ok": True,
            "path": saved["path"],
            "title": saved["title"],
            "url": raw_url,
            "related": related,
            "wired_backlinks": wired,
            "status": vault_status(force_scan=True),
        }
    )


@router.post("/admin/api/obsidian/sources/text")
async def add_obsidian_text_source(
    payload: ObsidianTextSourcePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
) -> JSONResponse:
    require_loopback_admin(request)
    raw = payload.content.strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Source content is empty.")
    fallback_title = (payload.title or "").strip()
    if not fallback_title:
        first_line = raw.splitlines()[0].strip().lstrip("# ").strip()
        fallback_title = first_line[:60] if first_line else "Captured Source"
    related = _related_wikilinks(f"{fallback_title} {raw[:600]}", exclude_title=fallback_title)

    if payload.summarize:
        prompt = (
            f"Clean, organize, and distill this source into a concise Markdown knowledge note titled '# {fallback_title}'.\n"
            "Keep all concrete facts, code snippets, commands, and decisions; strip filler.\n\n"
            f"{raw[:10_000]}"
        )
        summarized_body, _ = await _synthesize_with_ai(services, prompt)
        body = summarized_body or f"# {fallback_title}\n\n{raw}"
    else:
        body = raw if raw.startswith("#") else f"# {fallback_title}\n\n{raw}"

    if related and "Related:" not in body:
        body += "\n\n---\nRelated: " + " · ".join(f"[[{t}]]" for t in related) + "\n"
    kind_tag = "upload" if payload.kind == "upload" else "copied-text"
    tags = list(
        dict.fromkeys(["source", kind_tag, *(t.strip().lstrip("#") for t in payload.tags if t.strip())])
    )
    folder = (payload.folder or "").strip() or "Sources"
    try:
        saved = save_vault_note(title=_clean_note_title(fallback_title, "Captured Source"), content=body, folder=folder, tags=tags)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    wired = _wire_into_vault(str(saved["title"]), related, source_kind=kind_tag)
    return _no_store(
        {
            "ok": True,
            "path": saved["path"],
            "title": saved["title"],
            "related": related,
            "wired_backlinks": wired,
            "status": vault_status(force_scan=True),
        }
    )


@router.post("/admin/api/obsidian/config")
async def update_obsidian_config(
    payload: ObsidianConfigPayload, request: Request
) -> JSONResponse:
    require_loopback_admin(request)
    current = load_obsidian_config()
    updated = ObsidianConfig(
        enabled=current.enabled if payload.enabled is None else payload.enabled,
        vault_path=(
            current.vault_path
            if payload.vault_path is None
            else payload.vault_path.strip()
        ),
        include_folders=(
            current.include_folders
            if payload.include_folders is None
            else tuple(
                dict.fromkeys(
                    item.strip() for item in payload.include_folders if item.strip()
                )
            )
        ),
        exclude_folders=(
            current.exclude_folders
            if payload.exclude_folders is None
            else tuple(
                dict.fromkeys(
                    item.strip() for item in payload.exclude_folders if item.strip()
                )
            )
        ),
        exclude_tags=(
            current.exclude_tags
            if payload.exclude_tags is None
            else tuple(
                dict.fromkeys(
                    item.strip().lstrip("#")
                    for item in payload.exclude_tags
                    if item.strip()
                )
            )
        ),
        max_injected_notes=(
            current.max_injected_notes
            if payload.max_injected_notes is None
            else payload.max_injected_notes
        ),
        max_context_chars=(
            current.max_context_chars
            if payload.max_context_chars is None
            else payload.max_context_chars
        ),
        min_relevance_score=(
            current.min_relevance_score
            if payload.min_relevance_score is None
            else payload.min_relevance_score
        ),
        save_memories_folder=(
            current.save_memories_folder
            if payload.save_memories_folder is None
            else (payload.save_memories_folder.strip() or "Uni-Claude Notes")
        ),
        inject_mode=(
            current.inject_mode
            if payload.inject_mode not in {"system_append", "disabled"}
            else payload.inject_mode
        ),
        ai_instructions=(
            current.ai_instructions
            if payload.ai_instructions is None
            else (payload.ai_instructions.strip() or current.ai_instructions)
        ),
        compact_mode=(
            current.compact_mode
            if payload.compact_mode is None
            else payload.compact_mode
        ),
    )
    save_obsidian_config(updated)
    return _no_store(vault_status(force_scan=True))


@router.get("/admin/api/obsidian/graph")
async def get_obsidian_graph(
    request: Request,
    folder: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    max_nodes: int = Query(default=120, ge=10, le=250),
) -> JSONResponse:
    require_loopback_admin(request)
    return _no_store(vault_graph(folder=folder, tag=tag, max_nodes=max_nodes))


@router.get("/admin/api/obsidian/notes")
async def get_obsidian_notes(
    request: Request,
    q: str = Query(default=""),
    folder: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
) -> JSONResponse:
    require_loopback_admin(request)
    return _no_store(
        {"notes": list_vault_notes(query=q, folder=folder, tag=tag, limit=limit)}
    )


@router.get("/admin/api/obsidian/note")
async def get_obsidian_note(
    request: Request,
    path: str = Query(...),
) -> JSONResponse:
    require_loopback_admin(request)
    try:
        return _no_store(read_vault_note(path))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/admin/api/obsidian/note")
async def create_obsidian_note(
    payload: ObsidianSaveNotePayload, request: Request
) -> JSONResponse:
    require_loopback_admin(request)
    try:
        return _no_store(
            save_vault_note(
                title=payload.title,
                content=payload.content,
                folder=payload.folder,
                tags=payload.tags,
            )
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/admin/api/obsidian/search")
async def search_obsidian_endpoint(
    payload: ObsidianSearchPayload, request: Request
) -> JSONResponse:
    require_loopback_admin(request)
    hits = search_vault_notes(payload.query, top_k=payload.top_k)
    context_block = build_obsidian_context_block(payload.query, force=True) or ""
    raw_total_chars = sum(len(str(h.get("content_preview", ""))) for h in hits)
    return _no_store(
        {
            "query": payload.query,
            "hits": hits,
            "context_block": context_block,
            "estimated_tokens": (len(context_block) + 3) // 4 if context_block else 0,
            "raw_chars_saved": max(0, raw_total_chars - len(context_block)),
        }
    )
