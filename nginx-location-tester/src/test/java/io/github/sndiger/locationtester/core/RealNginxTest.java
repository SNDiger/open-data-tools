package io.github.sndiger.locationtester.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.io.InputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import org.junit.Assume;
import org.junit.Test;

/**
 * Generates random configurations, sends the same requests to a real nginx and to the simulation,
 * and requires the same answer every time. Skipped when nginx is not installed.
 */
public class RealNginxTest {
    private static final String[] SEGMENTS = {"/", "/a", "/a/", "/a/b", "/a/b/", "/ab", "/api", "/api/", "/api/v1/", "/img/", "/img/x.png", "/A"};
    private static final String[] REGEXES = {"\\.png$", "^/a", "^/api/v\\d+/", "b", "\\.(php|png)$", "^/(?<the_id>a|b)/", "/$", "^/A$"};
    private static final String[] PATHS = {"/", "/a", "/a/", "/a/b", "/a/b/c", "/ab", "/A", "/api", "/api/", "/api/v1", "/api/v1/x.php", "/img", "/img/x.png",
            "/a//b", "/a/./b", "/a/../api/", "/a/b/..", "/%61/b", "/a%2Fb", "/a?x=/img/x.png", "/../x", "/a%zz", "//", "/img/X.PNG", "/a/b/.", "/zzz"};
    private static final String[] NAMES = {"one.test", "two.test", "*.one.test", ".two.test", "*.test", "www.*", "~^api\\d+\\.", "~two", "www.one.test"};
    private static final String[] HOSTS = {"one.test", "two.test", "www.one.test", "x.y.one.test", "a.two.test", "www.zzz", "api7.zzz", "none.zzz", "WWW.One.Test", "twotwo.zzz"};

    private int ids;

    private String locations(Random random, int depth, String parentPrefix, int echoPort) {
        StringBuilder out = new StringBuilder();
        Set<String> used = new LinkedHashSet<>();
        int n = random.nextInt(depth == 0 ? 7 : 4);
        for (int i = 0; i < n; i++) {
            int kind = random.nextInt(6);
            boolean regex = kind >= 4;
            String value = regex ? REGEXES[random.nextInt(REGEXES.length)] : SEGMENTS[random.nextInt(SEGMENTS.length)];
            if (!regex && !value.startsWith(parentPrefix)) continue; // nginx refuses these
            if (!used.add((kind == 0 ? "=" : regex ? "~" + kind : "") + value)) continue;
            String modifier = switch (kind) { case 0 -> "= "; case 1 -> "^~ "; case 4 -> "~ "; case 5 -> "~* "; default -> ""; };
            int id = ids++;
            String handler = random.nextInt(3) == 0
                    ? "proxy_pass http://127.0.0.1:" + echoPort + "/id" + id + "?; "
                    : "return 200 id" + id + "; ";
            boolean canNest = kind != 0 && depth < 2;
            out.append("location ").append(modifier).append(value).append(" { ");
            // proxy_pass with a URI is refused inside regular expressions
            boolean plain = !regex && !parentPrefix.equals("");
            out.append(regex || plain ? "return 200 id" + id + "; " : handler);
            if (canNest && random.nextInt(3) == 0) out.append(locations(random, depth + 1, regex ? "no prefix fits here" : value, echoPort));
            out.append("}\n");
        }
        return out.toString();
    }

