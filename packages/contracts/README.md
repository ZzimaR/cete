# @cete/contracts

Shared data and pure helpers for the browser, workers and host adapters. Keep these modules independent of React, Node APIs, Core, Electron and DSH.

| Topic | Owner |
| --- | --- |
| API path names, request shapes | [route.ts](src/route.ts), [requests.ts](src/requests.ts) |
| Stored and public records, room and permission IDs | [types.ts](src/types.ts) |
| Session identity and access | [sessions/catalog.ts](src/sessions/catalog.ts) |
| General settings, defaults and limits | [settings.ts](src/settings.ts) |
| Provider protocols, model capabilities | [providers.ts](src/providers.ts), [reasoning.ts](src/reasoning.ts) |
| Agent defaults, role content and avatars | [butler.ts](src/butler.ts), [roles.ts](src/roles.ts), [avatars.ts](src/avatars.ts) |

Add a named export path in [package.json](package.json) for a new module consumed outside this package. Preserve persisted IDs and explicit public projections. TypeScript request types do not validate wire input. See [Core](../core/README.md) for runtime checks.
