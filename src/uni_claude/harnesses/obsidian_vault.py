"""Obsidian vault discovery, indexing, graph analysis, and AI context retrieval."""

import json
import math
import os
import re
import sys
import threading
import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from uni_claude.config.paths import config_dir_path
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.harnesses.config_file import atomic_write_text

_CONFIG_FILENAME = "obsidian.json"
_DEFAULT_EXCLUDE_FOLDERS = (".obsidian", ".trash", ".git", "node_modules", "__pycache__")
_DEFAULT_EXCLUDE_TAGS = ("private", "secret", "no-ai")
_DEFAULT_AI_INSTRUCTIONS = (
    "Use the retrieved Obsidian vault notes as authoritative context for the user's "
    "projects, decisions, preferences, and terminology. "
    "Cite referenced notes inline as [[Note Title]]. "
    "Stay concise and do not quote long excerpts verbatim; only use facts relevant to the request."
)
_TRIVIAL_QUERIES = frozenset(
    {
        "hi",
        "hello",
        "hey",
        "yo",
        "ok",
        "okay",
        "thanks",
        "thank you",
        "yes",
        "no",
        "yep",
        "nope",
        "cool",
        "nice",
        "good",
        "continue",
        "go on",
        "retry",
    }
)
_COMMENT_RE = re.compile(r"<!--[\s\S]*?-->|%%[\s\S]*?%%")
_MAX_FILE_BYTES = 512_000
_CACHE_TTL_S = 300.0

_FRONTMATTER_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|$)", re.DOTALL)
_WIKILINK_RE = re.compile(r"!\[\[([^\]]+)\]\]|\[\[([^\]]+)\]\]")
_TAG_RE = re.compile(r"(?<![\w/])#([A-Za-z][A-Za-z0-9_/-]{0,63})")
_HEADING_RE = re.compile(r"^#{1,6}\s+(.+?)\s*$", re.MULTILINE)
_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9_-]{1,31}")
_STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "that",
        "this",
        "with",
        "from",
        "your",
        "have",
        "what",
        "about",
        "into",
        "they",
        "will",
        "when",
        "where",
        "which",
        "their",
        "there",
        "been",
        "were",
        "would",
        "could",
        "should",
        "then",
        "than",
        "also",
        "just",
        "some",
        "more",
        "only",
        "make",
        "like",
        "help",
        "can",
        "how",
        "are",
        "was",
        "not",
        "but",
        "you",
        "our",
        "all",
        "any",
        "use",
    }
)


def obsidian_config_path() -> Path:
    return config_dir_path() / _CONFIG_FILENAME


@dataclass(frozen=True, slots=True)
class ObsidianConfig:
    enabled: bool = False
    vault_path: str = ""
    include_folders: tuple[str, ...] = ()
    exclude_folders: tuple[str, ...] = _DEFAULT_EXCLUDE_FOLDERS
    exclude_tags: tuple[str, ...] = _DEFAULT_EXCLUDE_TAGS
    max_injected_notes: int = 3
    max_context_chars: int = 4500
    min_relevance_score: float = 1.0
    save_memories_folder: str = "Uni-Claude Notes"
    inject_mode: str = "system_append"
    ai_instructions: str = _DEFAULT_AI_INSTRUCTIONS
    compact_mode: bool = True

    def to_dict(self) -> JsonObject:
        return {
            "enabled": self.enabled,
            "vault_path": self.vault_path,
            "include_folders": list(self.include_folders),
            "exclude_folders": list(self.exclude_folders),
            "exclude_tags": list(self.exclude_tags),
            "max_injected_notes": self.max_injected_notes,
            "max_context_chars": self.max_context_chars,
            "min_relevance_score": self.min_relevance_score,
            "save_memories_folder": self.save_memories_folder,
            "inject_mode": self.inject_mode,
            "ai_instructions": self.ai_instructions,
            "compact_mode": self.compact_mode,
        }


def _str_tuple(raw: object, default: tuple[str, ...] = ()) -> tuple[str, ...]:
    if not isinstance(raw, list):
        return default
    out = [item.strip() for item in raw if isinstance(item, str) and item.strip()]
    return tuple(dict.fromkeys(out))


_CONFIG_LOCK = threading.Lock()
_CACHED_CONFIG: ObsidianConfig | None = None
_CACHED_CONFIG_SIG: tuple[int, int] | None = None


