from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    pulseops_env: str = "development"
    use_canned_copilot_answers: bool = True
    use_live_copilot: bool = False
    pydantic_ai_model: str | None = None
    pydantic_ai_gateway_api_key: str | None = None
    pydantic_ai_gateway_base_url: str | None = None
    openai_api_key: str | None = None
    anthropic_api_key: str | None = None
    logfire_token: str | None = None

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
