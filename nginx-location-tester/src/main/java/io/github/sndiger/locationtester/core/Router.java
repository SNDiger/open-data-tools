package io.github.sndiger.locationtester.core;

import io.github.sndiger.locationtester.core.RouteResult.Candidate;
import io.github.sndiger.locationtester.core.RouteResult.Status;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * Follows nginx's own selection order: listen port, server_name, then ngx_http_core_find_location()
 * (longest prefix first, nested locations, then regular expressions in file order).
 */
public final class Router {
    private static final Set<String> SLASH_REDIRECT_HANDLERS =
            Set.of("proxy_pass", "fastcgi_pass", "uwsgi_pass", "scgi_pass", "memcached_pass", "grpc_pass");
    private static final Pattern GROUP_NAME = Pattern.compile("\\(\\?(?:P?<([A-Za-z_][A-Za-z0-9_]*)>|'([A-Za-z_][A-Za-z0-9_]*)')");

    private final Map<Node, String> trace = new IdentityHashMap<>();
    private final Map<Node, Status> status = new IdentityHashMap<>();

    private Router() {}

    public static RouteResult route(Node root, RequestUrl url) {
        return new Router().run(root, url);
    }

    // ---- servers ----

    /** All HTTP server blocks. A file with bare locations counts as one server. */
    public static List<Node> servers(Node root) {
        List<Node> out = new ArrayList<>();
        collectServers(root, out);
        if (out.isEmpty() && root.child("location") != null) out.add(root);
        return out;
    }

    private static void collectServers(Node node, List<Node> out) {
        for (Node child : node.children) {
            if (child.name.equals("server") && child.block) out.add(child);
            else if (child.name.equals("http")) collectServers(child, out);
        }
    }

    private record Listen(int port, boolean isDefault) {}

    private static List<Listen> listens(Node server) {
        List<Listen> out = new ArrayList<>();
        for (Node d : server.children) {
            if (!d.name.equals("listen") || d.args.isEmpty()) continue;
            String address = d.arg(0);
            if (address.startsWith("unix:")) continue;
            boolean isDefault = d.args.contains("default_server") || d.args.contains("default");
            int colon = address.lastIndexOf(':');
            String port = colon > address.lastIndexOf(']') ? address.substring(colon + 1)
                    : address.matches("\\d+") ? address : "80";
            try {
                out.add(new Listen(Integer.parseInt(port), isDefault));
            } catch (NumberFormatException e) {
                // A port range such as 8000-8010
                String[] range = port.split("-");
                if (range.length == 2 && range[0].matches("\\d{1,5}") && range[1].matches("\\d{1,5}")) {
                    int end = Math.min(65535, Integer.parseInt(range[1]));
                    for (int p = Integer.parseInt(range[0]); p <= end; p++) out.add(new Listen(p, isDefault));
                }
            }
        }
        if (out.isEmpty() && server.child("listen") == null) out.add(new Listen(80, false));
        return out;
    }

