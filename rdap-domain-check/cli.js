#!/usr/bin/env node
// Usage: node rdap-domain-check/cli.js example.com mybrand.io ... [--dns] > domains.jsonl
import { Http, Bootstrap, normalizeDomain, checkDomain } from './rdap.js';

const args = process.argv.slice(2);
const domains = [...new Set(args.filter((a) => !a.startsWith('--')).map(normalizeDomain).filter(Boolean))];
if (!domains.length) {
    console.error('Usage: node rdap-domain-check/cli.js example.com another.io [--dns]');
    process.exit(1);
}
const http = new Http();
const boot = new Bootstrap(http);
await boot.load();
for (const d of domains) {
    try {
        console.log(JSON.stringify(await checkDomain(http, boot, d, { withDns: args.includes('--dns') })));
    } catch (err) {
        console.log(JSON.stringify({ domain: d, availability: 'unknown', error: String(err.message || err) }));
    }
}