def load_obsidian_config() -> ObsidianConfig:
    global _CACHED_CONFIG, _CACHED_CONFIG_SIG
    path = obsidian_config_path()
    try:
        st = path.stat()
    except OSError:
        with _CONFIG_LOCK:
            _CACHED_CONFIG = ObsidianConfig()
            _CACHED_CONFIG_SIG = None
        return ObsidianConfig()
    sig = (st.st_mtime_ns, st.st_size)
    with _CONFIG_LOCK:
        if _CACHED_CONFIG is not None and sig == _CACHED_CONFIG_SIG:
            return _CACHED_CONFIG
    try:
        raw: object = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ObsidianConfig()
    if not isinstance(raw, dict):
        return ObsidianConfig()
    max_notes_raw = raw.get("max_injected_notes")
    max_notes = int(max_notes_raw) if isinstance(max_notes_raw, (int, float)) else 3
    max_chars_raw = raw.get("max_context_chars")
    max_chars = int(max_chars_raw) if isinstance(max_chars_raw, (int, float)) else 4500
    min_score_raw = raw.get("min_relevance_score")
    min_score = float(min_score_raw) if isinstance(min_score_raw, (int, float)) else 1.0
    vault_raw = raw.get("vault_path")
    save_raw = raw.get("save_memories_folder")
    inject_raw = raw.get("inject_mode")
    instr_raw = raw.get("ai_instructions")
    cfg = ObsidianConfig(
        enabled=bool(raw.get("enabled", False)),
        vault_path=vault_raw.strip() if isinstance(vault_raw, str) else "",
        include_folders=_str_tuple(raw.get("include_folders")),
        exclude_folders=_str_tuple(
            raw.get("exclude_folders"), default=_DEFAULT_EXCLUDE_FOLDERS
        ),
        exclude_tags=_str_tuple(raw.get("exclude_tags"), default=_DEFAULT_EXCLUDE_TAGS),
        max_injected_notes=max(1, min(8, max_notes)),
        max_context_chars=max(500, min(16000, max_chars)),
        min_relevance_score=max(0.1, min(20.0, min_score)),
        save_memories_folder=(
            save_raw.strip()
            if isinstance(save_raw, str) and save_raw.strip()
            else "Uni-Claude Notes"
        ),
        inject_mode=(
            inject_raw
            if isinstance(inject_raw, str)
            and inject_raw in {"system_append", "disabled"}
            else "system_append"
        ),
        ai_instructions=(
            instr_raw.strip()
            if isinstance(instr_raw, str) and instr_raw.strip()
            else _DEFAULT_AI_INSTRUCTIONS
        ),
        compact_mode=bool(raw.get("compact_mode", True)),
    )
    with _CONFIG_LOCK:
        _CACHED_CONFIG = cfg
        _CACHED_CONFIG_SIG = sig
    return cfg


def save_obsidian_config(config: ObsidianConfig) -> ObsidianConfig:
    global _CACHED_CONFIG, _CACHED_CONFIG_SIG
    path = obsidian_config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(config.to_dict(), indent=2) + "\n")
    with _CONFIG_LOCK:
        _CACHED_CONFIG = None
        _CACHED_CONFIG_SIG = None
    invalidate_vault_cache()
    return config


