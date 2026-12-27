"""Shared filesystem paths for Uni-Claude configuration."""

from pathlib import Path

UC_CONFIG_DIRNAME = ".uni-claude"
UNI_CLAUDE_ENV_FILENAME = ".env"
LEGACY_FCC_CONFIG_DIRNAME = ".fcc"
LEGACY_FCC_DATABASE_FILENAME = "fcc.db"
LEGACY_REPO_DIRNAME = "uni-claude"
LEGACY_FCC_REPO_DIRNAME = "free-claude-code"
LEGACY_XDG_CONFIG_DIRNAME = ".config"
MESSAGING_STATE_DIRNAME = "agent_workspace"
UC_LOGS_DIRNAME = "logs"
SERVER_LOG_FILENAME = "server.log"
SERVER_STARTUP_LOG_FILENAME = "startup.log"
CODEX_MODEL_CATALOG_FILENAME = "codex-model-catalog.json"
AUTH_DIRNAME = "auth"
OPENAI_AUTH_FILENAME = "openai.json"
OPENAI_AUTH_LOCK_FILENAME = "openai.lock"
CONFIG_LOCK_FILENAME = "config.lock"
SERVER_STARTUP_LOCK_FILENAME = "server.startup.lock"
SERVER_OWNER_LOCK_FILENAME = "server.owner.lock"
UC_TEMP_DIRNAME = "tmp"
LAUNCHER_TEMP_DIRNAME = "launchers"
CODE_STATE_DIRNAME = "code"
UC_DATABASE_FILENAME = "uni_claude.db"
CODE_DATABASE_FILENAME = "code.db"
CODE_LOCK_FILENAME = "code.lock"


def legacy_fcc_config_dir_path() -> Path:
    """Return the former FCC config directory for one-time migration."""

    return Path.home() / LEGACY_FCC_CONFIG_DIRNAME


def legacy_fcc_database_path() -> Path:
    """Return the former FCC database path for one-time migration."""

    return legacy_fcc_config_dir_path() / LEGACY_FCC_DATABASE_FILENAME


def config_dir_path() -> Path:
    """Return the default user config directory."""

    return Path.home() / UC_CONFIG_DIRNAME


def managed_env_path() -> Path:
    """Return the default user-managed env file path."""

    return config_dir_path() / UNI_CLAUDE_ENV_FILENAME


def config_lock_path() -> Path:
    """Return the cross-process managed-config migration lock path."""

    return config_dir_path() / CONFIG_LOCK_FILENAME


def server_startup_lock_path() -> Path:
    """Return the lock launchers hold while starting one shared uc-server."""

    return config_dir_path() / SERVER_STARTUP_LOCK_FILENAME


def server_owner_lock_path() -> Path:
    """Return the lock held by one server through all configuration restarts."""

    return config_dir_path() / SERVER_OWNER_LOCK_FILENAME


def launcher_temp_dir_path() -> Path:
    """Return the base directory for private native launcher configuration."""

    return config_dir_path() / UC_TEMP_DIRNAME / LAUNCHER_TEMP_DIRNAME


def uc_database_path() -> Path:
    """Return the shared Uni-Claude database path."""
    return config_dir_path() / UC_DATABASE_FILENAME


def legacy_code_database_path() -> Path:
    """Return the former Code database path for startup relocation."""
    return config_dir_path() / CODE_STATE_DIRNAME / CODE_DATABASE_FILENAME


def code_lock_path() -> Path:
    """Return the exclusive Code sessions process-lock path."""
    return config_dir_path() / CODE_STATE_DIRNAME / CODE_LOCK_FILENAME


def legacy_env_paths() -> tuple[Path, ...]:
    """Return legacy user env paths that can be migrated to ~/.uni-claude/.env."""

    home = Path.home()
    return (
        home / LEGACY_FCC_CONFIG_DIRNAME / UNI_CLAUDE_ENV_FILENAME,
        home / LEGACY_REPO_DIRNAME / UNI_CLAUDE_ENV_FILENAME,
        home
        / LEGACY_XDG_CONFIG_DIRNAME
        / LEGACY_REPO_DIRNAME
        / UNI_CLAUDE_ENV_FILENAME,
        home / LEGACY_FCC_REPO_DIRNAME / UNI_CLAUDE_ENV_FILENAME,
        home
        / LEGACY_XDG_CONFIG_DIRNAME
        / LEGACY_FCC_REPO_DIRNAME
        / UNI_CLAUDE_ENV_FILENAME,
    )


def messaging_state_dir_path() -> Path:
    """Return the managed messaging state directory."""

    return config_dir_path() / MESSAGING_STATE_DIRNAME


def server_log_path() -> Path:
    """Return the canonical server log path."""

    return config_dir_path() / UC_LOGS_DIRNAME / SERVER_LOG_FILENAME


def server_startup_log_path() -> Path:
    """Return the latest automatic owner's output before runtime logging starts."""

    return config_dir_path() / UC_LOGS_DIRNAME / SERVER_STARTUP_LOG_FILENAME


def codex_model_catalog_path() -> Path:
    """Return the generated Codex model catalog path."""

    return config_dir_path() / CODEX_MODEL_CATALOG_FILENAME


def claude_desktop_disconnect_path() -> Path:
    return config_dir_path() / "claude-desktop-disconnect.json"


def ecosystem_state_path() -> Path:
    """Return the unified cross-interface ecosystem state file path."""
    return config_dir_path() / "ecosystem_state.json"


def backups_dir_path() -> Path:
    """Return directory storing configuration and state backup archives."""
    return config_dir_path() / "backups"


def quota_usage_path() -> Path:
    """Return the aggregated API quota and token usage ledger path."""
    return config_dir_path() / "quota_usage.json"


def shims_dir_path() -> Path:
    """Return the PATH shim directory for targeted client auto-start."""
    return config_dir_path() / "shims"


def claude_commands_dir_path() -> Path:
    """Return the native Claude Code slash-commands directory."""
    return Path.home() / ".claude" / "commands"


def openai_auth_path() -> Path:
    """Return Uni-Claude's private ChatGPT credential file path."""

    return config_dir_path() / AUTH_DIRNAME / OPENAI_AUTH_FILENAME


def openai_auth_lock_path() -> Path:
    """Return the cross-process lock path for ChatGPT credentials."""

    return config_dir_path() / AUTH_DIRNAME / OPENAI_AUTH_LOCK_FILENAME


def github_copilot_auth_path() -> Path:
    """Return Uni-Claude connection state; native Copilot retains credentials."""
    return config_dir_path() / AUTH_DIRNAME / "github_copilot.json"
