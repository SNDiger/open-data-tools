package io.github.sndiger.locationtester.core;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** A URL as typed by the user, split the way nginx sees it. */
public record RequestUrl(boolean https, String host, int port, String rawPath) {

    public static RequestUrl parse(String input) {
        String s = input.trim();
        boolean https = false;
        String host = "";
        int port = -1;
        int scheme = s.indexOf("://");
        if (scheme >= 0) {
            https = s.substring(0, scheme).equalsIgnoreCase("https");
            s = s.substring(scheme + 3);
        }
        if (!s.startsWith("/")) {
            int end = s.length();
            for (int i = 0; i < s.length(); i++) {
                if ("/?#".indexOf(s.charAt(i)) >= 0) {
                    end = i;
                    break;
                }
            }
            String authority = s.substring(0, end);
            s = s.substring(end);
            authority = authority.substring(authority.indexOf('@') + 1);
            int colon = authority.lastIndexOf(':');
            if (colon > authority.lastIndexOf(']')) {
                try {
                    port = Integer.parseInt(authority.substring(colon + 1));
                } catch (NumberFormatException ignored) {
                    port = -1;
                }
                authority = authority.substring(0, colon);
            }
            host = authority.toLowerCase(Locale.ROOT);
            if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        }
        boolean portKnown = port > 0;
        if (!portKnown && (scheme >= 0 || !host.isEmpty())) port = https ? 443 : 80;
        if (!s.startsWith("/")) s = "/" + s;
        return new RequestUrl(https, host, port, s);
    }

    /**
     * The path locations are compared with: without query, percent-decoded, "." and ".." resolved,
     * repeated slashes merged. Returns null when nginx would answer 400.
     */
    public String normalizedPath(boolean mergeSlashes) {
        String s = rawPath;
        int fragment = s.indexOf('#');
        if (fragment >= 0) s = s.substring(0, fragment);
        int query = s.indexOf('?');
        if (query >= 0) s = s.substring(0, query);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] in = s.getBytes(StandardCharsets.UTF_8);
        for (int i = 0; i < in.length; i++) {
            if (in[i] != '%') {
                bytes.write(in[i]);
                continue;
            }
            if (i + 2 >= in.length) return null;
            int hi = Character.digit(in[i + 1], 16);
            int lo = Character.digit(in[i + 2], 16);
            if (hi < 0 || lo < 0 || hi + lo == 0) return null;
            bytes.write(hi * 16 + lo);
            i += 2;
        }
        String decoded = bytes.toString(StandardCharsets.UTF_8);

        List<String> parts = new ArrayList<>();
        String[] segments = decoded.substring(1).split("/", -1);
        for (int i = 0; i < segments.length; i++) {
            String segment = segments[i];
            boolean last = i == segments.length - 1;
            if (segment.equals(".")) {
                if (last) parts.add("");
            } else if (segment.equals("..")) {
                if (parts.isEmpty()) return null;
                parts.remove(parts.size() - 1);
                if (last) parts.add("");
            } else if (segment.isEmpty() && mergeSlashes && !last) {
                // merged with the previous slash
            } else {
                parts.add(segment);
            }
        }
        return "/" + String.join("/", parts);
    }
}
