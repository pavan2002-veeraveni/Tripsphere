from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    python_env: str = "development"
    python_port: int = 8000
    python_service_token: str = "tripsphere_internal_service_token_dev"
    database_readonly_url: str = ""
    occupancy_surge_threshold: float = 0.80
    occupancy_surge_multiplier: str = "1.10"
    high_demand_threshold: float = 0.90
    high_demand_multiplier: str = "1.20"


settings = Settings()
