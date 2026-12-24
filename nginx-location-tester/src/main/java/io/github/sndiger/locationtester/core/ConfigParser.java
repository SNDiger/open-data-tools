package io.github.sndiger.locationtester.core;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/**
 * Tolerant parser for nginx configuration text. It never throws on half-typed input: problems are
 * collected and parsing goes on, because the text usually comes from an open editor.
 */
public final class ConfigParser {
    /** Resolves the argument of an include directive to zero or more parsed files. */
    public interface IncludeResolver {
        List<Source> resolve(String pattern, String fromFile);

        IncludeResolver NONE = (pattern, from) -> List.of();
    }

    public record Source(String file, String text) {}

    private static final int MAX_INCLUDE_DEPTH = 20;

    private final IncludeResolver resolver;
    private final Deque<String> includeStack = new ArrayDeque<>();
    public final List<String> problems = new ArrayList<>();

    private String text;
    private String file;
    private int pos;
    private int line;

    public ConfigParser(IncludeResolver resolver) {
        this.resolver = resolver;
    }

    /** Returns a synthetic root whose children are the top-level directives. */
    public Node parse(Source source) {
        Node root = new Node("", List.of(), source.file(), 0, 1);
        root.block = true;
        parseInto(root, source);
        return root;
    }

    private void parseInto(Node parent, Source source) {
        if (includeStack.contains(source.file()) || includeStack.size() >= MAX_INCLUDE_DEPTH) {
            problems.add("Include loop at " + source.file());
            return;
        }
        String savedText = text;
        String savedFile = file;
        int savedPos = pos;
        int savedLine = line;
        includeStack.push(source.file());
        text = source.text();
        file = source.file();
        pos = 0;
        line = 1;
        parseBlock(parent, true);
        includeStack.pop();
        text = savedText;
        file = savedFile;
        pos = savedPos;
        line = savedLine;
    }

    private void parseBlock(Node parent, boolean topLevel) {
        List<String> words = new ArrayList<>();
        int start = -1;
        int startLine = 0;
        while (true) {
            skipBlanks();
            if (pos >= text.length()) {
                if (!words.isEmpty()) problems.add(file + ":" + startLine + ": missing \";\" after " + words.get(0));
                if (!topLevel) problems.add(file + ": missing \"}\"");
                return;
            }
            char c = text.charAt(pos);
            if (c == '}') {
                pos++;
                if (!words.isEmpty()) {
                    problems.add(file + ":" + startLine + ": missing \";\" after " + words.get(0));
                    words.clear();
                }
                if (!topLevel) return;
                problems.add(file + ":" + line + ": unexpected \"}\"");
                continue;
            }
            if (c == ';') {
                pos++;
                if (!words.isEmpty()) finishDirective(parent, words, start, startLine, false);
                words.clear();
                continue;
            }
            if (c == '{') {
                pos++;
                if (words.isEmpty()) {
                    problems.add(file + ":" + line + ": unexpected \"{\"");
                    parseBlock(new Node("", List.of(), file, pos, line), false);
                } else {
                    finishDirective(parent, words, start, startLine, true);
                    words.clear();
                }
                continue;
            }
            if (words.isEmpty()) {
                start = pos;
                startLine = line;
            }
            words.add(readWord());
        }
    }

    private void finishDirective(Node parent, List<String> words, int start, int startLine, boolean block) {
        Node node = new Node(words.get(0), words.subList(1, words.size()), file, start, startLine);
        node.block = block;
        if (block) {
            if (node.name.endsWith("_by_lua_block")) {
                skipRawBlock();
            } else {
                parseBlock(node, false);
            }
        }
        if (node.name.equals("include") && !block && !node.args.isEmpty()) {
            List<Source> sources = resolver.resolve(node.arg(0), node.file);
            // Included files are parsed in place, as if their text stood here.
            for (Source source : sources) parseInto(parent, source);
            if (sources.isEmpty() && !node.arg(0).matches(".*[*?\\[].*")) {
                problems.add(node.file + ":" + node.line + ": cannot read " + node.arg(0));
            }
            return;
        }
        parent.children.add(node);
    }

    private void skipBlanks() {
        while (pos < text.length()) {
            char c = text.charAt(pos);
            if (c == '\n') line++;
            if (c == '#') {
                while (pos < text.length() && text.charAt(pos) != '\n') pos++;
            } else if (Character.isWhitespace(c) || c == '\uFEFF') {
                pos++;
            } else {
                return;
            }
        }
    }

    /** Same rules as ngx_conf_read_token: quotes only count at the start of a word. */
    private String readWord() {
        StringBuilder out = new StringBuilder();
        char first = text.charAt(pos);
        if (first == '"' || first == '\'') {
            pos++;
            while (pos < text.length() && text.charAt(pos) != first) {
                if (text.charAt(pos) == '\\' && pos + 1 < text.length()) {
                    readEscape(out);
                } else {
                    if (text.charAt(pos) == '\n') line++;
                    out.append(text.charAt(pos++));
                }
            }
            pos++;
            return out.toString();
        }
        while (pos < text.length()) {
            char c = text.charAt(pos);
            if (c == '\\' && pos + 1 < text.length()) {
                readEscape(out);
                continue;
            }
            if (c == '$' && pos + 1 < text.length() && text.charAt(pos + 1) == '{') {
                out.append("${");
                pos += 2;
                continue;
            }
            if (Character.isWhitespace(c) || c == ';' || c == '{') break;
            out.append(c);
            pos++;
        }
        return out.toString();
    }

    private void readEscape(StringBuilder out) {
        char next = text.charAt(pos + 1);
        switch (next) {
            case '"', '\'', '\\' -> out.append(next);
            case 't' -> out.append('\t');
            case 'r' -> out.append('\r');
            case 'n' -> out.append('\n');
            default -> {
                if (next == '\n') line++;
                out.append('\\').append(next);
            }
        }
        pos += 2;
    }

    /** Lua code: skip to the matching brace, ignoring braces inside strings and comments. */
    private void skipRawBlock() {
        int depth = 1;
        while (pos < text.length() && depth > 0) {
            char c = text.charAt(pos++);
            if (c == '\n') line++;
            else if (c == '{') depth++;
            else if (c == '}') depth--;
            else if (c == '-' && pos < text.length() && text.charAt(pos) == '-') {
                while (pos < text.length() && text.charAt(pos) != '\n') pos++;
            } else if (c == '"' || c == '\'') {
                while (pos < text.length() && text.charAt(pos) != c && text.charAt(pos) != '\n') {
                    pos += text.charAt(pos) == '\\' ? 2 : 1;
                }
                pos = Math.min(pos + 1, text.length());
                if (pos > 0 && text.charAt(pos - 1) == '\n') line++;
            }
        }
    }
}
