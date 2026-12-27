"""Magpie-inspired provider categories, routing groups, and profiles routes."""

import json
import re
from dataclasses import replace
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from uni_claude.api.admin_cache import attach_admin_no_store
from uni_claude.api.admin_security import require_loopback_admin
from uni_claude.api.dependencies import get_services
from uni_claude.api.ports import ApiServices
from uni_claude.config.paths import config_dir_path, ecosystem_state_path
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.core.ecosystem_state import EcosystemState, EcosystemStateStore
from uni_claude.core.json_types import JsonObject

router = APIRouter()

ProviderKind = Literal["vendor", "relay", "local", "subscription"]
GroupStrategy = Literal["smart", "order", "rotate", "usage", "pace"]
TierTarget = Literal["default", "fable", "opus", "sonnet", "haiku", "all"]

_LOCAL_IDS = {"ollama", "lmstudio", "llamacpp", "vllm"}
_SUBSCRIPTION_IDS = {
    "github_copilot",
    "kimi_code",
    "opencode_go",
    "opencode_zen",
    "qwencloud_coding",
    "cline_pass",
}
_RELAY_IDS = {
    "open_router",
    "vercel",
    "together",
    "fireworks",
    "deepinfra",
    "nvidia_nim",
    "siliconflow",
    "nebius",
    "novita",
    "huggingface",
    "chutes",
    "cerebras",
    "sambanova",
    "airforce",
    "featherless",
    "baseten",
    "hyperbolic",
    "cloudflare",
    "scaleway",
    "glhf",
    "kluster",
    "inference_net",
    "electronhub",
    "cheaperinference",
    "nararoute",
    "orcarouter",
    "tokenrouter",
    "voidai",
    "wafer",
    "wandb",
    "zenmux",
    "atlascloud",
    "parasail",
    "experiential",
    "pollinations",
    "llm7",
    "opper",
    "lightning",
    "xkiro",
    "agnes",
}

_SLUG_RE = re.compile(r"[^a-z0-9\-_]+")
_STRATEGY_DESC: dict[str, str] = {
    "smart": "Healthiest provider with lowest latency first",
    "order": "Strict fallback in the listed order",
    "rotate": "Round-robin across members per turn",
    "usage": "Least-used member first to balance quotas",
    "pace": "Preserve quota across providers until reset",
}
_TIER_ENV_KEY: dict[str, str] = {
    "default": "MODEL",
    "fable": "MODEL_FABLE",
    "opus": "MODEL_OPUS",
    "sonnet": "MODEL_SONNET",
    "haiku": "MODEL_HAIKU",
}


def _no_store(payload: JsonObject) -> JSONResponse:
    response = JSONResponse(content=payload)
    attach_admin_no_store(response, path="/admin/api/magpie")
    return response


def _slugify(name: str) -> str:
    slug = _SLUG_RE.sub("-", name.strip().lower()).strip("-_")
    return slug or "group"


def _classify_provider(provider_id: str) -> ProviderKind:
    pid = provider_id.lower()
    if pid in _LOCAL_IDS:
        return "local"
    if pid in _SUBSCRIPTION_IDS:
        return "subscription"
    if pid in _RELAY_IDS:
        return "relay"
    return "vendor"


def _profiles_path() -> Path:
    return config_dir_path() / "profiles.json"


def _groups_path() -> Path:
    return config_dir_path() / "routing_groups.json"


def _read_json_dict(path: Path) -> dict[str, JsonObject]:
    if not path.is_file():
        return {}
    try:
        parsed: object = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    if not isinstance(parsed, dict):
        return {}
    out: dict[str, JsonObject] = {}
    for k, v in parsed.items():
        if isinstance(k, str) and isinstance(v, dict):
            out[k] = {str(ik): iv for ik, iv in v.items()}
    return out


