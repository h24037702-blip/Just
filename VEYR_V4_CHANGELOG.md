# Veyr V4

- Provider API Key moves into the Veyr UI as a user-readable/editable value. The full key can be revealed and edited; legacy secret_name remains compatibility-only.
- Vision is an explicit model role. Vision preprocesses image input into a hidden observation; the selected Chat model remains the final speaker.
- Image generation remains a separate model role and no longer depends on OpenRouter-only provider filtering.
- Web Search API Key is editable in Veyr settings rather than requiring Dashboard-only secret configuration.
- Embedding continues to reuse the unified Provider catalogue.
- Game Mode UI is recolored to the Veyr low-saturation grey-green / steel-blue palette.
- Added migration 20261127070000_veyr_visible_provider_keys_and_model_roles.sql.
