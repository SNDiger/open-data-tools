package io.github.sndiger.locationtester.ui;

import com.intellij.openapi.command.WriteCommandAction;
import com.intellij.openapi.util.Disposer;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.testFramework.fixtures.BasePlatformTestCase;
import io.github.sndiger.locationtester.core.RouteResult.Status;
import java.util.List;

public class PanelTest extends BasePlatformTestCase {
    private static LocationTesterPanel.Row winner(List<LocationTesterPanel.Row> rows) {
        return rows.stream().filter(r -> r.status() == Status.SELECTED).findFirst().orElseThrow();
    }

    public void testIncludesAndUnsavedText() {
        myFixture.addFileToProject("etc/conf.d/b.conf", "location ~ \\.php$ { }");
        myFixture.addFileToProject("etc/conf.d/a.conf", "location /app/ { }");
        VirtualFile main = myFixture.addFileToProject("etc/nginx.conf",
                "http { server { include /etc/nginx/conf.d/*.conf; } }").getVirtualFile();
        var rows = LocationTesterPanel.rows(main, "/app/x.php");
        assertEquals("location ~ \\.php$", winner(rows).title());
        assertTrue(winner(rows).node().file.endsWith("etc/conf.d/b.conf"));
        assertEquals("location /app/", winner(LocationTesterPanel.rows(main, "/app/x")).title());

        myFixture.openFileInEditor(main);
        WriteCommandAction.runWriteCommandAction(getProject(),
                () -> myFixture.getEditor().getDocument().setText("server { location = /app/x { } }"));
        assertEquals("location = /app/x", winner(LocationTesterPanel.rows(main, "/app/x")).title());
    }

    public void testPanelAndRegistration() {
        LocationTesterPanel panel = new LocationTesterPanel(getProject());
        Disposer.register(getTestRootDisposable(), panel);
        assertNotNull(com.intellij.openapi.actionSystem.ActionManager.getInstance().getAction("io.github.sndiger.locationtester.TestUrl"));
        VirtualFile conf = myFixture.addFileToProject("sites-available/shop", "").getVirtualFile();
        assertTrue(LocationTesterPanel.looksLikeConfig(conf));
        assertFalse(LocationTesterPanel.looksLikeConfig(myFixture.addFileToProject("a.md", "").getVirtualFile()));
        assertFalse(LocationTesterPanel.looksLikeConfig(null));
    }

    /** Draws the panel to build/panel.png, for the store listing and for a look at the layout. */
    public void testDrawPanel() throws Exception {
        VirtualFile conf = myFixture.addFileToProject("shop.conf", """
                server {
                    listen 80 default_server;
                    server_name shop.example.com;

                    location = / { return 200 home; }
                    location / { try_files $uri /index.php; }
                    location /images/ { expires 30d; }
                    location ^~ /static/ { root /srv; }
                    location ~* \\.(png|jpg|css)$ { expires 7d; }
                    location /api/ {
                        proxy_pass http://backend;
                        location ~ ^/api/v\\d+/admin { deny all; }
                    }
                    location @fallback { proxy_pass http://old; }
                }
                """).getVirtualFile();
        myFixture.openFileInEditor(conf);
        LocationTesterPanel panel = new LocationTesterPanel(getProject());
        Disposer.register(getTestRootDisposable(), panel);
        panel.setUrl("http://shop.example.com/images/logo.png?v=3");
        long end = System.currentTimeMillis() + 10_000;
        while (panel.rowCount() == 0 && System.currentTimeMillis() < end) {
            com.intellij.testFramework.PlatformTestUtil.dispatchAllEventsInIdeEventQueue();
            Thread.sleep(20);
        }
        assertEquals(9, panel.rowCount());
        int width = 1000;
        int height = 330;
        panel.setSize(width, height);
        layoutAll(panel);
        var image = new java.awt.image.BufferedImage(width * 2, height * 2, java.awt.image.BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.scale(2, 2);
        panel.printAll(g);
        g.dispose();
        javax.imageio.ImageIO.write(image, "png", new java.io.File(System.getProperty("panel.png")));
    }

    private static void layoutAll(java.awt.Container c) {
        c.doLayout();
        for (java.awt.Component child : c.getComponents()) if (child instanceof java.awt.Container k) layoutAll(k);
    }
}