    private RouteResult run(Node root, RequestUrl url) {
        List<String> notes = new ArrayList<>();
        List<Node> all = servers(root);
        if (all.isEmpty()) return empty(notes, "No server or location block in this file.");

        List<Node> onPort = new ArrayList<>();
        Node byDefaultFlag = null;
        for (Node s : all) {
            if (url.port() <= 0) {
                onPort.add(s);
                continue;
            }
            for (Listen l : listens(s)) {
                if (l.port() != url.port()) continue;
                if (!onPort.contains(s)) onPort.add(s);
                if (l.isDefault() && byDefaultFlag == null) byDefaultFlag = s;
            }
        }
        if (onPort.isEmpty() && all.size() == 1 && all.get(0) == root) onPort.add(root);
        if (onPort.isEmpty()) return empty(notes, "No server block listens on port " + url.port() + ".");

        String[] why = new String[1];
        Node fallback = byDefaultFlag != null ? byDefaultFlag : onPort.get(0);
        Node server = matchName(onPort, url.host(), why, notes);
        if (server == null) {
            server = fallback;
            why[0] = byDefaultFlag != null ? "default_server for port " + url.port()
                    : onPort.size() == 1 ? "only server on this port"
                    : "no server_name matches, first server on this port is the default";
        }

        // Plain HTTP: the request line is read before the Host header, so the port's default server
        // decides about slashes. With TLS the name is already known from SNI.
        boolean merge = !"off".equals(inherited(root, url.https() ? server : fallback, "merge_slashes"));
        String path = url.normalizedPath(merge);
        if (path == null) {
            notes.add("nginx answers 400: the path has a bad escape or leaves the root.");
            return new RouteResult(null, server, why[0], null, "", false, List.of(), notes);
        }
        addServerNotes(server, notes);

        Outcome outcome = new Outcome();
        find(server, path, outcome);
        List<Candidate> candidates = new ArrayList<>();
        describe(server, 0, path, outcome.location, candidates);
        String reason = outcome.location == null
                ? "No location matches. The server block itself handles the request."
                : trace.get(outcome.location);
        if (outcome.location != null) addLocationNotes(outcome.location, notes);
        return new RouteResult(path, server, why[0], outcome.location, reason, outcome.redirect, candidates, notes);
    }

    private static RouteResult empty(List<String> notes, String message) {
        notes.add(message);
        return new RouteResult(null, null, "", null, "", false, List.of(), notes);
    }

    private static String inherited(Node root, Node server, String directive) {
        Node own = server.child(directive);
        if (own != null) return own.arg(0);
        Node http = root.child("http");
        Node outer = http != null ? http.child(directive) : root.child(directive);
        return outer != null ? outer.arg(0) : null;
    }

    /** Exact name, longest leading wildcard, longest trailing wildcard, first regular expression. */
    private static Node matchName(List<Node> servers, String host, String[] why, List<String> notes) {
        Map<String, Node> exact = new HashMap<>();
        Node head = null;
        Node tail = null;
        Node regex = null;
        String headName = "";
        String tailName = "";
        String regexName = "";
        for (Node s : servers) {
            for (Node d : s.children) {
                if (!d.name.equals("server_name")) continue;
                for (String raw : d.args) {
                    if (raw.startsWith("~")) {
                        // Host names are lower case by now and nginx compiles these without case.
                        Pattern p = compile(raw.substring(1), true);
                        if (p == null) notes.add("Cannot evaluate server_name " + raw);
                        else if (regex == null && p.matcher(host).find()) {
                            regex = s;
                            regexName = raw;
                        }
                        continue;
                    }
                    String name = raw.toLowerCase(Locale.ROOT);
                    if (name.startsWith(".")) {
                        exact.putIfAbsent(name.substring(1), s);
                        name = "*" + name;
                    }
                    if (name.startsWith("*.")) {
                        String suffix = name.substring(1);
                        if (host.endsWith(suffix) && host.length() > suffix.length() && name.length() > headName.length()) {
                            head = s;
                            headName = name;
                        }
                    } else if (name.endsWith(".*")) {
                        String prefix = name.substring(0, name.length() - 1);
                        if (host.startsWith(prefix) && host.length() > prefix.length() && name.length() > tailName.length()) {
                            tail = s;
                            tailName = name;
                        }
                    } else {
                        exact.putIfAbsent(name, s);
                    }
                }
            }
        }
        if (host.isEmpty()) return null;
        if (exact.containsKey(host)) {
            why[0] = "server_name " + host;
            return exact.get(host);
        }
        if (head != null) {
            why[0] = "server_name " + headName;
            return head;
        }
        if (tail != null) {
            why[0] = "server_name " + tailName;
            return tail;
        }
        if (regex != null) why[0] = "server_name " + regexName;
        return regex;
    }

    // ---- locations ----

