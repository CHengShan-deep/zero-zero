package com.zero.zero.agent;

import android.annotation.TargetApi;
import android.os.Build;
import android.view.Choreographer;
import android.webkit.WebView;
import android.window.BackEvent;
import android.window.OnBackAnimationCallback;

/**
 * Android 14 起的系统预测性返回：手势进行中系统持续回调进度，
 * 这里把进度原样转给网页，由网页实时画「上一页」预览；
 * 是否真的返回仍由系统在松手时判定，判定为返回才走 {@link #onBackInvoked()}。
 */
@TargetApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
final class BackProgress implements OnBackAnimationCallback {
    private final MainActivity activity;
    private final WebView webView;
    /** 上次转发进度的时间与数值：每个事件都跨 WebView 桥调一次 JS 太贵，按帧节流 */
    /** 系统给的进度可能一帧多次；这里只记最新值，由帧回调统一推给网页 */
    private float pending = -1f;
    private float sent = -1f;
    private boolean animating;
    private Choreographer.FrameCallback frameCallback;

    BackProgress(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    private void run(String script) {
        webView.evaluateJavascript(script, null);
    }

    @Override
    public void onBackStarted(BackEvent event) {
        pending = event.getProgress();
        sent = -1f;
        startFrames();
        run("window.__dsBackStart && window.__dsBackStart()");
    }

    /**
     * 每个 vsync 只发一次最新进度。
     * 之前是对每个 onBackProgressed 直接 evaluateJavascript，频率一高 WebView 会合并/丢弃，
     * 网页端就永远停在 0.00（表现为"手势没反应"）。
     */
    private void startFrames() {
        if (animating) {
            return;
        }
        animating = true;
        frameCallback = new Choreographer.FrameCallback() {
            @Override
            public void doFrame(long frameTimeNanos) {
                if (!animating) {
                    return;
                }
                if (pending >= 0f && pending != sent) {
                    sent = pending;
                    run("window.__dsBackProgress && window.__dsBackProgress(" + pending + ")");
                }
                Choreographer.getInstance().postFrameCallback(this);
            }
        };
        Choreographer.getInstance().postFrameCallback(frameCallback);
    }

    private void stopFrames() {
        animating = false;
        if (frameCallback != null) {
            Choreographer.getInstance().removeFrameCallback(frameCallback);
            frameCallback = null;
        }
    }

    @Override
    public void onBackProgressed(BackEvent event) {
        pending = event.getProgress();
    }

    @Override
    public void onBackCancelled() {
        stopFrames();
        run("window.__dsBackCancel && window.__dsBackCancel()");
    }

    @Override
    public void onBackInvoked() {
        stopFrames();
        // 松手确认返回：沿用原有的 android-back 事件链路，由网页决定关页面还是退出
        activity.onBackPressed();
    }
}
