package io.github.sndiger.locationtester.ui;

import com.intellij.icons.AllIcons;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ModalityState;
import com.intellij.openapi.application.ReadAction;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.fileEditor.FileEditorManagerEvent;
import com.intellij.openapi.fileEditor.FileEditorManagerListener;
import com.intellij.openapi.fileEditor.OpenFileDescriptor;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.ColoredListCellRenderer;
import com.intellij.ui.DocumentAdapter;
import com.intellij.ui.DoubleClickListener;
import com.intellij.ui.SimpleTextAttributes;
import com.intellij.ui.components.JBCheckBox;
import com.intellij.ui.components.JBLabel;
import com.intellij.ui.components.JBList;
import com.intellij.ui.components.JBScrollPane;
import com.intellij.ui.components.JBTextField;
import com.intellij.util.Alarm;
import com.intellij.util.concurrency.AppExecutorUtil;
import com.intellij.util.ui.JBUI;
import io.github.sndiger.locationtester.core.ConfigParser;
import io.github.sndiger.locationtester.core.Node;
import io.github.sndiger.locationtester.core.RequestUrl;
import io.github.sndiger.locationtester.core.RouteResult;
import io.github.sndiger.locationtester.core.RouteResult.Candidate;
import io.github.sndiger.locationtester.core.RouteResult.Status;
import io.github.sndiger.locationtester.core.Router;

import java.awt.BorderLayout;
import java.awt.event.KeyAdapter;
import java.awt.event.KeyEvent;
import java.awt.event.MouseEvent;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import javax.swing.BoxLayout;
import javax.swing.DefaultListModel;
import javax.swing.JList;
import javax.swing.JPanel;
import javax.swing.event.DocumentEvent.EventType;
import org.jetbrains.annotations.NotNull;

/** URL field on top, the decision below it, then every location with the reason it won or lost. */
public final class LocationTesterPanel extends JPanel implements Disposable {
    private static final int DELAY_MS = 250;

    private final Project project;
    private final JBTextField url = new JBTextField("http://localhost/");
    private final JBLabel fileLabel = new JBLabel();
    private final JBCheckBox pin = new JBCheckBox("Keep this file");
    private final DefaultListModel<Row> model = new DefaultListModel<>();
    private final JBList<Row> list = new JBList<>(model);
    private final Alarm alarm = new Alarm(Alarm.ThreadToUse.SWING_THREAD, this);
    private VirtualFile file;

    /** One line of the result. The node is where a double click leads, or null. */
    record Row(Status status, int depth, String title, String detail, Node node) {}

    public LocationTesterPanel(Project project) {
        super(new BorderLayout());
        this.project = project;
        setBorder(JBUI.Borders.empty(6));

        url.getEmptyText().setText("http://example.com/path");
        url.getAccessibleContext().setAccessibleName("URL to test");
        pin.setToolTipText("Stay on this configuration while other files are open. Use it for nginx.conf when you edit an included file.");

        JPanel top = new JPanel(new BorderLayout(JBUI.scale(6), JBUI.scale(4)));
        top.add(new JBLabel("URL:"), BorderLayout.WEST);
        top.add(url, BorderLayout.CENTER);
        JPanel fileRow = new JPanel(new BorderLayout());
        fileRow.add(fileLabel, BorderLayout.CENTER);
        fileRow.add(pin, BorderLayout.EAST);
        JPanel header = new JPanel();
        header.setLayout(new BoxLayout(header, BoxLayout.Y_AXIS));
        header.add(top);
        header.add(fileRow);
        add(header, BorderLayout.NORTH);

        list.setCellRenderer(new Renderer());
        list.getEmptyText().setText("Open an nginx configuration file and type a URL");
        add(new JBScrollPane(list), BorderLayout.CENTER);

        new DoubleClickListener() {
            @Override
            protected boolean onDoubleClick(@NotNull MouseEvent event) {
                return openSelected();
            }
        }.installOn(list);
        list.addKeyListener(new KeyAdapter() {
            @Override
            public void keyPressed(KeyEvent e) {
                if (e.getKeyCode() == KeyEvent.VK_ENTER && openSelected()) e.consume();
            }
        });
        url.getDocument().addDocumentListener(new DocumentAdapter() {
            @Override
            protected void textChanged(@NotNull javax.swing.event.DocumentEvent e) {
                if (e.getType() != EventType.CHANGE) refreshSoon();
            }
        });
        EditorFactory.getInstance().getEventMulticaster().addDocumentListener(new DocumentListener() {
            @Override
            public void documentChanged(@NotNull DocumentEvent event) {
                if (file != null) refreshSoon();
            }
        }, this);
        project.getMessageBus().connect(this).subscribe(FileEditorManagerListener.FILE_EDITOR_MANAGER, new FileEditorManagerListener() {
            @Override
            public void selectionChanged(@NotNull FileEditorManagerEvent event) {
                if (!pin.isSelected()) follow(event.getNewFile());
            }
        });
        VirtualFile[] selected = FileEditorManager.getInstance(project).getSelectedFiles();
        follow(selected.length > 0 ? selected[0] : null);
    }

