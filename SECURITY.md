# Security Policy

## Supported Versions

Only the latest deployed build of **Relic Rift** is actively supported with security updates.

## Built-In Security Safeguards

- Server-side secrets (`GEMINI_API_KEY`) are loaded strictly from environment variables and never shipped in the frontend bundle.
- Protected `/api/gemini/*` routes require a verified Firebase Auth ID token (`Authorization: Bearer`), enforce strict origin allowlisting, validate request payloads, and apply bounded per-user rate limits.
- Firestore collections enforce default-deny security rules with owner scoping, atomic trade escrow validation, and cross-checked public rankings.

## Reporting a Vulnerability

If you discover a security issue, please report it privately to the project maintainer rather than opening a public issue. Include steps to reproduce and affected endpoints or rules so it can be verified and patched promptly.
