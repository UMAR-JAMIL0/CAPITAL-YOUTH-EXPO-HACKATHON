# Local account analysis cache

Phase 4 stores one JSON file per analyzed username in this directory. Each file contains normalized public profile/timeline data, the raw provider payloads returned for that analysis, the assessment result, request audit entries, credits used, and timestamps.

The JSON files are ignored by Git so live public-account data and provider response history are not committed. Use `GET /api/accounts/history?username=<name>` to list cached results.
