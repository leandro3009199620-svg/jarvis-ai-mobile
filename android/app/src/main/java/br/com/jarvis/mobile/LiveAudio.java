package br.com.jarvis.mobile;

import android.annotation.SuppressLint;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import java.util.concurrent.ArrayBlockingQueue;

final class LiveAudio {
    private static final byte[] RESET = new byte[0];
    private final ArrayBlockingQueue<byte[]> output = new ArrayBlockingQueue<>(128);
    private final GeminiLive session;
    private volatile boolean running = true;
    private Thread input;

    LiveAudio(GeminiLive session) {
        this.session = session;
        new Thread(this::play, "jarvis-speaker").start();
    }

    @SuppressLint("MissingPermission")
    void startMicrophone(Runnable failure) {
        if (!running || input != null) return;
        input = new Thread(() -> {
            AudioRecord recorder = null;
            AcousticEchoCanceler echo = null;
            try {
                int minimum = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                if (minimum <= 0) throw new IllegalStateException();
                recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(6400, minimum));
                if (AcousticEchoCanceler.isAvailable()) {
                    echo = AcousticEchoCanceler.create(recorder.getAudioSessionId());
                    if (echo != null) echo.setEnabled(true);
                }
                recorder.startRecording();
                byte[] buffer = new byte[1280];
                int quiet = 0;
                boolean speaking = false;
                while (running) {
                    int size = recorder.read(buffer, 0, buffer.length);
                    if (size <= 0) { if (running) failure.run(); break; }
                    double energy = 0;
                    for (int i = 0; i + 1 < size; i += 2) {
                        short sample = (short) ((buffer[i] & 255) | (buffer[i + 1] << 8));
                        energy += (double) sample * sample;
                    }
                    boolean voice = energy > (size / 2.0) * 11500;
                    if (voice) { speaking = true; quiet = 0; }
                    if (speaking && running) {
                        session.sendAudio(buffer, size);
                        if (!voice && (quiet += size) >= 32000) {
                            session.endAudio();
                            speaking = false;
                        }
                    }
                }
            } catch (RuntimeException failed) {
                if (running) failure.run();
            } finally {
                if (echo != null) echo.release();
                if (recorder != null) recorder.release();
            }
        }, "jarvis-microphone");
        input.start();
    }

    void enqueue(byte[] bytes) { if (running && bytes.length > 0 && !output.offer(bytes)) flush(); }

    void flush() { output.clear(); output.offer(RESET); }

    void close() {
        running = false;
        flush();
    }

    private void play() {
        AudioTrack speaker = null;
        try {
            int minimum = AudioTrack.getMinBufferSize(24000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (minimum <= 0) return;
            speaker = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(24000)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(Math.max(minimum, 4800)).setTransferMode(AudioTrack.MODE_STREAM).build();
            speaker.play();
            while (running) {
                byte[] bytes = output.take();
                if (bytes == RESET) {
                    speaker.pause();
                    speaker.flush();
                    if (running) speaker.play();
                } else if (running) {
                    speaker.write(bytes, 0, bytes.length);
                }
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException unavailable) {
            // The transcript remains available if Android cannot open the speaker.
        } finally {
            if (speaker != null) speaker.release();
        }
    }
}