    enum Kind { EXACT, PREFIX, PREFIX_NO_REGEX, REGEX, REGEX_NO_CASE, NAMED }

    static Kind kind(Node location) {
        String first = location.arg(0);
        if (location.args.size() >= 2) {
            return switch (first) {
                case "=" -> Kind.EXACT;
                case "^~" -> Kind.PREFIX_NO_REGEX;
                case "~" -> Kind.REGEX;
                case "~*" -> Kind.REGEX_NO_CASE;
                default -> Kind.PREFIX;
            };
        }
        // nginx also accepts the modifier glued to the value.
        if (first.startsWith("=")) return Kind.EXACT;
        if (first.startsWith("^~")) return Kind.PREFIX_NO_REGEX;
        if (first.startsWith("~*")) return Kind.REGEX_NO_CASE;
        if (first.startsWith("~")) return Kind.REGEX;
        if (first.startsWith("@")) return Kind.NAMED;
        return Kind.PREFIX;
    }

    static String value(Node location) {
        if (location.args.size() >= 2) return location.arg(1);
        String first = location.arg(0);
        return switch (kind(location)) {
            case EXACT, REGEX -> first.substring(1);
            case PREFIX_NO_REGEX, REGEX_NO_CASE -> first.substring(2);
            default -> first;
        };
    }

    private static final class Outcome {
        Node location;
        boolean redirect;
    }

    private enum Found { DECLINED, AGAIN, OK }

    private static List<Node> locations(Node parent) {
        List<Node> out = new ArrayList<>();
        for (Node c : parent.children) {
            if (c.name.equals("location") && c.block && !c.args.isEmpty()) out.add(c);
        }
        return out;
    }

    /** Mirrors ngx_http_core_find_location(). */
    private Found find(Node parent, String path, Outcome outcome) {
        List<Node> locations = locations(parent);
        Node best = null;
        Node bestExact = null;
        for (Node l : locations) {
            Kind kind = kind(l);
            String value = value(l);
            if (kind == Kind.EXACT) {
                if (path.equals(value)) bestExact = l;
            } else if (kind == Kind.PREFIX || kind == Kind.PREFIX_NO_REGEX) {
                if (path.startsWith(value) && (best == null || value.length() > value(best).length())) best = l;
            }
        }
        if (bestExact != null) {
            outcome.location = bestExact;
            trace.put(bestExact, "exact match, the search stops here");
            return Found.OK;
        }
        boolean wholePath = best != null && value(best).equals(path);
        for (Node l : locations) {
            if (wholePath) break;
            Kind kind = kind(l);
            if ((kind == Kind.PREFIX || kind == Kind.PREFIX_NO_REGEX || kind == Kind.EXACT)
                    && value(l).equals(path + "/") && redirectsToSlash(l)) {
                outcome.location = l;
                outcome.redirect = true;
                trace.put(l, "nginx answers 301 and adds the trailing slash, because this location passes requests on");
                return Found.OK;
            }
        }

        Found result = Found.DECLINED;
        boolean noRegex = false;
        if (best != null) {
            outcome.location = best;
            noRegex = kind(best) == Kind.PREFIX_NO_REGEX;
            trace.put(best, noRegex ? "longest matching prefix, and ^~ skips the regular expressions"
                    : "longest matching prefix, no regular expression matches");
            result = find(best, path, outcome);
            if (result == Found.OK) return result;
            result = Found.AGAIN;
        }
        if (noRegex) return result;
        for (Node l : locations) {
            Kind kind = kind(l);
            if (kind != Kind.REGEX && kind != Kind.REGEX_NO_CASE) continue;
            Pattern p = compile(value(l), kind == Kind.REGEX_NO_CASE);
            if (p == null) {
                status.put(l, Status.UNSUPPORTED);
                continue;
            }
            if (p.matcher(path).find()) {
                outcome.location = l;
                trace.put(l, "first regular expression that matches, in file order");
                find(l, path, outcome);
                return Found.OK;
            }
        }
        return result;
    }

