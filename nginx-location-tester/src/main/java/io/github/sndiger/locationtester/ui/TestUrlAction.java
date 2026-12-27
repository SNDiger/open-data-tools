package io.github.sndiger.locationtester.ui;

import com.intellij.openapi.actionSystem.ActionPlaces;
import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.CommonDataKeys;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.wm.ToolWindow;
import com.intellij.openapi.wm.ToolWindowManager;
import com.intellij.ui.content.Content;
import org.jetbrains.annotations.NotNull;

/** Editor popup and Find Action entry: opens the tool window on the current file. */
public final class TestUrlAction extends AnAction implements DumbAware {
    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public void update(@NotNull AnActionEvent e) {
        VirtualFile file = e.getData(CommonDataKeys.VIRTUAL_FILE);
        boolean usable = e.getProject() != null && file != null && !file.isDirectory();
        // The popup menu only shows it for likely nginx files; Find Action offers it for any file.
        e.getPresentation().setEnabledAndVisible(usable && (!ActionPlaces.EDITOR_POPUP.equals(e.getPlace()) || LocationTesterPanel.looksLikeConfig(file)));
    }

    @Override
    public void actionPerformed(@NotNull AnActionEvent e) {
        Project project = e.getProject();
        VirtualFile file = e.getData(CommonDataKeys.VIRTUAL_FILE);
        if (project == null || file == null) return;
        ToolWindow window = ToolWindowManager.getInstance(project).getToolWindow(LocationTesterToolWindowFactory.ID);
        if (window == null) return;
        window.activate(() -> {
            Content content = window.getContentManager().getContent(0);
            if (content != null && content.getComponent() instanceof LocationTesterPanel panel) {
                panel.use(file);
                panel.focusUrl();
            }
        });
    }
}
