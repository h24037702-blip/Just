# Veyr V5 - unified model role configuration

- Chat / Vision / Image / Summarizer / Memory Extract / Embedding all keep manual model-ID fallback.
- Automatic model catalog discovery is optional convenience only; a missing `/models` endpoint no longer blocks configuration.
- Vision / Image / Summarizer / Memory Extract / Embedding may each use a different Provider, Base URL and user-visible API Key.
- Summarizer and Memory Extract now persist explicit Provider + model role routing through `veyr_model_role_settings`.
- Vision remains a preprocessing stage; the configured Chat model still produces the final assistant reply.
- Embedding UI now shows catalog selection and manual model ID at the same time.
- Added migration expanding role routing to `vision`, `summarizer`, and `memory_extract`.
