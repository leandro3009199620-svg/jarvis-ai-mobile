package br.com.jarvis.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.util.Base64;
import android.view.TextureView;
import android.view.View;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int INK = 0xff080f18;
    private static final int TEXT = 0xffd8e9ef;
    private static final int CYAN = 0xff74e7fa;
    private static final int MICROPHONE = 1;
    private static final int CAMERA = 2;
    private LinearLayout workspace;
    private LinearLayout dashboard;
    private LinearLayout conversation;
    private TextView status;
    private TextView dialog;
    private ScrollView transcript;
    private EditText key;
    private EditText draft;
    private Spinner models;
    private Button send;
    private Button connect;
    private Button stop;
    private Button cameraToggle;
    private Orb orb;
    private TextureView preview;
    private CameraPanel camera;
    private GeminiLive live;
    private LiveAudio audio;
    private final StringBuilder spokenInput = new StringBuilder();
    private final StringBuilder spokenOutput = new StringBuilder();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroller = new ScrollView(this);
        scroller.setFillViewport(true);
        scroller.setBackgroundColor(INK);
        LinearLayout root = column();
        root.setPadding(dp(20), dp(20), dp(20), dp(20));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            root.setPadding(dp(20) + insets.getSystemWindowInsetLeft(), dp(20) + insets.getSystemWindowInsetTop(),
                dp(20) + insets.getSystemWindowInsetRight(), dp(20) + insets.getSystemWindowInsetBottom());
            return insets;
        });
        scroller.addView(root);
        setContentView(scroller);

        TextView heading = text("J.A.R.V.I.S.", 26);
        heading.setTextColor(CYAN);
        root.addView(heading);
        workspace = column();
        root.addView(workspace);
        dashboard = panel("Núcleo de voz · Charon");
        orb = new Orb();
        dashboard.addView(orb, new LinearLayout.LayoutParams(-1, dp(188)));
        status = text("Aguardando conexão", 14);
        dashboard.addView(status);
        connect = button("Iniciar conversa", () -> {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) begin(true);
            else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MICROPHONE);
        });
        dashboard.addView(connect);
        stop = button("Encerrar", () -> disconnect("Sessão encerrada"));
        stop.setEnabled(false);
        dashboard.addView(stop);

        conversation = panel("Conversa");
        conversation.addView(text("Conexão Gemini Live", 16));
        key = new EditText(this);
        key.setHint("Chave API do Google AI Studio");
        key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        key.setSaveEnabled(false);
        conversation.addView(key);
        models = new Spinner(this);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item,
            new String[]{"gemini-4-live", "gemini-3.8-live"});
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        models.setAdapter(adapter);
        conversation.addView(models);
        transcript = new ScrollView(this);
        dialog = text("", 16);
        dialog.setTextIsSelectable(true);
        transcript.addView(dialog);
        conversation.addView(transcript, new LinearLayout.LayoutParams(-1, dp(180)));
        draft = new EditText(this);
        draft.setHint("Escreva uma mensagem");
        conversation.addView(draft);
        send = button("Enviar", () -> {
            String message = draft.getText().toString().trim();
            if (!message.isEmpty() && live != null && live.sendText(message)) {
                append("Você", message);
                draft.setText("");
            }
        });
        send.setEnabled(false);
        conversation.addView(send);

        LinearLayout cameraCard = panel("Câmera");
        root.addView(cameraCard);
        cameraToggle = button("Abrir câmera", this::toggleCamera);
        cameraCard.addView(cameraToggle);
        preview = new TextureView(this);
        preview.setVisibility(View.GONE);
        cameraCard.addView(preview, new LinearLayout.LayoutParams(-1, dp(320)));
        camera = new CameraPanel(preview, () -> {
            hideCamera();
            Toast.makeText(this, "A câmera não está disponível.", Toast.LENGTH_SHORT).show();
        });
        layoutColumns(getResources().getConfiguration());
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        layoutColumns(configuration);
    }

    private void layoutColumns(Configuration configuration) {
        boolean wide = configuration.screenWidthDp >= 700;
        workspace.removeAllViews();
        workspace.setOrientation(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        for (LinearLayout item : new LinearLayout[]{dashboard, conversation}) {
            LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(wide ? 0 : -1, -2, wide ? 1 : 0);
            layout.setMargins(0, dp(12), wide && item == dashboard ? dp(12) : 0, dp(12));
            workspace.addView(item, layout);
        }
    }

    private void begin(boolean microphone) {
        if (live != null) return;
        String secret = key.getText().toString().trim();
        if (secret.isEmpty() || secret.startsWith("sk-")) {
            status.setText("Informe uma chave do Google AI Studio.");
            key.requestFocus();
            return;
        }
        connect.setEnabled(false);
        stop.setEnabled(true);
        models.setEnabled(false);
        status.setText("Conectando ao Gemini Live…");
        live = new GeminiLive(secret, models.getSelectedItem().toString(), new GeminiLive.Listener() {
            @Override public void ready() {
                status.setText(microphone ? "Escutando" : "Conectado · digite uma mensagem");
                orb.active = true;
                orb.invalidate();
                send.setEnabled(true);
                audio = new LiveAudio(live);
                if (microphone) audio.startMicrophone(() -> runOnUiThread(() -> {
                    if (live != null) status.setText("Microfone indisponível · use o chat");
                }));
            }
            @Override public void message(JSONObject event) { receive(event); }
            @Override public void ended(String message) { disconnect(message); }
        });
        live.connect();
    }

    private void receive(JSONObject message) {
        JSONObject content = message.optJSONObject("serverContent");
        if (content == null) return;
        if (content.optBoolean("interrupted")) {
            if (audio != null) audio.flush();
            spokenOutput.setLength(0);
        }
        readTranscript(content, "inputTranscription", spokenInput);
        readTranscript(content, "outputTranscription", spokenOutput);
        JSONObject turn = content.optJSONObject("modelTurn");
        JSONArray parts = turn == null ? null : turn.optJSONArray("parts");
        for (int index = 0; audio != null && parts != null && index < parts.length(); index++) {
            JSONObject part = parts.optJSONObject(index);
            JSONObject inline = part == null ? null : part.optJSONObject("inlineData");
            if (inline != null && inline.optString("mimeType").startsWith("audio/pcm")) {
                try { audio.enqueue(Base64.decode(inline.optString("data"), Base64.DEFAULT)); }
                catch (IllegalArgumentException invalidAudio) { status.setText("Áudio inválido recebido do Gemini."); }
            }
        }
        if (content.optBoolean("turnComplete")) {
            if (spokenInput.length() > 0) append("Você", spokenInput.toString());
            if (spokenOutput.length() > 0) append("JARVIS", spokenOutput.toString());
            spokenInput.setLength(0);
            spokenOutput.setLength(0);
        }
    }

    private static void readTranscript(JSONObject content, String field, StringBuilder target) {
        JSONObject piece = content.optJSONObject(field);
        if (piece != null && target.length() < 16000) target.append(piece.optString("text"));
    }

    private void append(String name, String message) {
        String result = dialog.getText() + name + ": " + message + "\n\n";
        dialog.setText(result.substring(Math.max(0, result.length() - 18000)));
        transcript.post(() -> transcript.fullScroll(View.FOCUS_DOWN));
    }

    private void disconnect(String reason) {
        if (audio != null) { audio.close(); audio = null; }
        if (live != null) { live.close(); live = null; }
        spokenInput.setLength(0);
        spokenOutput.setLength(0);
        orb.active = false;
        orb.invalidate();
        status.setText(reason);
        connect.setEnabled(true);
        stop.setEnabled(false);
        send.setEnabled(false);
        models.setEnabled(true);
    }

    private void toggleCamera() {
        if (preview.getVisibility() == View.VISIBLE) hideCamera();
        else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) showCamera();
        else requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
    }

    private void showCamera() {
        preview.setVisibility(View.VISIBLE);
        cameraToggle.setText("Fechar câmera");
        if (preview.isAvailable()) camera.open();
    }

    private void hideCamera() {
        camera.close();
        preview.setVisibility(View.GONE);
        cameraToggle.setText("Abrir câmera");
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (request == MICROPHONE && results.length > 0) begin(granted);
        if (request == CAMERA && granted) showCamera();
        else if (request == CAMERA) Toast.makeText(this, "Autorize a câmera para abrir a prévia.", Toast.LENGTH_SHORT).show();
    }

    @Override protected void onStop() {
        if (live != null) disconnect("Sessão encerrada ao sair do app");
        hideCamera();
        super.onStop();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private LinearLayout column() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        return box;
    }

    private TextView text(String label, int size) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setTextSize(size);
        view.setTextColor(TEXT);
        view.setPadding(0, dp(6), 0, dp(6));
        return view;
    }

    private Button button(String label, Runnable action) {
        Button view = new Button(this);
        view.setText(label);
        view.setAllCaps(false);
        view.setOnClickListener(clicked -> action.run());
        return view;
    }

    private LinearLayout panel(String title) {
        LinearLayout box = column();
        GradientDrawable background = new GradientDrawable();
        background.setColor(0xff111e2c);
        background.setStroke(dp(1), 0xff284556);
        background.setCornerRadius(dp(14));
        box.setBackground(background);
        box.setPadding(dp(14), dp(12), dp(14), dp(12));
        box.addView(text(title, 18));
        return box;
    }

    private final class Orb extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        boolean active;
        Orb() { super(MainActivity.this); }
        @Override protected void onDraw(Canvas canvas) {
            float centerX = getWidth() / 2f;
            float centerY = getHeight() / 2f;
            float radius = Math.min(centerX, centerY) * .83f;
            paint.setColor(0xff24475a);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dp(1));
            for (int ring = 1; ring <= 4; ring++) canvas.drawCircle(centerX, centerY, radius * ring / 4f, paint);
            paint.setColor(CYAN);
            paint.setStrokeWidth(dp(2));
            float angle = active ? (android.os.SystemClock.uptimeMillis() % 3000) * 0.12f : -90f;
            canvas.drawArc(centerX - radius, centerY - radius, centerX + radius, centerY + radius, angle, 92f, false, paint);
            paint.setStyle(Paint.Style.FILL);
            canvas.drawCircle(centerX, centerY, radius / 9, paint);
            if (active) postInvalidateDelayed(32);
        }
    }
}
