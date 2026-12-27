"""One-paste API key format recognition, masking, and smart model recommendation."""

import re
from collections.abc import Sequence
from dataclasses import dataclass

from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.core.smart_routing import model_quality_score

_PREFIX_RULES: tuple[tuple[str, float, str, tuple[str, ...]], ...] = (
    ("sk-ant-", 0.99, "Anthropic Claude key prefix", ("anthropic",)),
    ("nvapi-", 0.99, "NVIDIA NIM API key prefix", ("nvidia_nim",)),
    ("gsk_", 0.99, "Groq API key prefix", ("groq",)),
    ("sk-or-v1-", 0.99, "OpenRouter v1 key prefix", ("open_router",)),
    ("sk-or-", 0.98, "OpenRouter key prefix", ("open_router",)),
    ("aiza", 0.98, "Google AI Studio / Gemini key prefix", ("gemini",)),
    ("aq.", 0.98, "Google AI / Gemini key prefix", ("gemini",)),
    ("hf_", 0.98, "Hugging Face token prefix", ("huggingface",)),
    ("csk-", 0.98, "Cerebras API key prefix", ("cerebras",)),
    ("xai-", 0.98, "xAI Grok API key prefix", ("xai",)),
    ("sk-proj-", 0.98, "OpenAI project API key prefix", ("openai_api",)),
    ("sk-svcacct-", 0.98, "OpenAI service-account key prefix", ("openai_api",)),
    ("sk-admin-", 0.97, "OpenAI admin key prefix", ("openai_api",)),
    ("sk-kimi-", 0.97, "Moonshot Kimi key prefix", ("kimi", "kimi_code")),
    ("github_pat_", 0.96, "GitHub fine-grained PAT prefix", ("github_models",)),
    ("ghp_", 0.95, "GitHub personal access token prefix", ("github_models",)),
    ("ghu_", 0.95, "GitHub OAuth user token prefix", ("github_models",)),
    ("gho_", 0.95, "GitHub OAuth token prefix", ("github_models",)),
    ("fw_", 0.95, "Fireworks AI key prefix", ("fireworks",)),
    ("fk-", 0.94, "Fireworks AI key prefix", ("fireworks",)),
    ("vck_", 0.95, "Vercel AI Gateway key prefix", ("vercel_ai_gateway",)),
    ("tgp_v1_", 0.95, "Together AI key prefix", ("together",)),
    ("pplx-", 0.99, "Perplexity API key prefix", ("perplexity",)),
    ("up_", 0.97, "Upstage Solar API key prefix", ("upstage",)),
)

_RECOMMENDED_MODELS_BY_PROVIDER: dict[str, str] = {
    "anthropic": "claude-sonnet-4-5",
    "openai_api": "gpt-4.1",
    "gemini": "gemini-3-flash-preview",
    "open_router": "meta-llama/llama-3.3-70b-instruct:free",
    "nvidia_nim": "nvidia/nemotron-3.5-lightning-30b-a3b",
    "groq": "openai/gpt-oss-120b",
    "deepseek": "deepseek-chat",
    "mistral": "mistral-large-latest",
    "codestral": "codestral-latest",
    "cerebras": "llama-3.3-70b",
    "sambanova": "Meta-Llama-3.3-70B-Instruct",
    "xai": "grok-3",
    "kimi": "kimi-k2-0711-preview",
    "kimi_code": "kimi-for-coding",
    "fireworks": "accounts/fireworks/models/deepseek-v3",
    "together": "deepseek-ai/DeepSeek-V3",
    "deepinfra": "deepseek-ai/DeepSeek-V3",
    "huggingface": "Qwen/Qwen2.5-Coder-32B-Instruct",
    "github_models": "gpt-4.1",
    "vercel_ai_gateway": "anthropic/claude-sonnet-4",
    "zai_api": "glm-4.5",
    "zai_coding": "glm-4.5",
    "perplexity": "sonar-pro",
    "baseten": "deepseek-ai/DeepSeek-V3-0324",
    "hyperbolic": "deepseek-ai/DeepSeek-V3",
    "upstage": "solar-pro2",
    "stepfun": "step-2-16k",
    "ai21": "jamba-large-1.7",
}

_DOT_SECRET_RE = re.compile(r"^[A-Za-z0-9]{16,}\.[A-Za-z0-9_-]{8,}$")


@dataclass(frozen=True, slots=True)
class SmartKeyMatch:
    """One ranked provider candidate for a pasted API key."""

    provider_id: str
    display_name: str
    confidence: float
    reason: str