    @Test
    public void sameAnswerAsRealNginx() throws Exception {
        Path binary = List.of("/usr/sbin/nginx", "/usr/local/sbin/nginx", "/usr/bin/nginx", "/opt/homebrew/bin/nginx").stream()
                .map(Path::of).filter(Files::isExecutable).findFirst().orElse(null);
        Assume.assumeTrue("nginx is not installed", binary != null);

        Random random = new Random(20261224);
        int groups = 40;
        int[] ports = new int[groups + 1];
        List<ServerSocket> held = new ArrayList<>();
        for (int i = 0; i <= groups; i++) {
            ServerSocket s = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
            held.add(s);
            ports[i] = s.getLocalPort();
        }
        for (ServerSocket s : held) s.close();
        int echo = ports[groups];

        // Each port has its own group of servers, so one nginx process checks many configurations.
        StringBuilder http = new StringBuilder("access_log off; server_names_hash_bucket_size 128;\n");
        for (int g = 0; g < groups; g++) {
            int servers = 1 + random.nextInt(4);
            int preferred = random.nextInt(servers + 1);
            Set<String> used = new LinkedHashSet<>();
            for (int s = 0; s < servers; s++) {
                http.append("server { listen 127.0.0.1:").append(ports[g]).append(s == preferred ? " default_server" : "").append(";\n");
                List<String> names = new ArrayList<>();
                for (int k = random.nextInt(3); k > 0; k--) {
                    String name = NAMES[random.nextInt(NAMES.length)];
                    // ".two.test" also claims "two.test"; nginx only warns about duplicates, keep them out.
                    if (used.add(name.startsWith(".") ? name.substring(1) : name)) names.add(name);
                }
                if (!names.isEmpty()) http.append("server_name ").append(String.join(" ", names)).append(";\n");
                if (random.nextInt(4) == 0) http.append("merge_slashes off;\n");
                http.append("add_header X-Server s").append(s).append(" always;\n");
                http.append(locations(random, 0, "", echo));
                http.append("}\n");
            }
        }
        String shared = http.toString();
        Path dir = Files.createTempDirectory("nginx-diff");
        Path conf = dir.resolve("nginx.conf");
        Files.createDirectories(dir.resolve("html"));
        Files.writeString(conf, "daemon off; master_process off; pid " + dir + "/pid; error_log " + dir + "/error.log;\nevents { }\nhttp {\n"
                + "client_body_temp_path " + dir + "/b; proxy_temp_path " + dir + "/p; fastcgi_temp_path " + dir + "/f; uwsgi_temp_path " + dir + "/u; scgi_temp_path " + dir + "/s;\nroot " + dir + "/html;\n"
                + shared + "server { listen 127.0.0.1:" + echo + "; return 200 $uri; }\n}\n");
        Process nginx = new ProcessBuilder(binary.toString(), "-p", dir.toString(), "-c", conf.toString())
                .redirectErrorStream(true).redirectOutput(dir.resolve("out").toFile()).start();
        try {
            waitFor(ports[0], nginx, dir);
            Node root = new ConfigParser(ConfigParser.IncludeResolver.NONE).parse(new ConfigParser.Source("nginx.conf", Files.readString(conf)));
            int checked = 0;
            int redirects = 0;
            List<String> wrong = new ArrayList<>();
            for (int g = 0; g < groups; g++) {
                for (String host : HOSTS) {
                    for (String path : PATHS) {
                        if (random.nextInt(3) != 0) continue;
                        String[] real = ask(ports[g], host, path);
                        RouteResult r = Router.route(root, RequestUrl.parse("http://" + host + ":" + ports[g] + path));
                        String mine = r.path() == null ? "400" : r.slashRedirect() ? "301" : r.location() == null ? "none" : id(r.location());
                        String server = r.path() == null ? "" : r.server().child("add_header").arg(1);
                        if (r.path() == null) real[1] = "";
                        if (r.slashRedirect()) redirects++;
                        checked++;
                        if (!mine.equals(real[0]) || !server.equals(real[1])) {
                            wrong.add(host + ":" + ports[g] + path + " nginx=" + real[0] + "/" + real[1] + " mine=" + mine + "/" + server);
                        }
                    }
                }
            }
            System.out.println("compared with real nginx: " + checked + " requests, " + redirects + " slash redirects, " + wrong.size() + " differences");
            Files.writeString(Path.of(System.getProperty("java.io.tmpdir"), "location-tester-diff.txt"), checked + " " + redirects + " " + wrong.size() + "\n" + String.join("\n", wrong));
            assertEquals(String.join("\n", wrong.subList(0, Math.min(15, wrong.size()))), 0, wrong.size());
            assertTrue(checked > 3000);
            assertTrue(redirects > 0);
        } finally {
            nginx.destroy();
            nginx.waitFor();
        }
    }

    private static String id(Node location) {
        Node r = location.child("return");
        if (r != null) return r.arg(1);
        String target = location.child("proxy_pass").arg(0);
        return target.substring(target.lastIndexOf('/') + 1).replace("?", "");
    }

    private static void waitFor(int port, Process nginx, Path dir) throws Exception {
        for (int i = 0; i < 100; i++) {
            try (Socket s = new Socket(InetAddress.getLoopbackAddress(), port)) {
                return;
            } catch (java.io.IOException e) {
                if (!nginx.isAlive()) throw new IllegalStateException(Files.readString(dir.resolve("out")));
                Thread.sleep(50);
            }
        }
        throw new IllegalStateException("nginx did not start");
    }

    /** Returns {location id | status, X-Server}. */
    private static String[] ask(int port, String host, String path) throws Exception {
        try (Socket s = new Socket(InetAddress.getLoopbackAddress(), port)) {
            s.getOutputStream().write(("GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            InputStream in = s.getInputStream();
            String answer = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            String status = answer.substring(9, 12);
            String server = "";
            for (String line : answer.split("\r\n")) {
                if (line.startsWith("X-Server: ")) server = line.substring(10);
            }
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("id\\d+").matcher(answer.substring(answer.indexOf("\r\n\r\n")));
            String where = status.equals("200") && m.find() ? m.group() : status.equals("404") || status.equals("403") ? "none" : status;
            return new String[] {where, server};
        }
    }
}
