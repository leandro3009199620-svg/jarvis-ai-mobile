package br.com.jarvis.mobile;

import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.concurrent.TimeUnit;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

final class GeminiLive extends WebSocketListener {
    interface Listener {
        void ready();
        void message(JSONObject event);
        void ended(String detail);
    }

    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .pingInterval(25, TimeUnit.SECONDS).build();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Listener listener;
    private final String apiKey;
    private final String model;
    private volatile WebSocket socket;
    private volatile boolean ready;
    private volatile boolean closed;
    private final Runnable timeout = () -> fail("O Gemini demorou para confirmar a sessão.");

    GeminiLive(String apiKey, String model, Listener listener) {
        this.apiKey = apiKey;
        this.model = model;
        this.listener = listener;
    }

    void connect() {
        HttpUrl url = HttpUrl.get("https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent")
            .newBuilder().addQueryParameter("key", apiKey).build();
        socket = CLIENT.newWebSocket(new Request.Builder().url(url).build(), this);
        main.postDelayed(timeout, 25_000);
    }

    @Override public void onOpen(WebSocket active, Response response) {
        if (closed) { active.cancel(); return; }
        try {
            JSONObject voice = new JSONObject().put("prebuiltVoiceConfig", new JSONObject().put("voiceName", "Charon"));
            JSONObject config = new JSONObject().put("responseModalities", new JSONArray().put("AUDIO"))
                .put("speechConfig", new JSONObject().put("voiceConfig", voice));
            JSONObject prompt = new JSONObject().put("parts", new JSONArray().put(new JSONObject()
                .put("text", "Você é o JARVIS. Responda em português brasileiro, com clareza e objetividade.")));
            JSONObject setup = new JSONObject().put("model", "models/" + model).put("generationConfig", config)
                .put("systemInstruction", prompt).put("inputAudioTranscription", new JSONObject())
                .put("outputAudioTranscription", new JSONObject());
            active.send(new JSONObject().put("setup", setup).toString());
        } catch (JSONException impossible) { fail("Não foi possível preparar a sessão."); }
    }

    @Override public void onMessage(WebSocket active, ByteString bytes) { onMessage(active, bytes.utf8()); }

    @Override public void onMessage(WebSocket active, String raw) {
        if (closed) return;
        try {
            JSONObject event = new JSONObject(raw);
            JSONObject error = event.optJSONObject("error");
            if (error != null) {
                fail("Gemini " + error.optInt("code") + " · " + redact(error.optString("message")));
            } else if (event.has("setupComplete")) {
                ready = true;
                main.removeCallbacks(timeout);
                main.post(() -> { if (!closed) listener.ready(); });
            } else {
                main.post(() -> { if (!closed) listener.message(event); });
            }
        } catch (JSONException malformed) { fail("O Gemini enviou uma mensagem inválida."); }
    }

    private String redact(String text) {
        String masked = text.replace(apiKey, "[oculto]").replaceAll("AIza[\\w-]{15,}", "[oculto]");
        return masked.substring(0, Math.min(240, masked.length()));
    }

    @Override public void onClosing(WebSocket active, int code, String reason) {
        active.close(code, null);
        fail("WebSocket " + code + (reason.trim().isEmpty() ? "" : " · " + redact(reason)));
    }

    @Override public void onFailure(WebSocket active, Throwable error, Response response) {
        fail(response == null ? "A conexão com o Gemini falhou." : "O Gemini recusou a conexão (HTTP " + response.code() + ").");
    }

    boolean sendText(String text) { return send("text", text); }

    void sendAudio(byte[] bytes, int size) {
        if (!ready || socket.queueSize() > 262144) return;
        try {
            send("audio", new JSONObject().put("mimeType", "audio/pcm;rate=16000")
                .put("data", Base64.encodeToString(bytes, 0, size, Base64.NO_WRAP)));
        } catch (JSONException ignored) { }
    }

    void endAudio() { send("audioStreamEnd", true); }

    private boolean send(String key, Object value) {
        if (!ready || closed) return false;
        try {
            return socket.send(new JSONObject().put("realtimeInput", new JSONObject().put(key, value)).toString());
        } catch (JSONException malformed) { return false; }
    }

    private void fail(String detail) {
        main.post(() -> {
            if (closed) return;
            close();
            listener.ended(detail);
        });
    }

    void close() {
        closed = true;
        ready = false;
        main.removeCallbacks(timeout);
        if (socket != null) socket.cancel();
    }
}
