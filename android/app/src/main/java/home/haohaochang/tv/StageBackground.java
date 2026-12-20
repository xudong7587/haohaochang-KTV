package home.haohaochang.tv;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;

/** Static artwork for wide screens. Never runs on the playback clock. */
final class StageBackground extends Drawable {
  private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final Path waves = new Path();
  private Shader sky, ribbon;

  @Override protected void onBoundsChange(Rect bounds) {
    float w = bounds.width(), h = bounds.height();
    if (w <= 0 || h <= 0) return;
    sky = new LinearGradient(0, h, w, 0,
        new int[] {0xff242052, 0xff10152e, 0xff192e4b}, null, Shader.TileMode.CLAMP);
    ribbon = new LinearGradient(0, 0, w, 0,
        new int[] {0x88838aff, 0x50bb8cff, 0x4064efff}, null, Shader.TileMode.CLAMP);
    waves.reset();
    for (int i = 0; i < 24; i++) {
      float t = i / 23f;
      waves.moveTo(0, h * (.76f + .24f * t));
      waves.cubicTo(w * .28f, h * (1.26f - t * .5f), w * .57f,
          h * (.45f + t * .84f), w, h * (.85f - .34f * t));
    }
  }

  @Override public void draw(Canvas canvas) {
    paint.setStyle(Paint.Style.FILL);
    paint.setShader(sky);
    canvas.drawRect(getBounds(), paint);
    paint.setStyle(Paint.Style.STROKE);
    paint.setStrokeWidth(Math.max(1f, getBounds().height() / 900f));
    paint.setShader(ribbon);
    canvas.drawPath(waves, paint);
  }

  @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); invalidateSelf(); }
  @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); invalidateSelf(); }
  @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}