    static boolean looksLikeConfig(VirtualFile f) {
        if (f == null || f.isDirectory()) return false;
        String name = f.getName().toLowerCase(Locale.ROOT);
        String path = f.getPath().toLowerCase(Locale.ROOT);
        return name.endsWith(".conf") || name.endsWith(".nginx") || name.endsWith(".nginxconf")
                || name.contains("nginx") && !name.endsWith(".md") && !name.endsWith(".yml") && !name.endsWith(".yaml")
                || path.contains("/sites-available/") || path.contains("/sites-enabled/");
    }

    private void follow(VirtualFile next) {
        if (looksLikeConfig(next)) use(next);
        else showFile();
    }

    /** Also called by the editor action, which accepts any file name. */
    public void use(VirtualFile next) {
        file = next;
        showFile();
        refreshSoon();
    }

    void setUrl(String text) {
        url.setText(text);
    }

    int rowCount() {
        return model.size();
    }

    public void focusUrl() {
        url.requestFocusInWindow();
        url.selectAll();
    }

    private void showFile() {
        fileLabel.setText(file == null ? "No configuration file open" : file.getName());
        fileLabel.setToolTipText(file == null ? null : file.getPath());
        pin.setEnabled(file != null);
    }

    private void refreshSoon() {
        alarm.cancelAllRequests();
        alarm.addRequest(this::refresh, DELAY_MS);
    }

    private void refresh() {
        VirtualFile current = file;
        String input = url.getText();
        if (current == null || !current.isValid() || input.isBlank()) {
            model.clear();
            return;
        }
        ReadAction.nonBlocking(() -> rows(current, input))
                .expireWith(this)
                .coalesceBy(this)
                .finishOnUiThread(ModalityState.any(), this::show)
                .submit(AppExecutorUtil.getAppExecutorService());
    }

    static List<Row> rows(VirtualFile config, String input) {
        ConfigParser parser = new ConfigParser(new ConfigReader(config));
        Node root = parser.parse(new ConfigParser.Source(config.getPath(), ConfigReader.text(config)));
        RouteResult result = Router.route(root, RequestUrl.parse(input));
        List<Row> rows = new ArrayList<>();
        if (result.server() != null) {
            Node names = result.server().child("server_name");
            String title = result.server().name.isEmpty() ? "this file" : names == null ? "server" : "server " + String.join(" ", names.args);
            rows.add(new Row(null, 0, title, result.serverReason(), result.server().name.isEmpty() ? null : result.server()));
            if (result.path() != null && result.location() == null) rows.add(new Row(null, 0, "no location", result.locationReason(), result.server()));
        }
        for (String note : result.notes()) rows.add(new Row(Status.UNSUPPORTED, 0, "Note", note, null));
        for (Candidate c : result.candidates()) rows.add(new Row(c.status(), c.depth(), c.location().header(), c.explanation(), c.location()));
        for (String problem : parser.problems) rows.add(new Row(Status.UNSUPPORTED, 0, "Config", problem, null));
        return rows;
    }

    private void show(List<Row> rows) {
        int selected = list.getSelectedIndex();
        model.clear();
        model.addAll(rows);
        int winner = -1;
        for (int i = 0; i < rows.size(); i++) if (rows.get(i).status() == Status.SELECTED) winner = i;
        if (winner >= 0) list.ensureIndexIsVisible(winner);
        if (selected >= 0 && selected < rows.size()) list.setSelectedIndex(selected);
    }

    private boolean openSelected() {
        Row row = list.getSelectedValue();
        if (row == null || row.node() == null) return false;
        VirtualFile target = file != null && file.getPath().equals(row.node().file) ? file
                : LocalFileSystem.getInstance().findFileByPath(row.node().file);
        if (target == null) return false;
        new OpenFileDescriptor(project, target, row.node().offset).navigate(true);
        return true;
    }

    @Override
    public void dispose() {}

    private static final class Renderer extends ColoredListCellRenderer<Row> {
        @Override
        protected void customizeCellRenderer(@NotNull JList<? extends Row> list, Row row, int index, boolean selected, boolean hasFocus) {
            setIpad(JBUI.insetsLeft(6 + row.depth() * 16));
            Status s = row.status();
            setIcon(s == null ? AllIcons.Nodes.Folder : switch (s) {
                case SELECTED -> AllIcons.General.InspectionsOK;
                case UNSUPPORTED -> AllIcons.General.Warning;
                default -> AllIcons.General.Information;
            });
            if (s == Status.NO_MATCH) setIcon(AllIcons.Nodes.EmptyNode);
            append(row.title(), s == Status.SELECTED ? SimpleTextAttributes.REGULAR_BOLD_ATTRIBUTES
                    : s == Status.NO_MATCH ? SimpleTextAttributes.GRAYED_ATTRIBUTES : SimpleTextAttributes.REGULAR_ATTRIBUTES);
            append("   " + row.detail(), SimpleTextAttributes.GRAYED_ATTRIBUTES);
            if (row.node() != null) append("   line " + row.node().line, SimpleTextAttributes.GRAYED_SMALL_ATTRIBUTES);
        }
    }
}
