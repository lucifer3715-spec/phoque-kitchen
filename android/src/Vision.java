package cn.ameibao.kitchen;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// Only the explicitly configured recognition service is reached over the network.
final class Vision {
    static String request(String address, String options, String id) {
        HttpsURLConnection connection = null;
        int status = 0;
        String text = "";
        try {
            JSONObject payload = new JSONObject(options);
            URL url = new URL(address);
            String method = payload.getString("method");
            boolean list = method.equals("GET");
            if (!url.getProtocol().equals("https") || url.getUserInfo() != null ||
                    url.getQuery() != null || url.getRef() != null ||
                    !(list || method.equals("POST")) ||
                    !url.getPath().endsWith(list ? "/models" : "/chat/completions")) {
                throw new IllegalArgumentException();
            }
            connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestMethod(method);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(list ? 15000 : 45000);
            connection.setRequestProperty("Authorization", payload.getJSONObject("headers").getString("Authorization"));
            connection.setRequestProperty("Accept", "application/json");
            if (!list) {
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                byte[] body = payload.getString("body").getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
            }
            status = connection.getResponseCode();
            if (status >= 200 && status < 300) {
                int limit = list ? 8388608 : 131072;
                try (InputStream stream = connection.getInputStream()) {
                    ByteArrayOutputStream result = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    for (int n; (n = stream.read(buf)) != -1;) {
                        if (result.size() + n > limit) throw new IllegalArgumentException();
                        result.write(buf, 0, n);
                    }
                    text = result.toString("UTF-8");
                }
            }
        } catch (Exception failure) {
            status = 0;
        } finally {
            if (connection != null) connection.disconnect();
        }
        return "window.onVisionResponse?.(" + JSONObject.quote(id) + "," + status + "," +
                JSONObject.quote(text) + ")";
    }
}