@dataclass(frozen=True, slots=True)
class SmartKeyDetection:
    """Normalized key classification without exposing raw credentials in public fields."""

    normalized_key: str
    masked_preview: str
    primary: SmartKeyMatch | None
    candidates: tuple[SmartKeyMatch, ...]
    ambiguous: bool


def normalize_pasted_key(raw_key: str) -> str:
    """Strip whitespace, quotes, trailing punctuation, and accidental Bearer prefix."""
    cleaned = raw_key.strip()
    if (cleaned.startswith('"') and cleaned.endswith('"')) or (
        cleaned.startswith("'") and cleaned.endswith("'")
    ):
        cleaned = cleaned[1:-1].strip()
    if cleaned.lower().startswith("bearer "):
        cleaned = cleaned[7:].strip()
    return cleaned.rstrip(",;").strip()


def redact_api_key_preview(key: str) -> str:
    """Return a non-recoverable masked key preview such as `gsk_****a1b2`."""
    if len(key) <= 8:
        return "*" * max(4, len(key))
    head = key[:4]
    tail = key[-4:]
    return f"{head}****{tail}"


def _build_match(
    provider_id: str, confidence: float, reason: str
) -> SmartKeyMatch | None:
    descriptor = PROVIDER_CATALOG.get(provider_id)
    if descriptor is None or descriptor.credential_env is None:
        return None
    return SmartKeyMatch(
        provider_id=provider_id,
        display_name=descriptor.display_name,
        confidence=confidence,
        reason=reason,
    )


def detect_api_key_candidates(raw_key: str) -> SmartKeyDetection:
    """Infer likely providers from a pasted API key's structure and prefix."""
    cleaned = normalize_pasted_key(raw_key)
    if not cleaned:
        return SmartKeyDetection(
            normalized_key="",
            masked_preview="",
            primary=None,
            candidates=(),
            ambiguous=False,
        )
    preview = redact_api_key_preview(cleaned)
    lowered = cleaned.lower()

    for prefix, confidence, reason, provider_ids in _PREFIX_RULES:
        if lowered.startswith(prefix):
            matches = tuple(
                match
                for pid in provider_ids
                if (match := _build_match(pid, confidence, reason)) is not None
            )
            if matches:
                return SmartKeyDetection(
                    normalized_key=cleaned,
                    masked_preview=preview,
                    primary=matches[0],
                    candidates=matches,
                    ambiguous=len(matches) > 1,
                )

    candidate_specs: list[tuple[str, float, str]] = []
    if lowered.startswith("sk-") and len(cleaned) >= 16:
        candidate_specs.extend(
            (
                ("deepseek", 0.65, "Standard sk- key (DeepSeek / OpenAI-compatible)"),
                ("openai_api", 0.60, "Standard sk- key (OpenAI API)"),
                ("kimi", 0.50, "Standard sk- key (Moonshot Kimi)"),
                ("siliconflow", 0.45, "Standard sk- key (SiliconFlow)"),
                ("open_router", 0.40, "Standard sk- key (OpenRouter)"),
            )
        )
    elif _DOT_SECRET_RE.match(cleaned):
        candidate_specs.extend(
            (
                ("zai_api", 0.72, "Dotted token format (Z.ai API)"),
                ("zai_coding", 0.68, "Dotted token format (Z.ai Coding Plan)"),
            )
        )
    elif len(cleaned) >= 24:
        candidate_specs.extend(
            (
                ("mistral", 0.55, "Alphanumeric token (Mistral)"),
                ("codestral", 0.50, "Alphanumeric token (Codestral)"),
                ("together", 0.45, "Alphanumeric token (Together AI)"),
                ("deepinfra", 0.42, "Alphanumeric token (DeepInfra)"),
                ("sambanova", 0.40, "Alphanumeric token (SambaNova)"),
                ("nvidia_nim", 0.35, "Alphanumeric token (NVIDIA NIM)"),
            )
        )

    matches = tuple(
        match
        for pid, conf, reason in candidate_specs
        if (match := _build_match(pid, conf, reason)) is not None
    )
    return SmartKeyDetection(
        normalized_key=cleaned,
        masked_preview=preview,
        primary=matches[0] if matches else None,
        candidates=matches,
        ambiguous=bool(matches),
    )


def recommended_model_for_provider(
    provider_id: str,
    catalog_models: Sequence[str] = (),
) -> str | None:
    """Choose the strongest coding/general model for one provider."""
    bare_models = [
        model.partition("/")[2] if "/" in model else model
        for model in catalog_models
        if model.strip()
    ]
    if bare_models:
        return max(
            bare_models,
            key=lambda model_id: model_quality_score(provider_id, model_id),
        )
    return _RECOMMENDED_MODELS_BY_PROVIDER.get(provider_id)
