"""Curated free-tier token budgets and keyless provider directory."""

from dataclasses import dataclass

from uni_claude.core.json_types import JsonObject, JsonValue


@dataclass(frozen=True, slots=True)
class FreeTierEntry:
    """Published free-tier allowance metadata for one provider."""

    provider_id: str
    display_name: str
    monthly_tokens_millions: float
    rpm_hint: str
    keyless: bool
    signup_url: str
    highlights: str

    def to_json(self) -> JsonObject:
        return {
            "provider_id": self.provider_id,
            "display_name": self.display_name,
            "monthly_tokens_millions": self.monthly_tokens_millions,
            "rpm_hint": self.rpm_hint,
            "keyless": self.keyless,
            "signup_url": self.signup_url,
            "highlights": self.highlights,
        }


FREE_TIER_DIRECTORY: tuple[FreeTierEntry, ...] = (
    FreeTierEntry(
        provider_id="groq",
        display_name="Groq",
        monthly_tokens_millions=450.0,
        rpm_hint="30 RPM / 14.4K RPD",
        keyless=False,
        signup_url="https://console.groq.com/keys",
        highlights="Ultra-fast LPU inference (Llama 3.3 70B, GPT-OSS 120B, Qwen).",
    ),
    FreeTierEntry(
        provider_id="cerebras",
        display_name="Cerebras",
        monthly_tokens_millions=300.0,
        rpm_hint="30 RPM / 1M TPD",
        keyless=False,
        signup_url="https://cloud.cerebras.ai/",
        highlights="Wafer-scale extreme tokens/sec speed for coding loops.",
    ),
    FreeTierEntry(
        provider_id="gemini",
        display_name="Google AI Studio",
        monthly_tokens_millions=600.0,
        rpm_hint="15 RPM / 1M+ ctx",
        keyless=False,
        signup_url="https://aistudio.google.com/apikey",
        highlights="Huge 1M+ context windows on Gemini Flash & Pro tiers.",
    ),
    FreeTierEntry(
        provider_id="nvidia_nim",
        display_name="NVIDIA NIM",
        monthly_tokens_millions=500.0,
        rpm_hint="Free dev credits",
        keyless=False,
        signup_url="https://build.nvidia.com/",
        highlights="Nemotron 3.5 Lightning/Super, Mistral Large, DeepSeek, Kimi.",
    ),
    FreeTierEntry(
        provider_id="open_router",
        display_name="OpenRouter (:free)",
        monthly_tokens_millions=150.0,
        rpm_hint="20 RPM / 50-1000 RPD",
        keyless=False,
        signup_url="https://openrouter.ai/keys",
        highlights="Dozens of `:free` models behind one key with auto-rotation.",
    ),
    FreeTierEntry(
        provider_id="mistral",
        display_name="Mistral AI",
        monthly_tokens_millions=1000.0,
        rpm_hint="Free Experiment plan",
        keyless=False,
        signup_url="https://console.mistral.ai/api-keys/",
        highlights="Generous monthly tokens across Mistral Large & Codestral.",
    ),
    FreeTierEntry(
        provider_id="mistral_codestral",
        display_name="Codestral IDE",
        monthly_tokens_millions=250.0,
        rpm_hint="Free coding endpoint",
        keyless=False,
        signup_url="https://console.mistral.ai/codestral",
        highlights="Dedicated low-latency code completion & FIM endpoint.",
    ),
    FreeTierEntry(
        provider_id="sambanova",
        display_name="SambaNova Cloud",
        monthly_tokens_millions=150.0,
        rpm_hint="Free developer tier",
        keyless=False,
        signup_url="https://cloud.sambanova.ai/apis",
        highlights="High-throughput Llama & DeepSeek-R1 endpoints.",
    ),
    FreeTierEntry(
        provider_id="cloudflare",
        display_name="Cloudflare Workers AI",
        monthly_tokens_millions=120.0,
        rpm_hint="10K neurons / day",
        keyless=False,
        signup_url="https://dash.cloudflare.com/",
        highlights="Global edge inference with daily neuron reset.",
    ),
    FreeTierEntry(
        provider_id="huggingface",
        display_name="Hugging Face",
        monthly_tokens_millions=60.0,
        rpm_hint="Free Inference tier",
        keyless=False,
        signup_url="https://huggingface.co/settings/tokens",
        highlights="Broad open-weights model catalog via HF Router.",
    ),
    FreeTierEntry(
        provider_id="cohere",
        display_name="Cohere",
        monthly_tokens_millions=100.0,
        rpm_hint="20 RPM / 1K RPD trial",
        keyless=False,
        signup_url="https://dashboard.cohere.com/api-keys",
        highlights="Strong tool use and RAG-ready Command models.",
    ),
    FreeTierEntry(
        provider_id="github_models",
        display_name="GitHub Models",
        monthly_tokens_millions=100.0,
        rpm_hint="Free with GitHub PAT",
        keyless=False,
        signup_url="https://github.com/settings/tokens",
        highlights="GPT-4.1, Llama, and DeepSeek using a GitHub PAT.",
    ),
    FreeTierEntry(
        provider_id="kilo",
        display_name="Kilo Gateway",
        monthly_tokens_millions=80.0,
        rpm_hint="Free gateway models",
        keyless=True,
        signup_url="https://kilo.ai/",
        highlights="Instant zero-friction coding gateway models.",
    ),
    FreeTierEntry(
        provider_id="pollinations",
        display_name="Pollinations AI",
        monthly_tokens_millions=120.0,
        rpm_hint="Shared free capacity",
        keyless=True,
        signup_url="https://enter.pollinations.ai/",
        highlights="Community-powered multi-model OpenAI-compatible free tier.",
    ),
    FreeTierEntry(
        provider_id="electronhub",
        display_name="ElectronHub",
        monthly_tokens_millions=90.0,
        rpm_hint="Free daily credits",
        keyless=False,
        signup_url="https://app.electronhub.ai/",
        highlights="Multi-provider OpenAI-compatible free daily credit pool.",
    ),
    FreeTierEntry(
        provider_id="airforce",
        display_name="Api.Airforce",
        monthly_tokens_millions=100.0,
        rpm_hint="Free multi-model tier",
        keyless=False,
        signup_url="https://panel.api.airforce/",
        highlights="Broad catalog of fast open & frontier models via /v1.",
    ),
    FreeTierEntry(
        provider_id="voidai",
        display_name="VoidAI",
        monthly_tokens_millions=75.0,
        rpm_hint="Free daily gateway",
        keyless=False,
        signup_url="https://voidai.app/dashboard",
        highlights="Daily free-tier gateway tokens with OpenAI-compat /v1.",
    ),
    FreeTierEntry(
        provider_id="glhf",
        display_name="GLHF.chat",
        monthly_tokens_millions=100.0,
        rpm_hint="Free OpenAI-compat HF gateway",
        keyless=False,
        signup_url="https://glhf.chat/users/settings/api",
        highlights="Serve open-weight HuggingFace models via /api/openai/v1.",
    ),
    FreeTierEntry(
        provider_id="kluster",
        display_name="Kluster AI",
        monthly_tokens_millions=120.0,
        rpm_hint="Fast serverless open models",
        keyless=False,
        signup_url="https://platform.kluster.ai/",
        highlights="High-throughput Llama, DeepSeek, and Qwen inference.",
    ),
    FreeTierEntry(
        provider_id="inference_net",
        display_name="Inference.net",
        monthly_tokens_millions=100.0,
        rpm_hint="Free starter credits",
        keyless=False,
        signup_url="https://inference.net/dashboard",
        highlights="Low-latency serverless inference with OpenAI /v1.",
    ),
    FreeTierEntry(
        provider_id="parasail",
        display_name="Parasail",
        monthly_tokens_millions=75.0,
        rpm_hint="Serverless OpenAI-compat",
        keyless=False,
        signup_url="https://www.parasail.io/",
        highlights="Fast distributed inference for coding & chat models.",
    ),
    FreeTierEntry(
        provider_id="ollama",
        display_name="Ollama (Local)",
        monthly_tokens_millions=0.0,
        rpm_hint="Unlimited (local GPU)",
        keyless=True,
        signup_url="https://ollama.com/",
        highlights="Zero quota, 100% private unlimited local inference.",
    ),
    FreeTierEntry(
        provider_id="lmstudio",
        display_name="LM Studio (Local)",
        monthly_tokens_millions=0.0,
        rpm_hint="Unlimited (local GPU)",
        keyless=True,
        signup_url="https://lmstudio.ai/",
        highlights="Desktop local model server on localhost:1234.",
    ),
    FreeTierEntry(
        provider_id="vllm",
        display_name="vLLM (Local)",
        monthly_tokens_millions=0.0,
        rpm_hint="Unlimited (local GPU)",
        keyless=True,
        signup_url="https://docs.vllm.ai/",
        highlights="Production-grade high-throughput local OpenAI server.",
    ),
)


def free_tier_summary(configured_provider_ids: set[str]) -> JsonObject:
    """Summarize total catalog vs active stacked free-tier monthly token budgets."""
    total_catalog_m = sum(
        entry.monthly_tokens_millions for entry in FREE_TIER_DIRECTORY
    )
    active_m = sum(
        entry.monthly_tokens_millions
        for entry in FREE_TIER_DIRECTORY
        if entry.provider_id in configured_provider_ids
    )
    providers_json: list[JsonValue] = []
    for entry in FREE_TIER_DIRECTORY:
        row = dict(entry.to_json())
        row["configured"] = entry.provider_id in configured_provider_ids
        providers_json.append(row)

    return {
        "total_catalog_providers": len(FREE_TIER_DIRECTORY),
        "configured_free_providers": sum(
            1
            for entry in FREE_TIER_DIRECTORY
            if entry.provider_id in configured_provider_ids
        ),
        "total_catalog_monthly_tokens_millions": round(total_catalog_m, 1),
        "active_monthly_tokens_millions": round(active_m, 1),
        "keyless_count": sum(1 for entry in FREE_TIER_DIRECTORY if entry.keyless),
        "providers": providers_json,
    }
