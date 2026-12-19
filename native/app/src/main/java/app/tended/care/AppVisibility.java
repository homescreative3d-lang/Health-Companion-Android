package app.tended.care;

/** Tracks whether one of Tended's screens is visible, so background work knows if it may open UI. */
public final class AppVisibility {
    private static int visible;

    private AppVisibility() {}

    public static synchronized void resumed() { visible++; }

    public static synchronized void paused() { if (visible > 0) visible--; }

    public static synchronized boolean isForeground() { return visible > 0; }
}
