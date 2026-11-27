package com.zero.zero.agent;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 把诊断日志写成文件放到「下载」下的固定目录，方便排查时直接取用。
 * 走 MediaStore，不需要任何存储权限（minSdk 30 起 Downloads 集合可用）。
 */
final class DiagLog {
    /** 相对 Download 的目录名 */
    private static final String RELATIVE_PATH =
        Environment.DIRECTORY_DOWNLOADS + "/ZeroZero/diag";

    /** 写入成功返回可读路径，失败返回 null */
    static String write(Context context, String name, String text) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
        values.put(MediaStore.Downloads.MIME_TYPE, "text/plain");
        values.put(MediaStore.Downloads.RELATIVE_PATH, RELATIVE_PATH);
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        ContentResolver resolver = context.getContentResolver();
        Uri item = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (item == null) {
            return null;
        }
        try (OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) {
                return null;
            }
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException error) {
            return null;
        } finally {
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(item, done, null, null);
        }
        return RELATIVE_PATH + "/" + name;
    }

    /** 日志文件名：diag-20261119-215000.txt */
    static String fileName(long now) {
        java.util.Calendar time = java.util.Calendar.getInstance();
        time.setTimeInMillis(now);
        return String.format(
            java.util.Locale.ROOT,
            "diag-%04d%02d%02d-%02d%02d%02d.txt",
            time.get(java.util.Calendar.YEAR),
            time.get(java.util.Calendar.MONTH) + 1,
            time.get(java.util.Calendar.DAY_OF_MONTH),
            time.get(java.util.Calendar.HOUR_OF_DAY),
            time.get(java.util.Calendar.MINUTE),
            time.get(java.util.Calendar.SECOND));
    }

    private DiagLog() {}
}