    private static boolean redirectsToSlash(Node location) {
        for (Node c : location.children) {
            if (SLASH_REDIRECT_HANDLERS.contains(c.name)) return true;
        }
        return false;
    }

    private void describe(Node parent, int depth, String path, Node selected, List<Candidate> out) {
        for (Node l : locations(parent)) {
            Kind kind = kind(l);
            Status s;
            String text;
            if (l == selected) {
                s = Status.SELECTED;
                text = trace.get(l);
            } else if (kind == Kind.NAMED) {
                s = Status.NO_MATCH;
                text = "named location, only reached by an internal redirect";
            } else if (status.get(l) == Status.UNSUPPORTED) {
                s = Status.UNSUPPORTED;
                text = "this regular expression cannot be evaluated here";
            } else if (matches(l, kind, path)) {
                s = Status.MATCHED_NOT_USED;
                text = whyNotUsed(l, kind, selected);
            } else {
                s = Status.NO_MATCH;
                text = "does not match";
            }
            out.add(new Candidate(l, depth, s, text));
            describe(l, depth + 1, path, selected, out);
        }
    }

    private static boolean matches(Node l, Kind kind, String path) {
        return switch (kind) {
            case EXACT -> path.equals(value(l));
            case PREFIX, PREFIX_NO_REGEX -> path.startsWith(value(l));
            case REGEX, REGEX_NO_CASE -> {
                Pattern p = compile(value(l), kind == Kind.REGEX_NO_CASE);
                yield p != null && p.matcher(path).find();
            }
            case NAMED -> false;
        };
    }

    private static String whyNotUsed(Node l, Kind kind, Node selected) {
        if (selected == null) return "matches, but its parent location is not chosen";
        if (contains(l, selected)) return "matches, and a location nested inside it is chosen";
        Kind winner = kind(selected);
        boolean regexWinner = winner == Kind.REGEX || winner == Kind.REGEX_NO_CASE;
        if (winner == Kind.EXACT) return "matches, but an exact location wins";
        if (kind == Kind.REGEX || kind == Kind.REGEX_NO_CASE) {
            return regexWinner ? "matches, but another regular expression is checked first"
                    : "matches, but regular expressions are not checked after the chosen location";
        }
        return regexWinner ? "matches, but a regular expression beats a plain prefix"
                : "matches, but a longer prefix wins";
    }

    private static boolean contains(Node parent, Node wanted) {
        for (Node c : parent.children) {
            if (c == wanted || contains(c, wanted)) return true;
        }
        return false;
    }

    /** nginx searches (not full-matches) with PCRE; the few syntax differences are rewritten. */
    static Pattern compile(String regex, boolean ignoreCase) {
        String java = GROUP_NAME.matcher(regex).replaceAll("(");
        try {
            return Pattern.compile(java, ignoreCase ? Pattern.CASE_INSENSITIVE : 0);
        } catch (PatternSyntaxException e) {
            return null;
        }
    }

    // ---- what the simulation leaves out ----

    private static void addServerNotes(Node server, List<String> notes) {
        for (Node c : server.children) {
            if (c.name.equals("return")) {
                notes.add("The server block has \"" + c.header() + "\" (line " + c.line + "), which answers before any location is searched.");
            } else if (c.name.equals("rewrite") || c.name.equals("if")) {
                notes.add("The server block has \"" + c.header() + "\" (line " + c.line + "), which can change the path first. It is not simulated.");
            }
        }
    }

    private static void addLocationNotes(Node location, List<String> notes) {
        for (Node c : location.children) {
            switch (c.name) {
                case "rewrite", "try_files" -> notes.add("\"" + c.header() + "\" (line " + c.line
                        + ") can send the request to another location. It is not simulated.");
                case "if" -> notes.add("\"" + c.header() + "\" (line " + c.line + ") is not simulated.");
                default -> { }
            }
        }
    }
}
