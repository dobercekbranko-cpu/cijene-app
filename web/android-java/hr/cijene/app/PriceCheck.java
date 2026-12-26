package hr.cijene.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone's own check of followed prices, a few times a day and only by day. What to ask is kept
 * on the phone; the question is the same one the app asks when it shows the followed products.
 */
final class PriceCheck {
    static final String ROUTE = "route";
    private static final int JOB = 4101;
    private static final long EVERY_MS = 6 * 3600 * 1000L;
    private static final String CHANNEL = "pojeftinjenja";
    private static final String PLAN = "plan";
    private static final int MAX_ANSWER = 4 * 1024 * 1024;
    private static final Object LOCK = new Object();

    private PriceCheck() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("javljanje", Context.MODE_PRIVATE);
    }

    static boolean isOn(Context c) {
        return prefs(c).contains(PLAN);
    }

    /** What the person saw in the app after the last check wins; otherwise the check's own prices stay. */
    static void save(Context c, JSONObject plan) throws JSONException {
        synchronized (LOCK) {
            String text = prefs(c).getString(PLAN, null);
            if (text != null) {
                JSONObject old = new JSONObject(text);
                boolean same = old.optString("place").equals(plan.optString("place"));
                String checked = old.optString("checkedAt");
                if (same) {
                    plan.put("checkedAt", checked);
                    if (plan.optString("seenAt").compareTo(checked) <= 0) {
                        Map<String, Double> seen = new HashMap<>();
                        JSONArray was = old.getJSONArray("items");
                        for (int i = 0; i < was.length(); i++) seen.put(was.getJSONObject(i).getString("key"), number(was.getJSONObject(i), "seen"));
                        JSONArray items = plan.getJSONArray("items");
                        for (int i = 0; i < items.length(); i++) {
                            Double s = seen.get(items.getJSONObject(i).getString("key"));
                            if (s != null) items.getJSONObject(i).put("seen", s);
                        }
                    }
                }
            }
            prefs(c).edit().putString(PLAN, plan.toString()).apply();
        }
    }

    static void start(Context c) {
        JobInfo job = new JobInfo.Builder(JOB, new ComponentName(c, PriceCheckService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(EVERY_MS)
            .setPersisted(true)
            .build();
        c.getSystemService(JobScheduler.class).schedule(job);
    }

    static void stop(Context c) {
        c.getSystemService(JobScheduler.class).cancel(JOB);
        prefs(c).edit().clear().apply();
    }

    /** Written the way the web app writes times, so that the two can be compared as text. */
    private static String nowText() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date());
    }

    private static Double number(JSONObject o, String name) {
        return o.isNull(name) ? null : (Double) o.optDouble(name);
    }

    /** One check. Quietly does nothing at night, without a plan, or when the prices cannot be reached. */
    static void run(Context c) throws IOException, JSONException {
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        String text = prefs(c).getString(PLAN, null);
        if (text == null || hour < 8 || hour >= 21) return;
        String url = new JSONObject(text).getString("url");
        if (new JSONObject(text).getJSONArray("items").length() == 0) return;
        JSONArray products = new JSONObject(get(url)).getJSONArray("products");
        Map<String, JSONObject> now = new HashMap<>();
        for (int i = 0; i < products.length(); i++) {
            JSONObject p = products.getJSONObject(i);
            now.put(p.isNull("asked") ? p.getString("key") : p.getString("asked"), p);
        }
        List<String> names = new ArrayList<>(), lines = new ArrayList<>();
        synchronized (LOCK) {
            String latest = prefs(c).getString(PLAN, null);
            if (latest == null) return;
            JSONObject plan = new JSONObject(latest);
            if (!url.equals(plan.getString("url"))) return; // changed while the prices were on their way
            JSONArray items = plan.getJSONArray("items");
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.getJSONObject(i);
                JSONObject p = now.get(item.getString("key"));
                Double price = p == null ? null : number(p, "min_price");
                if (price == null) continue;
                Double seen = number(item, "seen");
                if (PriceNews.isNews(price, seen, number(item, "target"))) {
                    JSONObject shop = p.optJSONObject("store");
                    names.add(item.getString("name"));
                    lines.add(eur(price) + ", prije " + eur(seen) + (shop == null ? "" : " (" + shop.optString("chain_name") + ")"));
                }
                item.put("seen", price);
            }
            plan.put("checkedAt", nowText());
            prefs(c).edit().putString(PLAN, plan.toString()).apply();
        }
        if (!names.isEmpty()) tell(c, names, lines);
    }

    private static String eur(double n) {
        return String.format(Locale.ROOT, "%.2f €", n).replace('.', ',');
    }

    private static String get(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15_000);
        h.setReadTimeout(30_000);
        h.setRequestProperty("Accept", "application/json");
        try {
            if (h.getResponseCode() != 200) throw new IOException("answer " + h.getResponseCode());
            try (InputStream in = h.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] part = new byte[16 * 1024];
                for (int n; (n = in.read(part)) > 0; ) {
                    out.write(part, 0, n);
                    if (out.size() > MAX_ANSWER) throw new IOException("too long");
                }
                return out.toString("UTF-8");
            }
        } finally {
            h.disconnect();
        }
    }

    private static void tell(Context c, List<String> names, List<String> lines) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(c);
        if (!manager.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Pojeftinjenja", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Kad pojeftini proizvod koji pratite");
            c.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        Intent open = new Intent(c, MainActivity.class)
            .putExtra(ROUTE, "/pracenje")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        boolean one = names.size() == 1;
        NotificationCompat.InboxStyle list = new NotificationCompat.InboxStyle();
        for (int i = 0; i < Math.min(6, names.size()); i++) list.addLine(names.get(i) + ": " + lines.get(i));
        Notification n = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setColor(0xFF0A6C80)
            .setContentTitle(one ? "Pojeftinilo: " + names.get(0) : "Pojeftinili su praćeni proizvodi (" + names.size() + ")")
            .setContentText(one ? lines.get(0) : names.get(0) + ": " + lines.get(0))
            .setStyle(one ? new NotificationCompat.BigTextStyle().bigText(lines.get(0)) : list)
            .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setAutoCancel(true)
            .build();
        try {
            // A number of its own, so that a later one does not push out one that was not read yet.
            manager.notify((int) (System.currentTimeMillis() / 60_000), n);
        } catch (SecurityException e) {
            // Permission taken back at this very moment.
        }
    }
}
