package com.actnote.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "BackupDocument")
public class BackupDocument extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, "ActNote-backup.json");
        try {
            startActivityForResult(call, create, "documentChosen");
        } catch (RuntimeException error) {
            call.reject("Document picker unavailable");
        }
    }

    @ActivityCallback
    private void documentChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        Uri uri = result.getData().getData();
        String json = call.getString("json");
        if (uri == null || !"content".equals(uri.getScheme()) || json == null) {
            call.reject("Invalid document");
            return;
        }
        getBridge().execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new java.io.IOException();
                out.write(json.getBytes(StandardCharsets.UTF_8));
            } catch (Exception error) {
                call.reject("Could not save backup");
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }
}
