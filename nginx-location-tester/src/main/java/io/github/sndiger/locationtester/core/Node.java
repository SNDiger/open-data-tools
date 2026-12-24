package io.github.sndiger.locationtester.core;

import java.util.ArrayList;
import java.util.List;

/** One nginx directive, with its arguments, position in the source and (for blocks) its children. */
public final class Node {
    public final String name;
    public final List<String> args;
    public final String file;
    public final int offset;
    public final int line;
    public final List<Node> children = new ArrayList<>();
    public boolean block;

    Node(String name, List<String> args, String file, int offset, int line) {
        this.name = name;
        this.args = List.copyOf(args);
        this.file = file;
        this.offset = offset;
        this.line = line;
    }

    public String arg(int index) {
        return index < args.size() ? args.get(index) : "";
    }

    public String header() {
        return args.isEmpty() ? name : name + " " + String.join(" ", args);
    }

    /** First direct child with this name, or null. */
    public Node child(String childName) {
        for (Node c : children) {
            if (c.name.equals(childName)) return c;
        }
        return null;
    }
}
