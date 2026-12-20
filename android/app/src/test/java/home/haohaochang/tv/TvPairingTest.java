package home.haohaochang.tv;

import static org.junit.Assert.*;

import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.view.View;
import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28, qualifiers = "w960dp-h540dp-land-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class TvPairingTest {
  @Test public void retriesFailedCheckThenAcknowledgesWithRoomToken() throws Exception {
    String qr;
    try (var input = getClass().getResourceAsStream("/pair-test.png")) {
      qr = "data:image/png;base64," + java.util.Base64.getEncoder().encodeToString(input.readAllBytes());
    }
    AtomicInteger checks = new AtomicInteger();
    AtomicReference<String> receipt = new AtomicReference<>();
    try (LocalNas nas = new LocalNas((path, headers, body) -> {
      if (path.equals("/api/tv-pairing"))
        return new LocalNas.Reply(200, RoomApi.object("id", "test", "pollKey", "private",
            "qr", qr, "code", "184602").toString());
      if (path.endsWith("/check")) {
        if (checks.incrementAndGet() == 1) return new LocalNas.Reply(200, "{\"status\":\"waiting\"}");
        if (checks.get() == 2) return new LocalNas.Reply(503, "{}");
        return new LocalNas.Reply(200, RoomApi.object("status", "approved",
            "token", "room-test", "receipt", "ack-test").toString());
      }
      if (path.endsWith("/connected")) receipt.set(headers + body);
      return new LocalNas.Reply(200, "{}");
    })) {
      SharedPreferences prefs = RuntimeEnvironment.getApplication().getSharedPreferences("connection", 0);
      prefs.edit().putString("server", nas.origin()).apply();
      try (var controller = Robolectric.buildActivity(MainActivity.class).setup()) {
        for (int i = 0; i < 100 && checks.get() == 0; i++) {
          Thread.sleep(20);
          Shadows.shadowOf(Looper.getMainLooper()).idle();
        }
        View root = controller.get().findViewById(android.R.id.content);
        root.measure(View.MeasureSpec.makeMeasureSpec(960, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(540, View.MeasureSpec.EXACTLY));
        root.layout(0, 0, 960, 540);
        Bitmap image = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888);
        root.draw(new Canvas(image));
        File dir = new File("build/test-screenshots");
        dir.mkdirs();
        try (FileOutputStream out = new FileOutputStream(new File(dir, "tv-login.png"))) {
          image.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
        image.recycle();
        java.util.ArrayList<View> buttons = new java.util.ArrayList<>();
        root.findViewsWithText(buttons, "使用管理密码登录", View.FIND_VIEWS_WITH_CONTENT_DESCRIPTION);
        assertEquals(1, buttons.size());
        buttons.get(0).performClick();
        android.app.AlertDialog dialog = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog();
        assertTrue(dialog.isShowing());
        // Once playback starts it schedules recurring frames. Advance only
        // through the callbacks needed for the pairing handoff.
        for (int i = 0; i < 500 && receipt.get() == null; i++) {
          Thread.sleep(5);
          Shadows.shadowOf(Looper.getMainLooper()).runOneTask();
        }
        assertEquals(3, checks.get());
        assertEquals("room-test", prefs.getString("token:" + nas.origin(), ""));
        assertNotNull(receipt.get());
        assertFalse(dialog.isShowing());
        assertTrue(receipt.get().contains("Bearer room-test"));
        assertTrue(receipt.get().contains("ack-test"));
      }
    }
  }
}
