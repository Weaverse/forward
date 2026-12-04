# Feature: Agent Ready discovery files

| Field            | Value                                                    |
| ---------------- | -------------------------------------------------------- |
| **Status**       | in-review                                                |
| **Owner**        | @hta218                                                  |
| **Issue**        | [#141](https://github.com/Weaverse/forward/issues/141)   |
| **Branch**       | `feat/agent-ready`                                       |
| **Created**      | 2026-12-04                                               |
| **Last Updated** | 2026-12-04                                               |

## Original Prompt

> Make the Forward demo pass the remaining Agent Ready
> (isyourstoreagentready.com) checks it controls (Weaverse/builder#3809):
> upgrade `@weaverse/hydrogen` to 6.7.0, serve `/agents.md` and `/llms.txt`
> with `serveAgentsMd`, and advertise the UCP profile with `rel="ucp"`.

## Summary

`/agents.md` and `/llms.txt` are root route handlers that call the SDK's
`serveAgentsMd` with the existing private Storefront read client in the
default market, and `siteBaseUrl()` as the origin of every link. The root
layout renders `<link rel="ucp" href="/.well-known/ucp">` in `<head>` until
`ShopifyScripts` renders it itself (Shopify/hydrogen#4154). Page responses do
not get Hydrogen's UCP `Link` header, as Hydrogen 2026.10.4's release notes
ask for Next.js.
