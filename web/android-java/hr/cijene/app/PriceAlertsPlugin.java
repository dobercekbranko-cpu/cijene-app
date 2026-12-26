package hr.cijene.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONException;

/** The web app's side of the price check (src/lib/alerts.ts). */
@CapacitorPlugin(name = "PriceAlerts", permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class PriceAlertsPlugin extends Plugin {

    @Override
    public void load() {
        opened(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        opened(intent);
    }

    /** A tap on the notification: tell the web app which page to open, once. */
    private void opened(Intent intent) {
        String route = intent == null ? null : intent.getStringExtra(PriceCheck.ROUTE);
        if (route == null) return;
        intent.removeExtra(PriceCheck.ROUTE);
        notifyListeners("open", new JSObject().put("route", route), true);
    }

    @PluginMethod
    public void turnOn(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "answered");
        } else {
            answered(call);
        }
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (!mayTell()) {
            call.resolve(new JSObject().put("state", "denied"));
            return;
        }
        try {
            PriceCheck.save(getContext(), call.getData());
            PriceCheck.start(getContext());
            call.resolve(new JSObject().put("state", "on"));
        } catch (JSONException | RuntimeException e) {
            call.resolve(new JSObject().put("state", "failed"));
        }
    }

    /** New followed products, place or seen prices. Starts nothing that was not turned on. */
    @PluginMethod
    public void save(PluginCall call) {
        try {
            if (PriceCheck.isOn(getContext())) PriceCheck.save(getContext(), call.getData());
            call.resolve();
        } catch (JSONException e) {
            call.reject("bad plan");
        }
    }

    @PluginMethod
    public void turnOff(PluginCall call) {
        PriceCheck.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void allowed(PluginCall call) {
        call.resolve(new JSObject().put("allowed", mayTell() && PriceCheck.isOn(getContext())));
    }

    private boolean mayTell() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }
}