def detect_obsidian_vaults() -> list[JsonObject]:
    """Detect vaults registered by the Obsidian desktop app."""
    home = Path.home()
    candidates: list[Path] = []
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA")
        if appdata:
            candidates.append(Path(appdata) / "obsidian" / "obsidian.json")
    elif sys.platform == "darwin":
        candidates.append(
            home / "Library" / "Application Support" / "obsidian" / "obsidian.json"
        )
    else:
        xdg = os.environ.get("XDG_CONFIG_HOME")
        candidates.append(
            (Path(xdg) if xdg else home / ".config") / "obsidian" / "obsidian.json"
        )

    found: list[JsonObject] = []
    seen: set[str] = set()
    for cfg_file in candidates:
        if not cfg_file.is_file():
            continue
        try:
            doc: object = json.loads(cfg_file.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            continue
        if not isinstance(doc, dict):
            continue
        vaults = doc.get("vaults")
        if not isinstance(vaults, dict):
            continue
        for entry in vaults.values():
            if not isinstance(entry, dict):
                continue
            raw_path = entry.get("path")
            if not isinstance(raw_path, str) or not raw_path.strip():
                continue
            p = Path(raw_path)
            key = str(p).lower()
            if key in seen or not p.is_dir():
                continue
            seen.add(key)
            found.append(
                {
                    "name": p.name,
                    "path": str(p),
                    "open": bool(entry.get("open", False)),
                }
            )
    return found


@dataclass(slots=True)
class IndexedNote:
    rel_path: str
    title: str
    stem: str
    folder: str
    tags: list[str]
    headings: list[str]
    links: list[str]
    backlinks: list[str] = field(default_factory=list)
    word_count: int = 0
    mtime: float = 0.0
    excerpt: str = ""
    frontmatter: dict[str, str] = field(default_factory=dict)
    title_tokens: Counter[str] = field(default_factory=Counter)
    tag_tokens: Counter[str] = field(default_factory=Counter)
    heading_tokens: Counter[str] = field(default_factory=Counter)
    body_tokens: Counter[str] = field(default_factory=Counter)
    body_text: str = ""


@dataclass(slots=True)
class VaultIndex:
    vault_path: str
    indexed_at: float
    notes: dict[str, IndexedNote]
    stem_to_path: dict[str, str]
    edges: list[tuple[str, str]]
    idf: dict[str, float]


_CACHE_LOCK = threading.Lock()
_CACHED_INDEX: VaultIndex | None = None
_CACHED_KEY: tuple[str, tuple[str, ...], tuple[str, ...], tuple[str, ...]] | None = None


def invalidate_vault_cache() -> None:
    global _CACHED_INDEX, _CACHED_KEY
    with _CACHE_LOCK:
        _CACHED_INDEX = None
        _CACHED_KEY = None


def _tokenize(text: str) -> Counter[str]:
    counts: Counter[str] = Counter()
    for match in _TOKEN_RE.finditer(text.lower()):
        token = match.group(0)
        if token not in _STOPWORDS:
            counts[token] += 1
    return counts


def _parse_frontmatter(text: str) -> tuple[dict[str, str], list[str], str]:
    match = _FRONTMATTER_RE.match(text)
    if not match:
        return {}, [], text
    raw_block = match.group(1)
    body = text[match.end() :]
    meta: dict[str, str] = {}
    tags: list[str] = []
    in_tags = False
    for line in raw_block.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if in_tags and stripped.startswith("-"):
            val = stripped[1:].strip().strip("\"'").lstrip("#")
            if val:
                tags.append(val)
            continue
        in_tags = False
        if ":" not in line:
            continue
        key, _, val = line.partition(":")
        k = key.strip().lower()
        v = val.strip().strip("\"'")
        if k == "tags":
            if v.startswith("[") and v.endswith("]"):
                for part in v[1:-1].split(","):
                    cleaned = part.strip().strip("\"'").lstrip("#")
                    if cleaned:
                        tags.append(cleaned)
            elif v:
                for part in v.split(","):
                    cleaned = part.strip().lstrip("#")
                    if cleaned:
                        tags.append(cleaned)
            else:
                in_tags = True
        elif v:
            meta[k] = v
    return meta, tags, body


def _normalize_wikilink(raw: str) -> str:
    target = raw.split("|", 1)[0].split("#", 1)[0].strip()
    if target.endswith(".md"):
        target = target[:-3]
    return target


def _safe_excerpt(body: str, limit: int = 240) -> str:
    cleaned = re.sub(r"```[\s\S]*?```", " ", body)
    cleaned = re.sub(r"[#*_`>~\-]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:limit] + ("…" if len(cleaned) > limit else "")


def _is_path_allowed(rel_parts: tuple[str, ...], config: ObsidianConfig) -> bool:
    excluded = {f.strip("/\\").lower() for f in config.exclude_folders if f.strip()}
    for part in rel_parts[:-1]:
        if part.lower() in excluded:
            return False
    if config.include_folders:
        rel_dir = "/".join(rel_parts[:-1]).lower()
        included = [f.strip("/\\").lower() for f in config.include_folders if f.strip()]
        if included and not any(
            rel_dir == inc or rel_dir.startswith(inc + "/") for inc in included
        ):
            return False
    return True


def _build_index(config: ObsidianConfig) -> VaultIndex:
    root = Path(config.vault_path).expanduser().resolve()
    notes: dict[str, IndexedNote] = {}
    stem_to_path: dict[str, str] = {}
    excluded_tags = {t.lower().lstrip("#") for t in config.exclude_tags}

    if root.is_dir():
        for md_path in sorted(root.rglob("*.md")):
            try:
                stat = md_path.stat()
            except OSError:
                continue
            if stat.st_size > _MAX_FILE_BYTES:
                continue
            rel = md_path.relative_to(root)
            if not _is_path_allowed(rel.parts, config):
                continue
            try:
                raw_text = md_path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            fm, fm_tags, body = _parse_frontmatter(raw_text)
            inline_tags: list[str] = [
                m.group(1) for m in _TAG_RE.finditer(body)
            ]
            all_tags: list[str] = list(dict.fromkeys([*fm_tags, *inline_tags]))
            if any(t.lower().lstrip("#") in excluded_tags for t in all_tags):
                continue
            headings: list[str] = [
                m.group(1) for m in _HEADING_RE.finditer(body)
            ]
            raw_links: list[str] = []
            for m in _WIKILINK_RE.finditer(body):
                target = m.group(2)  # skip embed group(1)
                if target:
                    norm = _normalize_wikilink(target)
                    if norm:
                        raw_links.append(norm)
            rel_posix = rel.as_posix()
            folder = rel.parent.as_posix() if rel.parent.parts else "root"
            stem = md_path.stem
            title = fm.get("title") or stem
            word_count = len(body.split())
            note = IndexedNote(
                rel_path=rel_posix,
                title=title,
                stem=stem,
                folder=folder,
                tags=all_tags,
                headings=headings,
                links=list(dict.fromkeys(raw_links)),
                word_count=word_count,
                mtime=stat.st_mtime,
                excerpt=_safe_excerpt(body),
                frontmatter=fm,
                title_tokens=_tokenize(title),
                tag_tokens=_tokenize(" ".join(all_tags)),
                heading_tokens=_tokenize(" ".join(headings)),
                body_tokens=_tokenize(body),
                body_text=body,
            )
            notes[rel_posix] = note
            stem_to_path[stem.lower()] = rel_posix
            stem_to_path[rel_posix[:-3].lower()] = rel_posix

    edges: list[tuple[str, str]] = []
    seen_edges: set[tuple[str, str]] = set()
    for src_path, note in notes.items():
        for link in note.links:
            key = link.lower()
            target_path = stem_to_path.get(key)
            if target_path is None:
                # Match by basename if path-qualified link did not resolve directly.
                base = link.rsplit("/", 1)[-1].lower()
                target_path = stem_to_path.get(base)
            if target_path is None or target_path == src_path:
                continue
            pair = (src_path, target_path)
            if pair not in seen_edges:
                seen_edges.add(pair)
                edges.append(pair)
                notes[target_path].backlinks.append(src_path)

    doc_freq: Counter[str] = Counter()
    total_docs = max(1, len(notes))
    for note in notes.values():
        vocab = set(note.title_tokens) | set(note.tag_tokens) | set(note.heading_tokens) | set(note.body_tokens)
        for tok in vocab:
            doc_freq[tok] += 1
    idf = {
        tok: math.log((total_docs + 1.0) / (df + 1.0)) + 1.0
        for tok, df in doc_freq.items()
    }

    return VaultIndex(
        vault_path=str(root),
        indexed_at=time.time(),
        notes=notes,
        stem_to_path=stem_to_path,
        edges=edges,
        idf=idf,
    )


def get_vault_index(
    *, config: ObsidianConfig | None = None, force: bool = False
) -> VaultIndex:
    global _CACHED_INDEX, _CACHED_KEY
    cfg = config or load_obsidian_config()
    cache_key = (
        cfg.vault_path,
        cfg.include_folders,
        cfg.exclude_folders,
        cfg.exclude_tags,
    )
    now = time.time()
    with _CACHE_LOCK:
        if (
            not force
            and _CACHED_INDEX is not None
            and cache_key == _CACHED_KEY
            and (now - _CACHED_INDEX.indexed_at) < _CACHE_TTL_S
        ):
            return _CACHED_INDEX
    idx = _build_index(cfg)
    with _CACHE_LOCK:
        _CACHED_INDEX = idx
        _CACHED_KEY = cache_key
    return idx


def vault_status(*, force_scan: bool = False) -> JsonObject:
    cfg = load_obsidian_config()
    detected = detect_obsidian_vaults()
    connected = bool(cfg.vault_path) and Path(cfg.vault_path).expanduser().is_dir()
    if not connected:
        return {
            "connected": False,
            "config": cfg.to_dict(),
            "detected_vaults": detected,
            "stats": {
                "notes": 0,
                "links": 0,
                "tags": 0,
                "words": 0,
                "orphans": 0,
                "folders": 0,
                "indexed_at": None,
            },
            "top_tags": [],
            "folders": [],
        }

    idx = get_vault_index(config=cfg, force=force_scan)
    tag_counts: Counter[str] = Counter()
    folder_counts: Counter[str] = Counter()
    total_words = 0
    orphans = 0
    for note in idx.notes.values():
        total_words += note.word_count
        folder_counts[note.folder] += 1
        for tag in note.tags:
            tag_counts[tag] += 1
        if not note.links and not note.backlinks:
            orphans += 1
    top_tags: list[JsonValue] = [
        {"tag": tag, "count": count} for tag, count in tag_counts.most_common(16)
    ]
    folders: list[JsonValue] = [
        {"folder": folder, "count": count}
        for folder, count in folder_counts.most_common(24)
    ]
    return {
        "connected": True,
        "config": cfg.to_dict(),
        "detected_vaults": detected,
        "stats": {
            "notes": len(idx.notes),
            "links": len(idx.edges),
            "tags": len(tag_counts),
            "words": total_words,
            "orphans": orphans,
            "folders": len(folder_counts),
            "indexed_at": idx.indexed_at,
        },
        "top_tags": top_tags,
        "folders": folders,
    }


def vault_graph(
    *,
    folder: str | None = None,
    tag: str | None = None,
    max_nodes: int = 120,
) -> JsonObject:
    cfg = load_obsidian_config()
    if not cfg.vault_path or not Path(cfg.vault_path).expanduser().is_dir():
        return {"connected": False, "nodes": [], "edges": [], "folders": []}

    idx = get_vault_index(config=cfg)
    folder_f = (folder or "").strip().lower()
    tag_f = (tag or "").strip().lower().lstrip("#")

    degree: Counter[str] = Counter()
    for src, dst in idx.edges:
        degree[src] += 1
        degree[dst] += 1

    candidates = [
        note
        for note in idx.notes.values()
        if (not folder_f or note.folder.lower() == folder_f)
        and (not tag_f or any(t.lower() == tag_f for t in note.tags))
    ]
    candidates.sort(key=lambda n: (degree[n.rel_path], n.word_count), reverse=True)
    selected = candidates[: max(10, min(250, max_nodes))]
    selected_ids = {n.rel_path for n in selected}

    nodes: list[JsonValue] = [
        {
            "id": n.rel_path,
            "title": n.title,
            "folder": n.folder,
            "tags": n.tags[:6],
            "degree": degree[n.rel_path],
            "word_count": n.word_count,
            "is_orphan": degree[n.rel_path] == 0,
        }
        for n in selected
    ]
    edges: list[JsonValue] = [
        {"source": src, "target": dst}
        for src, dst in idx.edges
        if src in selected_ids and dst in selected_ids
    ]
    folders = sorted({n.folder for n in idx.notes.values()})
    return {
        "connected": True,
        "total_notes": len(idx.notes),
        "shown_notes": len(selected),
        "nodes": nodes,
        "edges": edges,
        "folders": folders,
    }


def list_vault_notes(
    *,
    query: str = "",
    folder: str | None = None,
    tag: str | None = None,
    limit: int = 200,
) -> list[JsonObject]:
    cfg = load_obsidian_config()
    if not cfg.vault_path or not Path(cfg.vault_path).expanduser().is_dir():
        return []
    idx = get_vault_index(config=cfg)
    q = query.strip().lower()
    folder_f = (folder or "").strip().lower()
    tag_f = (tag or "").strip().lower().lstrip("#")
    items: list[JsonObject] = []
    for note in idx.notes.values():
        if folder_f and note.folder.lower() != folder_f:
            continue
        if tag_f and not any(t.lower() == tag_f for t in note.tags):
            continue
        if q and (
            q not in note.title.lower()
            and q not in note.rel_path.lower()
            and q not in note.excerpt.lower()
            and not any(q in t.lower() for t in note.tags)
        ):
            continue
        items.append(
            {
                "path": note.rel_path,
                "title": note.title,
                "folder": note.folder,
                "tags": note.tags,
                "links_count": len(note.links),
                "backlinks_count": len(note.backlinks),
                "word_count": note.word_count,
                "mtime": note.mtime,
                "excerpt": note.excerpt,
            }
        )
    items.sort(key=lambda item: float(item["mtime"]) if isinstance(item["mtime"], (int, float)) else 0.0, reverse=True)
    return items[: max(1, min(500, limit))]


def _resolve_vault_note_path(rel_path: str) -> tuple[Path, Path]:
    cfg = load_obsidian_config()
    if not cfg.vault_path:
        raise ValueError("No Obsidian vault path configured.")
    root = Path(cfg.vault_path).expanduser().resolve()
    if not root.is_dir():
        raise ValueError("Configured Obsidian vault directory does not exist.")
    clean = rel_path.strip().lstrip("/\\")
    if not clean or ".." in Path(clean).parts:
        raise ValueError("Invalid note path.")
    target = (root / clean).resolve()
    if not target.is_relative_to(root):
        raise ValueError("Note path escapes vault root.")
    return root, target


def read_vault_note(rel_path: str) -> JsonObject:
    cfg = load_obsidian_config()
    _, target = _resolve_vault_note_path(rel_path)
    if not target.is_file():
        raise FileNotFoundError(f"Note not found: {rel_path}")
    idx = get_vault_index(config=cfg)
    raw_content = target.read_text(encoding="utf-8", errors="ignore")
    norm_rel = Path(rel_path.strip().lstrip("/\\")).as_posix()
    note = idx.notes.get(norm_rel)
    resolved_links: list[JsonValue] = []
    if note is not None:
        for link in note.links:
            t_path = idx.stem_to_path.get(link.lower()) or idx.stem_to_path.get(
                link.rsplit("/", 1)[-1].lower()
            )
            resolved_links.append(
                {"label": link, "path": t_path, "exists": t_path is not None}
            )
    backlinks: list[JsonValue] = []
    if note is not None:
        for bl in note.backlinks:
            bl_note = idx.notes.get(bl)
            backlinks.append(
                {
                    "path": bl,
                    "title": bl_note.title if bl_note is not None else bl,
                }
            )
    return {
        "path": norm_rel,
        "title": note.title if note is not None else target.stem,
        "folder": note.folder if note is not None else "root",
        "tags": note.tags if note is not None else [],
        "frontmatter": dict(note.frontmatter) if note is not None else {},
        "word_count": note.word_count if note is not None else len(raw_content.split()),
        "content": raw_content,
        "links": resolved_links,
        "backlinks": backlinks,
    }


def save_vault_note(
    *,
    title: str,
    content: str,
    folder: str | None = None,
    tags: list[str] | None = None,
) -> JsonObject:
    cfg = load_obsidian_config()
    if not cfg.vault_path:
        raise ValueError("No Obsidian vault path configured.")
    root = Path(cfg.vault_path).expanduser().resolve()
    if not root.is_dir():
        raise ValueError("Configured Obsidian vault directory does not exist.")
    safe_title = re.sub(r'[<>:"/\\|?*]+', "-", title.strip()).strip(" .")
    if not safe_title:
        raise ValueError("Note title is required.")
    target_folder = (folder if folder is not None else cfg.save_memories_folder).strip().strip("/\\")
    if target_folder and ".." in Path(target_folder).parts:
        raise ValueError("Invalid folder path.")
    target_dir = (root / target_folder).resolve() if target_folder else root
    if not target_dir.is_relative_to(root):
        raise ValueError("Folder path escapes vault root.")
    target_dir.mkdir(parents=True, exist_ok=True)
    filename = safe_title if safe_title.lower().endswith(".md") else f"{safe_title}.md"
    target = (target_dir / filename).resolve()
    if not target.is_relative_to(root):
        raise ValueError("Note path escapes vault root.")

    body = content
    clean_tags = [t.strip().lstrip("#") for t in (tags or []) if t.strip()]
    if clean_tags and not _FRONTMATTER_RE.match(body):
        tag_lines = "\n".join(f"  - {t}" for t in clean_tags)
        body = f"---\ntags:\n{tag_lines}\nsource: uni-claude\n---\n\n{body}"
    atomic_write_text(target, body)
    invalidate_vault_cache()
    rel_posix = target.relative_to(root).as_posix()
    return {"ok": True, "path": rel_posix, "title": target.stem}


def search_vault_notes(
    query: str,
    *,
    top_k: int | None = None,
    min_score: float | None = None,
) -> list[JsonObject]:
    cfg = load_obsidian_config()
    if not cfg.vault_path or not Path(cfg.vault_path).expanduser().is_dir():
        return []
    q_tokens = _tokenize(query)
    if not q_tokens:
        return []
    idx = get_vault_index(config=cfg)
    limit = top_k if top_k is not None else cfg.max_injected_notes
    threshold = min_score if min_score is not None else cfg.min_relevance_score
    q_phrase = query.strip().lower()

    scored: list[tuple[float, IndexedNote, list[str]]] = []
    for note in idx.notes.values():
        score = 0.0
        matched: list[str] = []
        for tok in q_tokens:
            idf = idx.idf.get(tok, 1.0)
            term_score = 0.0
            if tok in note.title_tokens:
                term_score += 3.2 * idf
            if tok in note.tag_tokens:
                term_score += 2.6 * idf
            if tok in note.heading_tokens:
                term_score += 2.0 * idf
            body_tf = note.body_tokens.get(tok, 0)
            if body_tf > 0:
                term_score += min(3.0, math.log1p(body_tf)) * idf
            if term_score > 0:
                score += term_score
                matched.append(tok)
        if score <= 0:
            continue
        if len(q_phrase) >= 4 and q_phrase in note.title.lower():
            score += 4.0
        # Slight hub boost for well-connected knowledge notes.
        if note.backlinks:
            score += min(1.5, len(note.backlinks) * 0.25)
        if score >= threshold:
            scored.append((score, note, matched))

    scored.sort(key=lambda item: item[0], reverse=True)
    results: list[JsonObject] = []
    for score, note, matched in scored[: max(1, min(12, limit))]:
        results.append(
            {
                "path": note.rel_path,
                "title": note.title,
                "folder": note.folder,
                "tags": note.tags,
                "score": round(score, 2),
                "matched_terms": matched[:8],
                "excerpt": note.excerpt,
                "backlinks_count": len(note.backlinks),
                "content_preview": note.body_text[:1800],
            }
        )
    return results


def _compress_note_for_query(
    body: str, query_tokens: Counter[str], cap: int
) -> str:
    """Extract only the most relevant lines/paragraphs to maximize signal per token."""
    cleaned = _COMMENT_RE.sub(" ", body)
    blocks = [b.strip() for b in re.split(r"\n{2,}", cleaned) if b.strip()]
    if not blocks:
        return ""
    scored: list[tuple[int, int, str]] = []
    q_keys = set(query_tokens)
    for idx, block in enumerate(blocks):
        lower = block.lower()
        hits = sum(1 for tok in q_keys if tok in lower)
        is_heading = block.startswith("#")
        priority = hits * 3 + (1 if is_heading else 0) + (1 if idx == 0 else 0)
        compact_block = re.sub(r"[ \t]+", " ", block)
        scored.append((priority, idx, compact_block))
    # Prefer blocks matching query terms, keeping original order for readability.
    scored.sort(key=lambda item: (item[0], -item[1]), reverse=True)
    chosen: list[tuple[int, str]] = []
    total = 0
    for priority, idx, text in scored:
        if priority == 0 and chosen:
            continue
        if total + len(text) + 2 > cap and chosen:
            continue
        snippet = text[:cap] if not chosen and len(text) > cap else text
        chosen.append((idx, snippet))
        total += len(snippet) + 2
        if total >= cap:
            break
    chosen.sort(key=lambda item: item[0])
    result = "\n\n".join(text for _, text in chosen)
    if len(result) > cap:
        return result[:cap].rstrip() + "…"
    return result


def build_obsidian_context_block(
    query: str,
    *,
    force: bool = False,
) -> str | None:
    """Return a bounded <obsidian_knowledge_base> prompt block for relevant notes."""
    cfg = load_obsidian_config()
    if not force and (not cfg.enabled or cfg.inject_mode == "disabled"):
        return None
    stripped_query = query.strip()
    if not cfg.vault_path or not stripped_query:
        return None
    if not force and stripped_query.lower().strip(".!?") in _TRIVIAL_QUERIES:
        return None
    q_tokens = _tokenize(stripped_query)
    if not force and len(q_tokens) < 2:
        return None
    effective_min_score = (
        cfg.min_relevance_score
        if force
        else max(cfg.min_relevance_score, 4.0)
    )
    hits = search_vault_notes(
        stripped_query,
        top_k=cfg.max_injected_notes,
        min_score=effective_min_score,
    )
    if not hits:
        return None

    sections: list[str] = []
    used_chars = 0
    instructions = cfg.ai_instructions.strip() or _DEFAULT_AI_INSTRUCTIONS
    header_overhead = len(instructions) + 96
    budget = max(300, cfg.max_context_chars - header_overhead)
    per_note_cap = max(240, budget // max(1, len(hits)))
    for hit in hits:
        title = str(hit.get("title", ""))
        path = str(hit.get("path", ""))
        score = hit.get("score", 0)
        raw_preview = str(hit.get("content_preview", "")).strip()
        if cfg.compact_mode and q_tokens:
            snippet = _compress_note_for_query(raw_preview, q_tokens, per_note_cap)
        else:
            snippet = raw_preview[:per_note_cap]
            if len(raw_preview) > per_note_cap:
                snippet += "…"
        if not snippet:
            continue
        block = f"### [[{title}]] (`{path}`, score {score})\n{snippet}"
        if used_chars + len(block) > budget and sections:
            break
        sections.append(block)
        used_chars += len(block)

    if not sections:
        return None
    return (
        "<obsidian_knowledge_base>\n"
        f"{instructions}\n\n"
        + "\n\n".join(sections)
        + "\n</obsidian_knowledge_base>"
    )


def seed_starter_knowledge_base(*, overwrite: bool = False) -> JsonObject:
    """Create linked starter notes inside the configured vault if absent."""
    cfg = load_obsidian_config()
    if not cfg.vault_path:
        raise ValueError("No Obsidian vault path configured.")
    root = Path(cfg.vault_path).expanduser().resolve()
    if not root.is_dir():
        raise ValueError("Configured Obsidian vault directory does not exist.")
    folder = cfg.save_memories_folder.strip().strip("/\\") or "Uni-Claude Notes"
    target_dir = (root / folder).resolve()
    if not target_dir.is_relative_to(root):
        raise ValueError("Folder path escapes vault root.")
    target_dir.mkdir(parents=True, exist_ok=True)

    starters: tuple[tuple[str, str], ...] = (
        (
            "Uni-Claude Architecture.md",
            """---
tags:
  - uni-claude
  - architecture
  - routing
source: uni-claude
---

# Uni-Claude Architecture

Uni-Claude is a local multi-provider AI gateway (`http://127.0.0.1:8082`) serving Claude Code, Claude Desktop, Codex, Pi, OpenCode, Cline, Aider, Cursor, and other coding agents.

## Core Endpoints
- `/v1/messages` — Anthropic Messages API (Claude Code & Claude Desktop)
- `/v1/responses` — OpenAI Responses API (Codex CLI, streaming and non-streaming)
- `/v1/chat/completions` — OpenAI Chat Completions API (Pi, OpenCode, Cline, Aider, Cursor)
- `/v1/models` — Live, dynamically filtered catalog excluding paused, paid-blocked, and unavailable providers

## Dynamic 4-Tier Routing
- `Fable` — highest-scoring healthy model for toughest challenges
- `Opus` — second highest-scoring healthy model (preferring a distinct provider)
- `Sonnet` — balanced mid-tier healthy model
- `Haiku` — fastest healthy non-thinking model (lowest measured latency)

## Token Efficiency
- Exact-match LRU response cache enabled by default (`max_entries=500`, `ttl=3600s`)
- HTTP 402 immediately marks providers as `paid_blocked` without wasting retries or falsely quarantining keys
- Obsidian compact RAG extracts only matched paragraphs and skips trivial greetings

Related: [[AI Coding Preferences]] · [[Knowledge Base Guide]]
""",
        ),
        (
            "AI Coding Preferences.md",
            """---
tags:
  - preferences
  - coding
  - uni-claude
source: uni-claude
---

# AI Coding Preferences

Authoritative engineering conventions used whenever the AI writes or reviews code.

## Principles
- Prefer minimal, targeted edits that reuse existing helpers and patterns.
- Keep strict static typing (`ruff`, `pyrefly` with zero `Any` and zero `# type: ignore`, TypeScript `tsc -b`).
- Never leave placeholder stubs or untested assumptions — verify live endpoints, builds, and UI flows.
- Keep UI surfaces clean, readable, and aligned with the Carbon + Cyan glass aesthetic.

## Safety & Verification
- Never expose or print raw API keys in logs, responses, or notes.
- Always check whether a change affects all three wire protocols (`/v1/messages`, `/v1/responses`, `/v1/chat/completions`).

Related: [[Uni-Claude Architecture]] · [[Knowledge Base Guide]]
""",
        ),
        (
            "Knowledge Base Guide.md",
            """---
tags:
  - obsidian
  - knowledge-base
  - rag
source: uni-claude
---

# Knowledge Base Guide

Uni-Claude automatically retrieves relevant notes from this Obsidian vault and injects a compact `<obsidian_knowledge_base>` block into Claude, Codex, Pi, and chat agent requests.

## How to Get the Best Results
- Add project specs, API contracts, design decisions, and bug postmortems as normal Markdown notes.
- Link related notes with `[[Note Title]]` so the interactive knowledge graph highlights your hubs.
- Tag sensitive notes with `private`, `secret`, or `no-ai` in frontmatter tags — Uni-Claude strictly excludes them from AI prompts.
- Keep **Compact token-saving extraction** enabled in `/admin/obsidian` → Settings so only matched paragraphs are sent.

Related: [[Uni-Claude Architecture]] · [[AI Coding Preferences]]
""",
        ),
    )

    created: list[str] = []
    skipped: list[str] = []
    for filename, content in starters:
        dest = target_dir / filename
        if dest.exists() and not overwrite:
            skipped.append(dest.relative_to(root).as_posix())
            continue
        atomic_write_text(dest, content)
        created.append(dest.relative_to(root).as_posix())

    invalidate_vault_cache()
    return {
        "ok": True,
        "folder": folder,
        "created": created,
        "skipped": skipped,
        "status": vault_status(force_scan=True),
    }


_BRAIN_SECRET_RE = re.compile(
    r"(?:sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,}|nvapi-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9_-]{16,})"
)
_BRAIN_SKIP_PARTS = frozenset(
    {
        "node_modules",
        ".git",
        "scratch",
        ".system_generated",
        "logs",
        "cache",
        "caches",
        "cookies",
        "browser",
        "extensions",
        "tmp",
        "history",
        "telemetry",
        "builtin",
        "plugins",
        "skills",
    }
)
_BRAIN_SKIP_NAMES = ("credentials", "token", "secret", "oauth", "auth", "cookie", "api_key", "apikey", ".env")


def _classify_brain_project(path: Path, text: str) -> str:
    combined = f"{path.name}\n{text[:1500]}".lower()
    if "uni-claude" in combined or "uniclaude" in combined or "free claude" in combined or "freecc" in combined:
        return "Uni-Claude"
    if "carbon rebound" in combined or "carbon_rebound" in combined:
        return "Carbon Rebound"
    if "better drive" in combined or "better_drive" in combined:
        return "Better Drive"
    if "axion" in combined:
        return "Axion"
    if "module_upgrade" in combined or "module upgrade" in combined:
        return "Module Upgrades"
    if "client_extraction" in combined or "extraction" in combined:
        return "Extraction"
    if "architecture" in combined:
        return "Architecture"
    return "General"


def _extract_h1_title(text: str, fallback: str) -> str:
    for line in text.splitlines()[:25]:
        stripped = line.strip()
        if stripped.startswith("# "):
            title = stripped[2:].strip().strip("*`")
            if 3 <= len(title) <= 80:
                return title
    return fallback.replace("_", " ").replace("-", " ").title()


def import_gemini_brain(
    *,
    extra_roots: tuple[str, ...] = (),
) -> JsonObject:
    """Import, deduplicate, redact, and sort Antigravity/Gemini brain markdown notes into the vault."""
    import hashlib

    cfg = load_obsidian_config()
    if not cfg.vault_path:
        raise ValueError("No Obsidian vault path configured.")
    root = Path(cfg.vault_path).expanduser().resolve()
    if not root.is_dir():
        raise ValueError("Configured Obsidian vault directory does not exist.")

    home = Path.home()
    scan_roots: list[Path] = [
        home / ".gemini" / "antigravity-ide" / "brain",
        home / ".gemini" / "antigravity" / "brain",
        *(Path(p).expanduser() for p in extra_roots if p.strip()),
    ]
    projects_dir = (root / "Projects").resolve()
    if not projects_dir.is_relative_to(root):
        raise ValueError("Projects folder escapes vault root.")
    projects_dir.mkdir(parents=True, exist_ok=True)

    seen_hashes: set[str] = set()
    imported: list[str] = []
    skipped_dupes = 0
    project_notes: dict[str, list[tuple[str, str]]] = {}

    for base in scan_roots:
        if not base.is_dir():
            continue
        for md_path in sorted(base.rglob("*.md")):
            parts_low = {pt.lower() for pt in md_path.parts}
            if parts_low & _BRAIN_SKIP_PARTS:
                continue
            low_name = md_path.name.lower()
            if any(tok in low_name for tok in _BRAIN_SKIP_NAMES):
                continue
            try:
                stat = md_path.stat()
            except OSError:
                continue
            if stat.st_size < 120 or stat.st_size > 200_000:
                continue
            try:
                raw_text = md_path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            redacted = _BRAIN_SECRET_RE.sub("[REDACTED_KEY]", raw_text)
            digest = hashlib.sha256(redacted.strip().encode("utf-8")).hexdigest()[:16]
            if digest in seen_hashes:
                skipped_dupes += 1
                continue
            seen_hashes.add(digest)

            project = _classify_brain_project(md_path, redacted)
            raw_title = _extract_h1_title(redacted, md_path.stem)
            safe_title = re.sub(r'[<>:"/\\|?*]+', "-", raw_title).strip(" .")
            if not safe_title:
                safe_title = md_path.stem
            conv_short = md_path.parent.name[:8] if md_path.parent != base else "brain"
            dest_dir = (projects_dir / project).resolve()
            if not dest_dir.is_relative_to(root):
                continue
            dest_dir.mkdir(parents=True, exist_ok=True)
            filename = f"{safe_title}.md"
            dest = dest_dir / filename
            if dest.exists():
                existing = dest.read_text(encoding="utf-8", errors="ignore")
                if f"digest: {digest}" in existing:
                    project_notes.setdefault(project, []).append(
                        (dest.stem, dest.relative_to(root).as_posix())
                    )
                    continue
                filename = f"{safe_title} ({conv_short}).md"
                dest = dest_dir / filename

            tag_slug = re.sub(r"[^a-z0-9-]+", "-", project.lower()).strip("-") or "general"
            body = redacted.lstrip()
            frontmatter = (
                "---\n"
                "tags:\n"
                "  - brain-import\n"
                f"  - {tag_slug}\n"
                "source: gemini-brain\n"
                f"digest: {digest}\n"
                f"project: \"{project}\"\n"
                "---\n\n"
            )
            footer = f"\n\n---\nRelated: [[Brain Index]] · [[{project} Hub]]\n"
            final_text = (
                body if _FRONTMATTER_RE.match(body) else frontmatter + body
            ) + (footer if "[[Brain Index]]" not in body else "")
            atomic_write_text(dest, final_text)
            rel_posix = dest.relative_to(root).as_posix()
            imported.append(rel_posix)
            project_notes.setdefault(project, []).append((dest.stem, rel_posix))

    # Build per-project Hub notes and the master Brain Index so the graph is richly connected.
    hub_links: list[str] = []
    for project, items in sorted(project_notes.items()):
        dest_dir = projects_dir / project
        dest_dir.mkdir(parents=True, exist_ok=True)
        hub_path = dest_dir / f"{project} Hub.md"
        tag_slug = re.sub(r"[^a-z0-9-]+", "-", project.lower()).strip("-") or "general"
        lines = [
            "---",
            "tags:",
            "  - hub",
            "  - brain-import",
            f"  - {tag_slug}",
            "---",
            "",
            f"# {project} Hub",
            "",
            f"Sorted project knowledge imported from Gemini / Antigravity brain ({len(items)} note(s)).",
            "",
            "## Notes",
            *[f"- [[{stem}]] (`{rel}`)" for stem, rel in sorted(items)],
            "",
            "Back to [[Brain Index]] · [[Uni-Claude Architecture]]",
            "",
        ]
        atomic_write_text(hub_path, "\n".join(lines))
        hub_links.append(f"- [[{project} Hub]] ({len(items)} notes)")

    index_path = projects_dir / "Brain Index.md"
    index_lines = [
        "---",
        "tags:",
        "  - index",
        "  - brain-import",
        "  - knowledge-base",
        "---",
        "",
        "# Brain Index",
        "",
        "Master map of sorted project knowledge imported from `C:\\Users\\polic\\.gemini\\antigravity-ide\\brain` and `C:\\Users\\polic\\.gemini\\antigravity\\brain`.",
        "",
        "## Project Hubs",
        *hub_links,
        "",
        "Core: [[Uni-Claude Architecture]] · [[AI Coding Preferences]] · [[Knowledge Base Guide]]",
        "",
    ]
    atomic_write_text(index_path, "\n".join(index_lines))

    invalidate_vault_cache()
    return {
        "ok": True,
        "imported_count": len(imported),
        "skipped_duplicates": skipped_dupes,
        "projects": {k: len(v) for k, v in sorted(project_notes.items())},
        "imported": imported[:40],
        "status": vault_status(force_scan=True),
    }
