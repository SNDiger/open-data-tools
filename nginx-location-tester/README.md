# Location Block Tester

A plugin for JetBrains IDEs (IntelliJ IDEA, WebStorm, PyCharm, PhpStorm, GoLand and others, 2024.2 or newer). Type a URL and see which nginx `server` and `location` block handles it, and why every other block does not. No running nginx, no reload, no network.

- Exact match, longest prefix, `^~`, regular expressions in file order, nested locations.
- Server selection by port, `server_name` (exact, wildcard, regex) and `default_server`.
- Trailing slash redirects of `proxy_pass`, percent-encoding, `..` and `merge_slashes`.
- Follows `include` files and updates while you type, before you save.

Not simulated: `rewrite`, `if`, `try_files`, `error_page` and listen addresses (only the port counts). The tool says so when the chosen block uses `rewrite`, `if` or `try_files`.

## Build and test

Needs JDK 21.

```
./gradlew buildPlugin   # build/distributions/location-tester-<version>.zip
./gradlew test
```

Install the zip with *Settings | Plugins | ⚙ | Install Plugin from Disk*.

`RealNginxTest` generates random configurations, sends the same requests to a real nginx and to the simulation, and requires equal answers. It is skipped when nginx is not installed.

nginx is a trademark of F5, Inc. This project is independent and not affiliated with F5.
