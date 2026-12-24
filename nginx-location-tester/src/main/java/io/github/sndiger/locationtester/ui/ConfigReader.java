package io.github.sndiger.locationtester.ui;

import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.vfs.VfsUtilCore;
import io.github.sndiger.locationtester.core.ConfigParser;
import io.github.sndiger.locationtester.core.ConfigParser.Source;

import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.nio.file.PathMatcher;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.PatternSyntaxException;

/** Reads configuration text, unsaved editor changes included, and follows include directives. */
final class ConfigReader implements ConfigParser.IncludeResolver {
    private static final long MAX_FILE_SIZE = 5_000_000;

    private final VirtualFile main;

    ConfigReader(VirtualFile main) {
        this.main = main;
    }

    static String text(VirtualFile file) {
        Document document = FileDocumentManager.getInstance().getDocument(file);
        if (document != null) return document.getText();
        try {
            return VfsUtilCore.loadText(file);
        } catch (IOException e) {
            return "";
        }
    }

    /**
     * nginx resolves includes against the folder of nginx.conf. Server paths such as
     * /etc/nginx/conf.d/*.conf rarely exist on the developer's machine, so their tail is also tried
     * next to the main file.
     */
    @Override
    public List<Source> resolve(String pattern, String fromFile) {
        VirtualFile base = main.getParent();
        if (base == null) return List.of();
        String path = pattern;
        if (path.startsWith("/etc/nginx/")) path = path.substring("/etc/nginx/".length());
        else if (path.startsWith("/")) return List.of();
        List<VirtualFile> found = new ArrayList<>();
        collect(base, path.split("/"), 0, found);
        found.sort(Comparator.comparing(VirtualFile::getPath));
        List<Source> out = new ArrayList<>();
        for (VirtualFile f : found) out.add(new Source(f.getPath(), text(f)));
        return out;
    }

    private static void collect(VirtualFile dir, String[] parts, int index, List<VirtualFile> out) {
        String part = parts[index];
        boolean last = index == parts.length - 1;
        if (part.isEmpty() || part.equals(".")) {
            if (!last) collect(dir, parts, index + 1, out);
            return;
        }
        if (part.equals("..")) {
            if (!last && dir.getParent() != null) collect(dir.getParent(), parts, index + 1, out);
            return;
        }
        if (part.matches(".*[*?\\[].*")) {
            PathMatcher matcher;
            try {
                matcher = FileSystems.getDefault().getPathMatcher("glob:" + part);
            } catch (PatternSyntaxException e) {
                return;
            }
            for (VirtualFile child : dir.getChildren()) {
                try {
                    if (!child.getName().startsWith(".") && matcher.matches(Path.of(child.getName()))) visit(child, parts, index, last, out);
                } catch (InvalidPathException ignored) {
                    // A name this system cannot express, so it cannot match either.
                }
            }
        } else {
            VirtualFile child = dir.findChild(part);
            if (child != null) visit(child, parts, index, last, out);
        }
    }

    private static void visit(VirtualFile child, String[] parts, int index, boolean last, List<VirtualFile> out) {
        if (last) {
            if (!child.isDirectory() && child.getLength() < MAX_FILE_SIZE) out.add(child);
        } else if (child.isDirectory()) {
            collect(child, parts, index + 1, out);
        }
    }
}
