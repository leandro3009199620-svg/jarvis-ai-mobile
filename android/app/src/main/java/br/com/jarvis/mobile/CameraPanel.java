package br.com.jarvis.mobile;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.os.Handler;
import android.os.Looper;
import android.view.Surface;
import android.view.TextureView;
import java.util.Collections;

final class CameraPanel implements TextureView.SurfaceTextureListener {
    private final TextureView view;
    private final CameraManager manager;
    private final Runnable unavailable;
    private final Handler main = new Handler(Looper.getMainLooper());
    private CameraDevice device;
    private CameraCaptureSession session;
    private Surface surface;
    private int revision;

    CameraPanel(TextureView view, Runnable unavailable) {
        this.view = view;
        this.unavailable = unavailable;
        manager = view.getContext().getSystemService(CameraManager.class);
        view.setSurfaceTextureListener(this);
    }

    @SuppressLint("MissingPermission")
    void open() {
        if (!view.isAvailable() || view.getVisibility() != android.view.View.VISIBLE) return;
        close();
        int expected = revision;
        try {
            String[] cameras = manager.getCameraIdList();
            if (cameras.length == 0) { unavailable.run(); return; }
            manager.openCamera(cameras[0], new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice camera) {
                    if (revision != expected) { camera.close(); return; }
                    device = camera;
                    preview(camera, expected);
                }
                @Override public void onDisconnected(CameraDevice camera) { disconnected(camera); }
                @Override public void onError(CameraDevice camera, int error) { disconnected(camera); }
                private void disconnected(CameraDevice camera) {
                    camera.close();
                    if (revision == expected) unavailable.run();
                }
            }, main);
        } catch (CameraAccessException | RuntimeException error) { unavailable.run(); }
    }

    private void preview(CameraDevice camera, int expected) {
        try {
            SurfaceTexture texture = view.getSurfaceTexture();
            if (texture == null) { unavailable.run(); return; }
            surface = new Surface(texture);
            CaptureRequest.Builder builder = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            builder.addTarget(surface);
            camera.createCaptureSession(Collections.singletonList(surface), new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession configured) {
                    if (revision != expected) { configured.close(); return; }
                    session = configured;
                    try { configured.setRepeatingRequest(builder.build(), null, main); }
                    catch (CameraAccessException | IllegalStateException error) { unavailable.run(); }
                }
                @Override public void onConfigureFailed(CameraCaptureSession failed) {
                    failed.close();
                    if (revision == expected) unavailable.run();
                }
            }, main);
        } catch (CameraAccessException | RuntimeException error) { unavailable.run(); }
    }

    void close() {
        revision++;
        if (session != null) { session.close(); session = null; }
        if (device != null) { device.close(); device = null; }
        if (surface != null) { surface.release(); surface = null; }
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture texture, int width, int height) { open(); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture texture, int width, int height) { }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture texture) { close(); return true; }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture texture) { }
}