def _write_json_dict(path: Path, data: dict[str, JsonObject]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def _str_val(mapping: JsonObject, key: str) -> str:
    val = mapping.get(key)
    return val if isinstance(val, str) else ""


def _str_list(mapping: JsonObject, key: str) -> list[str]:
    val = mapping.get(key)
    if not isinstance(val, list):
        return []
    return [item for item in val if isinstance(item, str) and item.strip()]


class SaveProfilePayload(BaseModel):
    name: str
    description: str = ""


class UseProfilePayload(BaseModel):
    slug: str


class RoutingGroupPayload(BaseModel):
    name: str
    strategy: GroupStrategy = "smart"
    models: list[str] = Field(default_factory=list)
    description: str = ""


class ActivateGroupPayload(BaseModel):
    target: TierTarget = "default"


@router.get("/admin/api/magpie/presets")
async def get_magpie_presets(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    state = EcosystemStateStore(ecosystem_state_path()).read()
    disabled = set(state.disabled_providers)
    counts: dict[str, int] = {"vendor": 0, "relay": 0, "local": 0, "subscription": 0}
    items: list[JsonObject] = []
    for pid, meta in sorted(PROVIDER_CATALOG.items(), key=lambda kv: kv[1].display_name.lower()):
        kind: ProviderKind = "local" if meta.local else _classify_provider(pid)
        counts[kind] += 1
        items.append(
            {
                "provider_id": pid,
                "display_name": meta.display_name,
                "kind": kind,
                "website_url": meta.website_url or "",
                "credential_url": meta.credential_url or "",
                "default_base_url": meta.default_base_url or "",
                "auth_kind": meta.auth_kind,
                "disabled": pid in disabled,
            }
        )
    return _no_store(
        {
            "providers": items,
            "counts": counts,
            "strategies": [
                {"id": sid, "description": desc} for sid, desc in _STRATEGY_DESC.items()
            ],
        }
    )


@router.get("/admin/api/magpie/profiles")
async def list_magpie_profiles(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    raw = _read_json_dict(_profiles_path())
    profiles: list[JsonObject] = []
    for slug, entry in sorted(raw.items()):
        profiles.append(
            {
                "slug": slug,
                "name": _str_val(entry, "name") or slug,
                "description": _str_val(entry, "description"),
                "models": entry.get("models") if isinstance(entry.get("models"), dict) else {},
                "disabled_providers": _str_list(entry, "disabled_providers"),
                "fallback_models": _str_val(entry, "fallback_models"),
            }
        )
    return _no_store({"profiles": profiles})


@router.post("/admin/api/magpie/profiles/save")
async def save_magpie_profile(
    payload: SaveProfilePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
) -> JSONResponse:
    require_loopback_admin(request)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a profile name.")
    slug = _slugify(name)
    lease = await services.requests.acquire()
    try:
        s = lease.settings
        models_snapshot: JsonObject = {
            "MODEL": s.model,
            "MODEL_FABLE": s.model_fable or "",
            "MODEL_OPUS": s.model_opus or "",
            "MODEL_SONNET": s.model_sonnet or "",
            "MODEL_HAIKU": s.model_haiku or "",
        }
        fallback_models = (
            ",".join(fb.model for fb in s.model_fallbacks if fb.model)
            if s.model_fallbacks
            else ""
        )
    finally:
        await lease.release()

    state = EcosystemStateStore(ecosystem_state_path()).read()
    profiles = _read_json_dict(_profiles_path())
    profiles[slug] = {
        "name": name,
        "description": payload.description.strip(),
        "models": models_snapshot,
        "disabled_providers": list(state.disabled_providers),
        "fallback_models": fallback_models,
    }
    _write_json_dict(_profiles_path(), profiles)
    return _no_store({"ok": True, "slug": slug, "profile": profiles[slug]})


@router.post("/admin/api/magpie/profiles/use")
async def use_magpie_profile(
    payload: UseProfilePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
) -> JSONResponse:
    require_loopback_admin(request)
    profiles = _read_json_dict(_profiles_path())
    entry = profiles.get(payload.slug.strip())
    if entry is None:
        raise HTTPException(status_code=404, detail="Profile not found.")
    values: dict[str, str] = {}
    models_obj = entry.get("models")
    if isinstance(models_obj, dict):
        for key in ("MODEL", "MODEL_FABLE", "MODEL_OPUS", "MODEL_SONNET", "MODEL_HAIKU"):
            val = models_obj.get(key)
            if isinstance(val, str) and val.strip():
                values[key] = val.strip()
    fb = _str_val(entry, "fallback_models")
    if fb:
        values["MODEL_FALLBACKS"] = fb
    if values:
        await services.admin.apply_admin_config(values)

    disabled_list = sorted(set(_str_list(entry, "disabled_providers")))
    store = EcosystemStateStore(ecosystem_state_path())

    def _mutate_disabled(st: EcosystemState) -> EcosystemState:
        return replace(st, disabled_providers=disabled_list)

    store.mutate(_mutate_disabled)
    return _no_store(
        {
            "ok": True,
            "slug": payload.slug,
            "name": _str_val(entry, "name") or payload.slug,
            "applied_keys": list(values.keys()),
            "disabled_providers": disabled_list,
        }
    )


@router.delete("/admin/api/magpie/profiles/{slug}")
async def delete_magpie_profile(slug: str, request: Request) -> JSONResponse:
    require_loopback_admin(request)
    profiles = _read_json_dict(_profiles_path())
    if slug not in profiles:
        raise HTTPException(status_code=404, detail="Profile not found.")
    del profiles[slug]
    _write_json_dict(_profiles_path(), profiles)
    return _no_store({"ok": True, "deleted": slug})


@router.get("/admin/api/magpie/groups")
async def list_magpie_groups(request: Request) -> JSONResponse:
    require_loopback_admin(request)
    raw = _read_json_dict(_groups_path())
    groups: list[JsonObject] = []
    for slug, entry in sorted(raw.items()):
        strategy = _str_val(entry, "strategy") or "smart"
        groups.append(
            {
                "slug": slug,
                "ref": f"group/{slug}",
                "name": _str_val(entry, "name") or slug,
                "strategy": strategy,
                "strategy_description": _STRATEGY_DESC.get(strategy, ""),
                "models": _str_list(entry, "models"),
                "description": _str_val(entry, "description"),
            }
        )
    return _no_store({"groups": groups})


@router.post("/admin/api/magpie/groups")
async def upsert_magpie_group(
    payload: RoutingGroupPayload,
    request: Request,
) -> JSONResponse:
    require_loopback_admin(request)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a routing group name.")
    cleaned_models = list(dict.fromkeys(m.strip() for m in payload.models if m.strip()))
    if not cleaned_models:
        raise HTTPException(status_code=400, detail="Select at least one model for the group.")
    slug = _slugify(name)
    groups = _read_json_dict(_groups_path())
    groups[slug] = {
        "name": name,
        "strategy": payload.strategy,
        "models": cleaned_models,
        "description": payload.description.strip(),
    }
    _write_json_dict(_groups_path(), groups)
    return _no_store(
        {
            "ok": True,
            "slug": slug,
            "ref": f"group/{slug}",
            "group": groups[slug],
        }
    )


@router.delete("/admin/api/magpie/groups/{slug}")
async def delete_magpie_group(slug: str, request: Request) -> JSONResponse:
    require_loopback_admin(request)
    groups = _read_json_dict(_groups_path())
    if slug not in groups:
        raise HTTPException(status_code=404, detail="Routing group not found.")
    del groups[slug]
    _write_json_dict(_groups_path(), groups)
    return _no_store({"ok": True, "deleted": slug})


@router.post("/admin/api/magpie/groups/{slug}/activate")
async def activate_magpie_group(
    slug: str,
    payload: ActivateGroupPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
) -> JSONResponse:
    require_loopback_admin(request)
    groups = _read_json_dict(_groups_path())
    entry = groups.get(slug.strip())
    if entry is None:
        raise HTTPException(status_code=404, detail="Routing group not found.")
    models = _str_list(entry, "models")
    if not models:
        raise HTTPException(status_code=400, detail="Routing group has no models.")
    primary = models[0]
    fallbacks = ",".join(models[1:]) if len(models) > 1 else ""
    values: dict[str, str] = {}
    if payload.target == "all":
        for env_key in _TIER_ENV_KEY.values():
            values[env_key] = primary
    else:
        values[_TIER_ENV_KEY[payload.target]] = primary
    if fallbacks:
        values["MODEL_FALLBACKS"] = fallbacks
    await services.admin.apply_admin_config(values)
    return _no_store(
        {
            "ok": True,
            "slug": slug,
            "target": payload.target,
            "primary_model": primary,
            "fallback_models": models[1:],
        }
    )
