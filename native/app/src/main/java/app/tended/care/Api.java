package app.tended.care;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Minimal client for the Tended API, used when the web app is not running. Call off the main thread. */
public final class Api {
    /** The server rejected the stored session (signed out or expired). */
    public static final class AuthException extends IOException {
        AuthException() { super("Session expired"); }
    }

    /** The server answered, and said no. */
    public static final class RefusedException extends IOException {
        RefusedException(int code) { super("HTTP " + code); }
    }

    private Api() {}

    public static String get(Context c, String path) throws IOException {
        return send(c, "GET", path, null);
    }

    public static String post(Context c, String path, String jsonBody) throws IOException {
        return send(c, "POST", path, jsonBody == null ? "{}" : jsonBody);
    }

    private static String send(Context c, String method, String path, String body) throws IOException {
        if (!TendedPrefs.isUnlocked(c)) throw new IOException("Phone is locked");
        String base = TendedPrefs.session(c).getString("apiBase", "");
        String token = TendedPrefs.session(c).getString("token", "");
        if (base.isEmpty() || token.isEmpty()) throw new AuthException();

        HttpURLConnection conn = (HttpURLConnection) new URL(base + path).openConnection();
        try {
            conn.setRequestMethod(method);
            conn.setConnectTimeout(15_000);
            conn.setReadTimeout(20_000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("X-Tended-App", "android");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = conn.getResponseCode();
            if (code == 401) throw new AuthException();
            if (code >= 400 && code < 500 && code != 408 && code != 429) throw new RefusedException(code);
            if (code < 200 || code >= 300) throw new IOException("HTTP " + code);
            return read(conn.getInputStream());
        } finally {
            conn.disconnect();
        }
    }

    static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try (InputStream s = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }
}
