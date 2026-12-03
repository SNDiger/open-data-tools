# Domain availability and WHOIS data with RDAP (no API key)

RDAP (RFC 9082/9083) is the JSON successor of WHOIS. ICANN no longer requires gTLD registries to run port-43 WHOIS, so RDAP is now the reliable way to check whether a domain is registered and to read its registrar, creation date and expiry date.

This folder has a small client (`rdap.js`) and a command-line script (`cli.js`).

## Quick start

```bash
node rdap-domain-check/cli.js mybrand.com mybrand.io mybrand.ai
node rdap-domain-check/cli.js example.co.uk --dns      # add MX, NS, A, TXT records via DNS-over-HTTPS
```

Each line of output has `availability` (`available`, `registered`, `likely available`, `unknown`), registrar, `createdAt`, `expiresAt`, `daysToExpiry`, status codes and name servers.

## How it works

1. Load the IANA bootstrap file `https://data.iana.org/rdap/dns.json`, which maps each TLD to its registry's RDAP server.
2. Ask `{server}domain/{name}`. HTTP 404 means the domain is not registered; 200 returns the record.
3. Follow the registrar's own RDAP link when the registry record lacks registrar details.
4. For TLDs without RDAP, fall back to DNS (NXDOMAIN means likely available).

Rate limits differ by registry; the client retries on 429 with `Retry-After`.

## Hosted version

To check thousands of names, combine names with TLD lists, or call it from an AI agent as an MCP tool, use [Domain Availability Checker & WHOIS (RDAP) + DNS on Apify](https://apify.com/rotiro/domain-checker).
