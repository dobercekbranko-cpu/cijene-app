package hr.cijene.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.util.Log;

/** Started by the phone's own scheduler; the check runs beside the main thread. */
public class PriceCheckService extends JobService {
    private volatile Thread running;

    @Override
    public boolean onStartJob(JobParameters job) {
        running = new Thread(() -> {
            try {
                PriceCheck.run(getApplicationContext());
            } catch (Exception e) {
                Log.w("PriceCheck", "no prices this time: " + e.getMessage()); // the next check comes by itself
            }
            jobFinished(job, false);
        });
        running.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters job) {
        Thread t = running;
        if (t != null) t.interrupt();
        return false;
    }
}
