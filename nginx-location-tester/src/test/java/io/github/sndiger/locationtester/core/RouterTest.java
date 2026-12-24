package io.github.sndiger.locationtester.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.List;
import org.junit.Test;

public class RouterTest {
    private static RouteResult route(String config, String url) {
        Node root = new ConfigParser(ConfigParser.IncludeResolver.NONE).parse(new ConfigParser.Source("t.conf", config));
        return Router.route(root, RequestUrl.parse(url));
    }

    private static String header(RouteResult r) {
        return r.location() == null ? null : r.location().header();
    }

    private static final String DOCS = """
            http {
              server {
                listen 80; server_name example.com;
                location = / { }
                location / { }
                location /documents/ { }
                location ^~ /images/ { }
                location ~* \\.(gif|jpg|jpeg)$ { }
              }
            }
            """;

    @Test
    public void exampleFromTheNginxManual() {
        assertEquals("location = /", header(route(DOCS, "/")));
        assertEquals("location /", header(route(DOCS, "/index.html")));
        assertEquals("location /documents/", header(route(DOCS, "http://example.com/documents/document.html")));
        assertEquals("location ^~ /images/", header(route(DOCS, "/images/1.gif")));
        assertEquals("location ~* \\.(gif|jpg|jpeg)$", header(route(DOCS, "/documents/1.jpg")));
    }

    @Test
    public void quantifierBracesMustBeQuotedButUnderscoreGroupNamesWork() {
        String c = "server { location ~ \"^/a{2}$\" { } location ~ ^/u/(?<user_id>\\d+)$ { } }";
        assertEquals("location ~ ^/a{2}$", header(route(c, "/aa")));
        assertEquals("location ~ ^/u/(?<user_id>\\d+)$", header(route(c, "/u/12")));
    }

    @Test
    public void bareLocationsAndHalfTypedInputDoNotFail() {
        assertEquals("location /a", header(route("location /a { proxy_pass http://x", "/a/b")));
        assertNull(route("", "/").server());
        assertNull(route("server { listen 80; } }}} ;; {", "/x").location());
    }

    @Test
    public void luaBlocksAndCommentsAreSkipped() {
        String c = """
                server {
                  # location /no { }
                  location /lua { content_by_lua_block { local t = { a = "}" } -- } stray
                    ngx.say(t.a) } }
                  location /after { }
                }
                """;
        RouteResult r = route(c, "/after");
        assertEquals("location /after", header(r));
        assertEquals(5, r.location().line);
    }

    @Test
    public void explainsServerReturnAndUnknownPort() {
        RouteResult r = route("server { listen 80; return 301 https://$host$request_uri; location / { } }", "http://a/");
        assertTrue(r.notes().get(0).contains("answers before any location"));
        r = route("server { listen 80; }", "https://a/");
        assertNull(r.server());
        assertTrue(r.notes().get(0).contains("443"));
    }

    @Test
    public void includesAreReadInPlaceAndLoopsStop() {
        ConfigParser p = new ConfigParser((pattern, from) -> pattern.equals("loc.conf")
                ? List.of(new ConfigParser.Source("loc.conf", "location /inc { }\ninclude loc.conf;")) : List.of());
        Node root = p.parse(new ConfigParser.Source("main.conf", "server { include loc.conf; include none.conf; include x/*.conf; location / { } }"));
        RouteResult r = Router.route(root, RequestUrl.parse("/inc/1"));
        assertEquals("loc.conf", r.location().file);
        assertEquals(2, p.problems.size());
        assertFalse(p.problems.toString().contains("x/*"));
    }
}
